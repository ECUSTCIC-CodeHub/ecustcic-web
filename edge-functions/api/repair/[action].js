// [action].js — Edge Function：故障报修（提交 / 验证码 / 后台处理）
// 使用 EdgeOne Pages KV Storage（与控制台已绑定的 activities_kv 共用命名空间，不要新增绑定）
//
// 路由（文件路由 [action] → /api/repair/<action>）：
//   GET    /api/repair/challenge                       → 算术验证码题目 + 签名 token（公开）
//   POST   /api/repair/new                             → 提交报修单（公开）
//   GET    /api/repair/list?status=&keyword=&limit=&offset= → 报修单列表（管理员）
//   POST   /api/repair/update                          → 更新状态 / 处理备注（管理员）
//   DELETE /api/repair/detail?id=x                     → 删除报修单（管理员）
//   OPTIONS                                            → 204 + CORS
//
// 鉴权：Authorization: Bearer <短时管理令牌>（/api/auth/token 签发）
//       或服务端配置的机器凭证 MACHINE_TOKEN（运维脚本用，不下发浏览器）
//       公开接口不鉴权，靠验证码 / 蜜罐 / IP 频控限制滥用。
//       POST 只接受 application/json（允许带 charset），其它类型返回 415。
//
// KV（activities_kv 命名空间）：
//   repair:orders  JSON 数组，新单在前，最多保留 2000 条（MAX_ORDERS），超出丢弃最旧记录并告警
//   repair:rate    JSON 对象 { [ipHash]: [时间戳, ...] }，每次写入前清理 1 小时前的条目
//   KV 最终一致且读改写不是事务：并发提交可能互相覆盖，见 edge-functions/README.md
//   值存在但形状不对（orders 不是数组、rate 不是对象）视为损坏，直接 500，不静默当成空数据
//
// 环境变量：
//   OAUTH_STATE_SECRET  验证码 token 与管理令牌的签名密钥；缺失时验证码签发 500
//   SITE_URL            CORS 白名单来源
//   MACHINE_TOKEN       可选机器凭证
//
// 记录模型：
//   {
//     id,            // 时间戳，同毫秒并发时递增避让
//     name, studentNumber, computer, description, mobilephone, qqNumber,
//     status,        // 'pending' | 'processing' | 'done'
//     staffNote,     // 后台处理备注
//     createdAt, updatedAt, handledAt,   // handledAt 仅在 done 时非空
//     ipHash,        // 客户端 IP 的 SHA-256 前 32 位十六进制；取不到 IP 时为 'unknown'，仅供服务端频控
//   }
//   ipHash 只用于频控，绝不出现在任何响应里；日志里也不打印请求体与 PII。
//
// 客户端 IP：依次取 eo-connecting-ip、x-real-ip、x-forwarded-for 的最后一段
// （代理会把自己追加到末尾，第一段可被客户端伪造）。三者都缺失时不再跳过频控，
// 而是回落到共享固定桶 'unknown'（阈值 UNKNOWN_IP_LIMIT）。

const STATUSES = ['pending', 'processing', 'done'];
const OPS = ['+', '-', '×'];

const ORDERS_KEY = 'repair:orders';
const RATE_KEY = 'repair:rate';

// repair:orders 保留上限；超出后丢弃数组末尾（最旧）的记录
const MAX_ORDERS = 2000;
// 同一学工号 10 分钟内重复提交需要验证码
const DEDUPE_WINDOW_MS = 10 * 60 * 1000;
// 同一 ipHash 10 分钟内最多提交次数。校园网 NAT 共享出口 IP，阈值不要再收紧
const IP_LIMIT = 15;
const IP_WINDOW_MS = 10 * 60 * 1000;
// 同一 IP 10 分钟内已有成功提交时，再次提交需要验证码（白名单与 unknown 兜底桶除外）
const IP_DEDUPE_WINDOW_MS = 10 * 60 * 1000;
// 校园网出口 IP 段白名单：这些出口是共享 NAT，命中后跳过 IP 频控与 IP 验证码
export const TRUSTED_CIDRS = [
  '210.51.42.0/24',
  '210.13.73.32/28',
  '58.246.50.1/25',
  '202.120.96.0/20',
  '59.78.88.0/21',
  '59.78.96.0/20',
  '175.185.0.0/20',
  '49.52.32.0/20',
  '219.220.218.0/23',
  '219.220.220.0/22',
  '180.169.49.128/25',
  '116.247.126.120/29',
  '116.236.209.128/26',
  '116.236.209.192/26',
  '116.228.3.0/28',
  '116.228.241.0/24',
  '101.230.76.128/25',
  '114.94.170.64/26',
  '2408:860c:0:9300::/56',
  '2408:860c:91::/48',
  '2408:860c:40::/48',
  '2001:da8:8007::/48',
  '240c:0704::/32',
  '240e:0688:0044::/48',
  '240e:0688:0043::/48',
  '240e:0688:0048::/48'
];
const TRUSTED_RANGES = TRUSTED_CIDRS.map(cidr => {
  const range = parseCidr(cidr);
  if (!range) console.warn(`[repair] 白名单网段格式非法，已忽略：${cidr}`);
  return range;
}).filter(Boolean);
// 取不到客户端 IP 时的固定频控桶：所有匿名请求共享计数，仍参与频控（fail-closed），
// 因此阈值放宽到 IP_LIMIT 的两倍
const UNKNOWN_IP = 'unknown';
const UNKNOWN_IP_LIMIT = 30;
// repair:rate 只保留 1 小时内的提交时间戳
const RATE_KEEP_MS = 60 * 60 * 1000;
// repair:rate 的 ipHash 键数量上限，避免单个 KV 值随时间无限增长
const MAX_RATE_KEYS = 2000;
// 验证码有效期（秒）
const CAPTCHA_TTL = 300;
// 请求体上限：所有字段上限之和远小于此值
const MAX_BODY_BYTES = 8 * 1024;
// 列表分页：缺省 50 条，单次最多 200 条
const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 200;

const LIMITS = {
  name: 20,
  computer: 20,
  description: 200,
  staffNote: 500,
};

// ── CORS：只回显 SITE_URL 这一个来源（同源请求本来不需要 ACAO） ──
function corsHeaders(context) {
  const origin = context.request.headers.get('Origin');
  if (!origin) return {};
  const allowed = new Set();
  const site = (context.env.SITE_URL || '').replace(/\/+$/, '');
  if (site) allowed.add(site);
  if (!allowed.has(origin.replace(/\/+$/, ''))) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    Vary: 'Origin',
  };
}

function json(context, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      // 报修数据含 PII，禁止任何中间层缓存
      'Cache-Control': 'no-store',
      ...corsHeaders(context),
    },
  });
}

// 字节序列 → base64url（签名等二进制数据必须走这里，不能先转成字符串再 UTF-8 编码）
function toBase64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(input) {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

async function hmac(payload, secret) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return toBase64url(new Uint8Array(sig));
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

// 管理员校验：短时 HMAC 令牌（含 exp），或服务端机器凭证
async function isAdmin(request, context) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  if (!token) return false;

  const machineToken = context.env.MACHINE_TOKEN;
  if (machineToken && timingSafeEqual(token, machineToken)) return true;

  const secret = context.env.OAUTH_STATE_SECRET;
  if (!secret) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'adm') return false;
  const [, payload, sig] = parts;
  const expected = await hmac(payload, secret);
  if (!timingSafeEqual(sig, expected)) return false;
  try {
    const data = JSON.parse(fromBase64url(payload));
    return data.r === 'admin' && Number(data.exp) > Math.floor(Date.now() / 1000);
  } catch (e) {
    return false;
  }
}

function actionOf(url) {
  return url.pathname.replace(/\/+$/, '').split('/').pop();
}

// activities_kv 是在控制台绑定 KV 命名空间时设置的全局变量名
// 键不存在返回空集；键存在但形状不对属于数据损坏，抛错交给外层统一 500
async function readOrders() {
  const raw = await activities_kv.get(ORDERS_KEY, 'json');
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error(`${ORDERS_KEY} 值不是数组`);
  return raw.filter(o => o && typeof o === 'object' && !Array.isArray(o));
}

async function writeOrders(list) {
  await activities_kv.put(ORDERS_KEY, JSON.stringify(list));
}

async function readRate() {
  const raw = await activities_kv.get(RATE_KEY, 'json');
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${RATE_KEY} 值不是对象`);
  return raw;
}

async function writeRate(map) {
  await activities_kv.put(RATE_KEY, JSON.stringify(map));
}

// 清掉 1 小时前的时间戳与空键，并在键数超限时按最近一次提交时间保留最新的键
function pruneRate(map, nowMs) {
  const cutoff = nowMs - RATE_KEEP_MS;
  for (const key of Object.keys(map)) {
    const list = Array.isArray(map[key]) ? map[key] : [];
    const kept = list.filter(ts => typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff);
    if (kept.length) map[key] = kept;
    else delete map[key];
  }
  const keys = Object.keys(map);
  if (keys.length <= MAX_RATE_KEYS) return;
  keys.sort((x, y) => lastTimestamp(map[y]) - lastTimestamp(map[x]));
  for (const key of keys.slice(MAX_RATE_KEYS)) delete map[key];
}

function lastTimestamp(list) {
  return Array.isArray(list) && list.length ? Number(list[list.length - 1]) || 0 : 0;
}

// 响应模型：只输出前台需要的字段，ipHash 永不外泄
function sanitizeOrder(order) {
  return {
    id: order.id,
    name: order.name || '',
    studentNumber: order.studentNumber || '',
    computer: order.computer || '',
    description: order.description || '',
    mobilephone: order.mobilephone || '',
    qqNumber: order.qqNumber || '',
    status: STATUSES.indexOf(order.status) >= 0 ? order.status : 'pending',
    staffNote: order.staffNote || '',
    createdAt: order.createdAt || null,
    updatedAt: order.updatedAt || null,
    handledAt: order.handledAt || null,
  };
}

// 取多个逗号分隔值里最后一段非空项：代理追加在末尾，第一段可被客户端伪造
function lastSegment(value) {
  const parts = String(value || '').split(',').map(part => part.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

// 每个 isolate 只提示一次实际命中的 IP 头名（不含 IP），便于确认平台注入了哪个头
let ipSourceLogged = false;

function noteIpSource(name) {
  if (ipSourceLogged) return;
  ipSourceLogged = true;
  console.info(`[repair] 客户端 IP 取自 ${name}`);
}

// 优先平台注入的 eo-connecting-ip，其次 x-real-ip，最后 x-forwarded-for 的最后一段
function clientIp(request) {
  for (const name of ['eo-connecting-ip', 'x-real-ip']) {
    const value = lastSegment(request.headers.get(name));
    if (value) {
      noteIpSource(name);
      return value;
    }
  }
  const forwarded = lastSegment(request.headers.get('x-forwarded-for'));
  if (forwarded) {
    noteIpSource('x-forwarded-for');
    return forwarded;
  }
  noteIpSource('共享兜底桶（缺少 IP 头）');
  return null;
}

// 去掉 IPv6 方括号、端口与 zone id，方便做网段匹配
function normalizeIp(raw) {
  let text = String(raw || '').trim();
  if (!text) return '';
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    if (end > 0) text = text.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(text)) {
    text = text.slice(0, text.lastIndexOf(':'));
  }
  const mapped = text.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) text = mapped[1];
  return text.split('%')[0];
}

function parseIpv4(text) {
  const parts = String(text || '').split('.');
  if (parts.length !== 4) return null;
  const bytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return null;
    const value = Number(parts[i]);
    if (value > 255) return null;
    bytes[i] = value;
  }
  return bytes;
}

// 支持压缩写法、内嵌 IPv4 与 zone id 的 IPv6
function parseIpv6(text) {
  let value = String(text || '').trim().toLowerCase();
  if (!value || value.indexOf(':') < 0) return null;
  value = value.split('%')[0];

  const v4 = value.match(/(^|:)((?:\d{1,3}\.){3}\d{1,3})$/);
  if (v4) {
    const bytes = parseIpv4(v4[2]);
    if (!bytes) return null;
    const hi = ((bytes[0] << 8) | bytes[1]).toString(16);
    const lo = ((bytes[2] << 8) | bytes[3]).toString(16);
    value = value.slice(0, value.length - v4[2].length) + hi + ':' + lo;
  }

  const halves = value.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups;
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = head.concat(new Array(missing).fill('0'), tail);
  } else {
    if (head.length !== 8) return null;
    groups = head;
  }

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
    const value16 = parseInt(groups[i], 16);
    bytes[i * 2] = value16 >> 8;
    bytes[i * 2 + 1] = value16 & 0xff;
  }
  return bytes;
}

function ipBytes(text) {
  return parseIpv4(text) || parseIpv6(text);
}

function parseCidr(text) {
  const [address, prefixText] = String(text || '').split('/');
  const bytes = ipBytes(address);
  const prefix = Number(prefixText);
  if (!bytes) return null;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bytes.length * 8) return null;
  return { bytes, prefix };
}

function inRange(bytes, range) {
  if (bytes.length !== range.bytes.length) return false;
  let remaining = range.prefix;
  for (let i = 0; i < bytes.length; i++) {
    if (remaining <= 0) return true;
    const take = Math.min(8, remaining);
    const mask = take === 8 ? 0xff : (0xff << (8 - take)) & 0xff;
    if ((bytes[i] & mask) !== (range.bytes[i] & mask)) return false;
    remaining -= take;
  }
  return true;
}

// IPv4 与 IPv6 统一成字节序列文本，避免同一客户端的不同写法产生多个频控桶
function canonicalIpText(raw) {
  const bytes = ipBytes(normalizeIp(raw));
  return bytes ? Array.from(bytes).join('.') : null;
}

// 导出的纯函数便于测试：白名单命中时不参与 IP 频控与 IP 验证码
export function isTrustedIp(raw) {
  const bytes = ipBytes(normalizeIp(raw));
  if (!bytes) return false;
  return TRUSTED_RANGES.some(range => inRange(bytes, range));
}

// id 只接受数字或纯数字字符串；其它值（例如 "undefined"）一律非法，不参与记录匹配
function parseOrderId(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value === 'string') {
    const text = value.trim();
    return /^[0-9]{1,16}$/.test(text) ? text : null;
  }
  return null;
}

function withinWindow(value, nowMs, windowMs) {
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return false;
  // 允许 1 分钟时钟偏差，避免上游时间略超前时漏判
  return ts <= nowMs + 60 * 1000 && nowMs - ts <= windowMs;
}

function randomInt(min, max) {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return min + (buf[0] % (max - min + 1));
}

function solve(a, b, op) {
  if (op === '+') return a + b;
  if (op === '-') return a - b;
  if (op === '×') return a * b;
  return NaN;
}

function makeChallenge() {
  const op = OPS[randomInt(0, OPS.length - 1)];
  let a;
  let b;
  if (op === '×') {
    // 乘法控制在个位数，题目心算即可完成
    a = randomInt(2, 9);
    b = randomInt(2, 9);
  } else if (op === '-') {
    a = randomInt(2, 20);
    b = randomInt(0, a);
  } else {
    a = randomInt(1, 20);
    b = randomInt(1, 20);
  }
  return { a, b, op, answer: solve(a, b, op), question: `${a} ${op} ${b} = ?` };
}

// token = base64url(JSON{a,b,op,exp}) + '.' + hmac(payload, OAUTH_STATE_SECRET)
function signChallenge(challenge, secret) {
  const exp = Math.floor(Date.now() / 1000) + CAPTCHA_TTL;
  const payload = toBase64url(new TextEncoder().encode(
    JSON.stringify({ a: challenge.a, b: challenge.b, op: challenge.op, exp })
  ));
  return hmac(payload, secret).then(sig => ({ token: `${payload}.${sig}`, expiresIn: CAPTCHA_TTL }));
}

async function verifyCaptcha(token, answer, secret) {
  if (typeof token !== 'string' || !token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!timingSafeEqual(sig, await hmac(payload, secret))) return false;
  let data;
  try {
    data = JSON.parse(fromBase64url(payload));
  } catch (e) {
    return false;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const a = Number(data.a);
  const b = Number(data.b);
  const exp = Number(data.exp);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 99 || b > 99) return false;
  if (OPS.indexOf(data.op) < 0) return false;
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  const answerText = String(answer == null ? '' : answer).trim();
  if (!/^-?\d{1,4}$/.test(answerText)) return false;
  return Number(answerText) === solve(a, b, data.op);
}

// POST 只接受 JSON 请求体；application/json;charset=utf-8 同样放行
function isJsonContentType(request) {
  const value = (request.headers.get('Content-Type') || '').trim().toLowerCase();
  return /^application\/json(?:\s*;|$)/.test(value);
}

// KV 读改写失败或值形状损坏：统一 500，日志只留简短原因，不打印请求体与 PII
function serverError(context, error) {
  console.error('[repair] 请求处理失败：', error && error.message ? error.message : String(error));
  return json(context, { ret: 1, msg: '服务暂时不可用' }, 500);
}

// 查询参数整数解析：缺省或非法值回落到 fallback
function readIntParam(raw, fallback) {
  if (raw == null || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.floor(value) : fallback;
}

async function readJsonBody(context) {
  const declared = Number(context.request.headers.get('Content-Length') || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { error: '请求体过大', status: 413 };
  }
  let raw;
  try {
    raw = await context.request.text();
  } catch (e) {
    return { error: '请求读取失败', status: 400 };
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return { error: '请求体过大', status: 413 };
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (e) {
    return { error: '请求格式错误', status: 400 };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: '请求格式错误', status: 400 };
  }
  return { body };
}

// 缺省视为空串；非字符串视为格式错误（null 返回 null）
function readText(body, key) {
  const value = body[key];
  if (value == null) return '';
  return typeof value === 'string' ? value : null;
}

// 与 src/utils/formValidation.mjs 的 validateRepairForm 保持同一套规则
function validateNewBody(body) {
  const fields = {};
  for (const key of ['name', 'studentNumber', 'computer', 'description', 'mobilephone', 'qqNumber']) {
    const value = readText(body, key);
    if (value === null) return { error: '请求格式错误' };
    fields[key] = value;
  }

  const name = fields.name.trim();
  if (!name) return { error: '请填写姓名' };
  if (name.length > LIMITS.name) return { error: '姓名不能超过20个字符' };

  // 学工号：8 位数字、Y + 8 位数字（Y 不区分大小写）或 5 位数字
  if (!/^(?:[0-9]{8}|[Yy][0-9]{8}|[0-9]{5})$/.test(fields.studentNumber)) {
    return { error: '请填写学工号' };
  }

  const computer = fields.computer.trim();
  if (computer.length > LIMITS.computer) return { error: '电脑型号不能超过20个字符' };

  const description = fields.description.trim();
  if (!description) return { error: '请填写问题描述' };
  if (description.length > LIMITS.description) return { error: '问题描述不能超过200个字符' };

  if (fields.mobilephone !== '' && !/^1[0-9]{10}$/.test(fields.mobilephone)) {
    return { error: '请填写以1开头的11位手机号' };
  }
  if (fields.qqNumber !== '' && !/^[1-9][0-9]{4,11}$/.test(fields.qqNumber)) {
    return { error: '请填写首位非0的5至12位QQ号' };
  }
  if (fields.mobilephone === '' && fields.qqNumber === '') {
    return { error: '手机号和QQ号至少填写一个' };
  }

  return {
    value: {
      name,
      studentNumber: fields.studentNumber,
      computer,
      description,
      mobilephone: fields.mobilephone,
      qqNumber: fields.qqNumber,
    },
  };
}

function hasCaptcha(body) {
  return typeof body.captchaToken === 'string'
    && body.captchaToken.length > 0
    && (typeof body.captchaAnswer === 'string' || typeof body.captchaAnswer === 'number');
}

async function handleChallenge(context) {
  const secret = context.env.OAUTH_STATE_SECRET;
  if (!secret) {
    console.error('[repair] OAUTH_STATE_SECRET 未配置');
    return json(context, { ret: 1, msg: '验证码服务未配置' }, 500);
  }
  const challenge = makeChallenge();
  const signed = await signChallenge(challenge, secret);
  return json(context, {
    ret: 0,
    data: { token: signed.token, question: challenge.question, expiresIn: signed.expiresIn },
  });
}

async function handleList(context, url) {
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  const status = url.searchParams.get('status') || 'all';
  if (status !== 'all' && STATUSES.indexOf(status) < 0) {
    return json(context, { ret: 1, msg: 'status 取值不合法' }, 400);
  }

  const keyword = (url.searchParams.get('keyword') || '').trim().toLowerCase();
  const limitParam = readIntParam(url.searchParams.get('limit'), DEFAULT_LIST_LIMIT);
  const limit = limitParam > 0 ? Math.min(limitParam, MAX_LIST_LIMIT) : DEFAULT_LIST_LIMIT;
  // offset 缺省 0；非负整数，非法或负数回落 0
  const offsetParam = readIntParam(url.searchParams.get('offset'), 0);
  const offset = offsetParam > 0 ? offsetParam : 0;

  const orders = (await readOrders())
    .map(sanitizeOrder)
    .filter(o => status === 'all' || o.status === status)
    .filter(o => !keyword || [o.name, o.studentNumber, o.description]
      .some(v => String(v).toLowerCase().indexOf(keyword) >= 0))
    .sort((a, b) => {
      const diff = (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
      if (diff !== 0) return diff;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });

  return json(context, {
    ret: 0,
    data: { orders: orders.slice(offset, offset + limit), total: orders.length, limit, offset },
  });
}

async function handleNew(context) {
  if (!isJsonContentType(context.request)) {
    return json(context, { ret: 1, msg: '请求格式错误' }, 415);
  }

  const parsed = await readJsonBody(context);
  if (parsed.error) return json(context, { ret: 1, msg: parsed.error }, parsed.status);
  const body = parsed.body;

  // 蜜罐：正常用户看不到 website 字段，填了即视为机器提交，返回成功形状（id 为空串）但不落库
  if (body.website != null && (typeof body.website !== 'string' || body.website.trim() !== '')) {
    return json(context, { ret: 0, data: { id: '', createdAt: new Date().toISOString() } });
  }

  const checked = validateNewBody(body);
  if (checked.error) return json(context, { ret: 1, msg: checked.error }, 400);
  const form = checked.value;

  const ip = clientIp(context.request);
  const trusted = isTrustedIp(ip);
  const canonical = canonicalIpText(ip);
  const ipHash = canonical ? (await sha256Hex(canonical)).slice(0, 32) : UNKNOWN_IP;
  const nowMs = Date.now();
  const ipLimit = ipHash === UNKNOWN_IP ? UNKNOWN_IP_LIMIT : IP_LIMIT;

  const rate = await readRate();
  pruneRate(rate, nowMs);
  const timestamps = Array.isArray(rate[ipHash]) ? rate[ipHash] : [];
  const recent = timestamps.filter(ts => ts > nowMs - IP_WINDOW_MS);

  // 白名单出口是校园网共享 NAT，既不计数也不触发 IP 验证码
  if (!trusted && recent.length >= ipLimit) {
    return json(context, { ret: 1, code: 'too_many_requests', msg: '提交太频繁了，请稍后再试' }, 429);
  }

  const orders = await readOrders();

  // 同一学工号 10 分钟内已有报修单时要求验证码，挡重复提交与脚本刷单
  // 学工号里的 Y 不区分大小写，冷却判断同样归一化后再比
  const studentDuplicated = orders.some(o => String(o.studentNumber || '').toUpperCase() === form.studentNumber.toUpperCase()
    && withinWindow(o.createdAt, nowMs, DEDUPE_WINDOW_MS));
  // 同一 IP 10 分钟内已有成功提交时也要验证码；unknown 兜底桶不启用，
  // 否则平台 IP 头缺失时会把所有用户当成同一个 IP
  const ipDuplicated = !trusted && ipHash !== UNKNOWN_IP
    && timestamps.some(ts => ts > nowMs - IP_DEDUPE_WINDOW_MS);

  if (studentDuplicated || ipDuplicated) {
    const secret = context.env.OAUTH_STATE_SECRET;
    if (!secret) {
      console.error('[repair] OAUTH_STATE_SECRET 未配置，无法校验验证码');
      return json(context, { ret: 1, msg: '验证码服务未配置，请联系管理员' }, 503);
    }
    if (!hasCaptcha(body)) {
      const message = studentDuplicated
        ? '该学工号刚刚提交过报修，无需重复提交'
        : '该网络刚刚提交过报修，请填写验证码后继续';
      return json(context, { ret: 1, code: 'captcha_required', msg: message }, 400);
    }
    if (!(await verifyCaptcha(body.captchaToken, body.captchaAnswer, secret))) {
      return json(context, { ret: 1, code: 'captcha_invalid', msg: '验证码不正确，请重新填写' }, 400);
    }
  }

  const createdAt = new Date(nowMs).toISOString();
  // 用时间戳作 id，同毫秒并发时递增避让，避免覆盖已有记录
  let id = nowMs;
  while (orders.some(o => String(o.id) === String(id))) id += 1;

  const record = {
    id,
    ...form,
    status: 'pending',
    staffNote: '',
    createdAt,
    updatedAt: createdAt,
    handledAt: null,
    ipHash,
  };

  orders.unshift(record);
  if (orders.length > MAX_ORDERS) {
    const dropped = orders.length - MAX_ORDERS;
    orders.length = MAX_ORDERS;
    // 只记录丢弃条数，不含任何记录内容
    console.warn(`[repair] ${ORDERS_KEY} 超过 ${MAX_ORDERS} 条上限，丢弃最旧 ${dropped} 条`);
  }
  await writeOrders(orders);

  if (!trusted) {
    rate[ipHash] = (Array.isArray(rate[ipHash]) ? rate[ipHash] : [])
      .filter(ts => ts > nowMs - RATE_KEEP_MS)
      .concat(nowMs);
    await writeRate(rate);
  }

  // 只回传 id 与创建时间，避免任何 PII 出现在公开接口响应里
  return json(context, { ret: 0, data: { id, createdAt } });
}

async function handleUpdate(context) {
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  if (!isJsonContentType(context.request)) {
    return json(context, { ret: 1, msg: '请求格式错误' }, 415);
  }

  const parsed = await readJsonBody(context);
  if (parsed.error) return json(context, { ret: 1, msg: parsed.error }, parsed.status);
  const body = parsed.body;

  const id = parseOrderId(body.id);
  if (!id) {
    return json(context, { ret: 1, msg: 'id 参数不合法' }, 400);
  }
  if (typeof body.status !== 'string' || STATUSES.indexOf(body.status) < 0) {
    return json(context, { ret: 1, msg: 'status 取值不合法' }, 400);
  }
  if (body.staffNote != null && typeof body.staffNote !== 'string') {
    return json(context, { ret: 1, msg: '请求格式错误' }, 400);
  }
  const hasNote = body.staffNote != null;
  const staffNote = hasNote ? body.staffNote : '';
  if (hasNote && staffNote.length > LIMITS.staffNote) {
    return json(context, { ret: 1, msg: '处理备注不能超过500个字符' }, 400);
  }

  const orders = await readOrders();
  const index = orders.findIndex(o => parseOrderId(o.id) === id);
  if (index < 0) {
    return json(context, { ret: 1, msg: '未找到该报修单' }, 404);
  }

  const current = orders[index];
  const updatedAt = new Date().toISOString();
  // handledAt 只在 done 时保留（重复置为 done 不刷新首次处理时间），回退状态时清空
  const handledAt = body.status === 'done' ? (current.handledAt || updatedAt) : null;

  const next = {
    id: current.id,
    name: current.name || '',
    studentNumber: current.studentNumber || '',
    computer: current.computer || '',
    description: current.description || '',
    mobilephone: current.mobilephone || '',
    qqNumber: current.qqNumber || '',
    status: body.status,
    staffNote: hasNote ? staffNote : (current.staffNote || ''),
    createdAt: current.createdAt || null,
    updatedAt,
    handledAt,
    ipHash: current.ipHash || null,
  };
  orders[index] = next;
  await writeOrders(orders);

  return json(context, { ret: 0, data: sanitizeOrder(next) });
}

async function handleDelete(context, url) {
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  const rawId = url.searchParams.get('id');
  if (rawId == null || rawId.trim() === '') {
    return json(context, { ret: 1, msg: '缺少 id 参数' }, 400);
  }
  const id = parseOrderId(rawId);
  if (!id) {
    return json(context, { ret: 1, msg: 'id 参数不合法' }, 400);
  }

  const orders = await readOrders();
  const next = orders.filter(o => parseOrderId(o.id) !== id);
  if (next.length === orders.length) {
    return json(context, { ret: 1, msg: '未找到该报修单' }, 404);
  }

  await writeOrders(next);
  return json(context, { ret: 0, msg: 'deleted' });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const action = actionOf(url);
  try {
    if (action === 'challenge') return await handleChallenge(context);
    if (action === 'list') return await handleList(context, url);
    return json(context, { ret: 1, msg: '接口不存在' }, 404);
  } catch (e) {
    return serverError(context, e);
  }
}

export async function onRequestPost(context) {
  const action = actionOf(new URL(context.request.url));
  try {
    if (action === 'new') return await handleNew(context);
    if (action === 'update') return await handleUpdate(context);
    return json(context, { ret: 1, msg: '接口不存在' }, 404);
  } catch (e) {
    return serverError(context, e);
  }
}

export async function onRequestDelete(context) {
  const url = new URL(context.request.url);
  try {
    if (actionOf(url) !== 'detail') {
      return json(context, { ret: 1, msg: '接口不存在' }, 404);
    }
    return await handleDelete(context, url);
  } catch (e) {
    return serverError(context, e);
  }
}

export function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: corsHeaders(context) });
}
