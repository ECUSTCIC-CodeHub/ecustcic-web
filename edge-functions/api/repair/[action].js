// [action].js — Edge Function：故障报修（提交 / 验证码 / 后台处理）
// 使用 EdgeOne Pages KV Storage（与控制台已绑定的 activities_kv 共用命名空间，不要新增绑定）
//
// 路由（文件路由 [action] → /api/repair/<action>）：
//   GET    /api/repair/challenge                       → 算术验证码题目 + 签名 token（公开）
//   POST   /api/repair/new                             → 提交报修单（公开）
//   GET    /api/repair/list?status=&keyword=&from=&to=&limit=&offset= → 报修单列表（管理员）
//   POST   /api/repair/update                          → 更新状态 / 处理备注（管理员）
//   DELETE /api/repair/detail?id=x                     → 删除报修单（管理员）
//   POST   /api/repair/batch                           → 批量改状态（管理员）
//   DELETE /api/repair/batch?ids=1,2,3                 → 批量删除（管理员）
//   POST   /api/repair/migrate                         → 旧版单键数据迁移到索引 + 单条键（管理员）
//   OPTIONS                                            → 204 + CORS
//
// 列表的 from/to 为 YYYY-MM-DD，按北京时间（+08:00）自然日筛选并含首尾两天；
// 批量接口的 ids 去重后最多 200 个，重复 id 只算一次；响应里只回条数与缺失 id（字符串数组）。
//
// 鉴权：Authorization: Bearer <短时管理令牌>（/api/auth/token 签发）
//       或服务端配置的机器凭证 MACHINE_TOKEN（运维脚本用，不下发浏览器）
//       公开接口不鉴权，靠验证码 / 蜜罐 / IP 频控限制滥用。
//       POST 只接受 application/json（允许带 charset），其它类型返回 415。
//
// KV（activities_kv 命名空间）：
//   repair:index   JSON 数组，列表需要的元数据
//                  { id, name, studentNumber, description, status, createdAt, updatedAt, handledAt }
//                  新单在前，最多保留 2000 条（MAX_ORDERS），超出丢弃最旧记录并删除对应单条键
//   repair:<id>    单条完整记录（含 computer、联系方式、staffNote、ipHash 等列表不需要的字段）
//   repair:rate    JSON 对象 { [ipHash]: [时间戳, ...] }，每次写入前清理 1 小时前的条目
//   repair:orders  旧版单键存储（整个数组），由 POST /api/repair/migrate 或写入口的惰性迁移接手
//   repair:migrating 迁移租约 { ts, token }，60 秒过期；写入口抢到租约才迁移旧键，列表只读不写
//   repair:migrateFailed 最近一次迁移失败 { ts }，30 秒内写请求直接 503，成功迁移后删除
//   KV 最终一致且读改写不是事务：并发提交可能互相覆盖，见 edge-functions/README.md
//   值存在但形状不对（索引或旧数组不是数组、rate 不是对象）视为损坏，直接 500，不静默当成空数据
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

const INDEX_KEY = 'repair:index';
const ORDER_KEY_PREFIX = 'repair:';
const LEGACY_ORDERS_KEY = 'repair:orders';
const RATE_KEY = 'repair:rate';
// 迁移租约：写入口抢到租约才迁移旧键，避免并发迁移互相覆盖索引
const MIGRATION_LOCK_KEY = 'repair:migrating';
const MIGRATION_LOCK_MS = 60 * 1000;
// 迁移失败后 30 秒内其它写请求直接 503，避免故障期间反复重试
const MIGRATION_FAILED_KEY = 'repair:migrateFailed';
const MIGRATION_FAILURE_MS = 30 * 1000;

// 迁移进行中或刚失败：写接口回 503，稍后再试
class MigrationBusyError extends Error {
  constructor() {
    super('数据正在迁移');
  }
}

// 索引保留上限；超出后丢弃数组末尾（最旧）的记录及其单条键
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
// 日期筛选按北京时间（固定 +08:00，无夏令时）换算自然日边界
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
// 批量改状态 / 批量删除单次最多处理的 id 数
const MAX_BATCH_IDS = 200;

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

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(error) {
  return error && error.message ? error.message : String(error);
}

function orderKey(id) {
  return `${ORDER_KEY_PREFIX}${id}`;
}

function normalizeStatus(value) {
  return STATUSES.indexOf(value) >= 0 ? value : 'pending';
}

// 索引条目：只保留列表需要的元数据，不含 ipHash、电脑型号、联系方式与处理备注
function toIndexEntry(record) {
  return {
    id: record.id,
    name: record.name || '',
    studentNumber: record.studentNumber || '',
    description: record.description || '',
    status: normalizeStatus(record.status),
    createdAt: record.createdAt || null,
    updatedAt: record.updatedAt || null,
    handledAt: record.handledAt || null,
  };
}

// 单条键缺失或形状异常时用索引条目兜底，索引没有的内容字段置空串
function fromIndexEntry(entry) {
  return {
    id: entry.id,
    name: entry.name || '',
    studentNumber: entry.studentNumber || '',
    computer: '',
    description: entry.description || '',
    mobilephone: '',
    qqNumber: '',
    status: normalizeStatus(entry.status),
    staffNote: '',
    createdAt: entry.createdAt || null,
    updatedAt: entry.updatedAt || null,
    handledAt: entry.handledAt || null,
  };
}

// activities_kv 是在控制台绑定 KV 命名空间时设置的全局变量名
// 键不存在返回 null；键存在但形状不对属于数据损坏，抛错交给外层统一 500
async function readIndex() {
  const raw = await activities_kv.get(INDEX_KEY, 'json');
  if (raw == null) return null;
  if (!Array.isArray(raw)) throw new Error(`${INDEX_KEY} 值不是数组`);
  return raw.filter(isPlainObject);
}

async function writeIndex(list) {
  await activities_kv.put(INDEX_KEY, JSON.stringify(list));
}

async function readLegacyOrders() {
  const raw = await activities_kv.get(LEGACY_ORDERS_KEY, 'json');
  if (raw == null) return null;
  if (!Array.isArray(raw)) throw new Error(`${LEGACY_ORDERS_KEY} 值不是数组`);
  return raw.filter(isPlainObject);
}

async function readRecord(id) {
  const raw = await activities_kv.get(orderKey(id), 'json');
  return isPlainObject(raw) ? raw : null;
}

async function writeRecord(record) {
  await activities_kv.put(orderKey(record.id), JSON.stringify(record));
}

// 删除失败只记录简短原因，不阻断主流程
async function deleteRecord(id) {
  try {
    await activities_kv.delete(orderKey(id));
  } catch (e) {
    console.warn(`[repair] 删除单条键失败：${errorMessage(e)}`);
  }
}

async function deleteLegacyOrders() {
  try {
    await activities_kv.delete(LEGACY_ORDERS_KEY);
  } catch (e) {
    console.warn(`[repair] 删除旧键失败：${errorMessage(e)}`);
  }
}

// 并发闸门：KV 批量读写时限制在途请求数，避免一次打满平台限流
async function mapLimit(items, limit, mapper) {
  const results = [];
  for (let start = 0; start < items.length; start += limit) {
    const chunk = items.slice(start, start + limit);
    results.push(...await Promise.all(chunk.map(mapper)));
  }
  return results;
}

// 旧版单键 → 索引 + 单条键。先写单条键，写索引前再确认一次索引确实不存在
async function migrateLegacy(orders) {
  await mapLimit(orders, 25, writeRecord);
  const existing = await readIndex();
  // 空数组说明索引还没被真正写入过（例如旧版本 migrate 落下的空索引），继续迁移
  if (existing && existing.length) return { index: existing, migrated: 0 };
  const index = orders.map(toIndexEntry);
  await writeIndex(index);
  await deleteLegacyOrders();
  return { index, migrated: index.length };
}

async function readMigrationLock() {
  const raw = await activities_kv.get(MIGRATION_LOCK_KEY, 'json');
  if (!isPlainObject(raw)) return null;
  const ts = Number(raw.ts);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  return { ts, token: typeof raw.token === 'string' ? raw.token : '' };
}

function migrationLockFresh(lock, nowMs) {
  return Boolean(lock) && nowMs - lock.ts < MIGRATION_LOCK_MS;
}

function randomToken() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

// 最佳努力的租约：写入后回读确认自己持有。token 用来区分同一毫秒内抢租约的两个实例
async function acquireMigrationLock(nowMs) {
  if (migrationLockFresh(await readMigrationLock(), nowMs)) return null;
  const token = randomToken();
  const mine = { ts: nowMs, token };
  await activities_kv.put(MIGRATION_LOCK_KEY, JSON.stringify(mine));
  const confirmed = await readMigrationLock();
  return confirmed && confirmed.token === token ? mine : null;
}

// 只释放自己手里的租约，避免误删别的实例刚抢到的租约
async function releaseMigrationLock(lock) {
  if (!lock) return;
  try {
    const current = await readMigrationLock();
    if (current && current.token === lock.token) await activities_kv.delete(MIGRATION_LOCK_KEY);
  } catch (e) {
    console.warn(`[repair] 释放迁移租约失败：${errorMessage(e)}`);
  }
}

async function readMigrationFailureTs() {
  const raw = await activities_kv.get(MIGRATION_FAILED_KEY, 'json');
  if (!isPlainObject(raw)) return 0;
  const ts = Number(raw.ts);
  return Number.isFinite(ts) ? ts : 0;
}

// 冷却记录本身写失败只告警，不影响本次响应
async function markMigrationFailed() {
  try {
    await activities_kv.put(MIGRATION_FAILED_KEY, JSON.stringify({ ts: Date.now() }));
  } catch (e) {
    console.warn(`[repair] 记录迁移失败时间失败：${errorMessage(e)}`);
  }
}

async function clearMigrationFailed() {
  try {
    await activities_kv.delete(MIGRATION_FAILED_KEY);
  } catch (e) {
    console.warn(`[repair] 清除迁移失败记录失败：${errorMessage(e)}`);
  }
}

// 迁移只在写入口触发，并受租约保护；迁移失败保持 500，随后 30 秒内其它写请求直接 503
async function runMigration(orders) {
  const failedAt = await readMigrationFailureTs();
  if (failedAt && Date.now() - failedAt < MIGRATION_FAILURE_MS) throw new MigrationBusyError();
  const lock = await acquireMigrationLock(Date.now());
  if (!lock) throw new MigrationBusyError();
  try {
    const result = await migrateLegacy(orders);
    await clearMigrationFailed();
    return result;
  } catch (e) {
    if (!(e instanceof MigrationBusyError)) await markMigrationFailed();
    throw e;
  } finally {
    await releaseMigrationLock(lock);
  }
}

// 写入口的懒迁移：抢不到租约时抛 MigrationBusyError，由外层回 503。
// 空索引不算就绪：旧键里可能还有没迁完的数据，先迁移再写，避免被后续 migrate 当成已完成
async function loadIndexForWrite() {
  const index = await readIndex();
  if (index && index.length) return index;
  const legacy = await readLegacyOrders();
  if (!legacy || legacy.length === 0) return index || [];
  return (await runMigration(legacy)).index;
}

// 读列表只读不写：索引为空时用旧数组在内存里返回，迁移交给写入口
async function readIndexForList() {
  const index = await readIndex();
  if (index && index.length) return { entries: index, legacy: null };
  const legacy = await readLegacyOrders();
  if (!legacy || legacy.length === 0) return { entries: index || [], legacy: null };
  const records = new Map(legacy.map(record => [String(record.id), record]));
  return { entries: legacy.map(toIndexEntry), legacy: records };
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
    status: normalizeStatus(order.status),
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

// 批量接口的 id 列表：逐项校验、按顺序去重（重复 id 只算一次），统一成字符串 id
function normalizeIdList(values) {
  const seen = new Set();
  const ids = [];
  for (const value of values) {
    const id = parseOrderId(value);
    if (!id) return { error: 'id 参数不合法' };
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return { ids };
}

// YYYY-MM-DD 按北京时间解析成当天 00:00:00.000 的毫秒时间戳；不存在或格式非法返回 null
function parseBeijingDate(text) {
  const match = DATE_PATTERN.exec(String(text == null ? '' : text).trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  // Date.UTC 会把 2026-02-30 顺延成 3 月 2 日、把两位年份映射到 1900+，回读校验拦住这类输入
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return utc - BEIJING_OFFSET_MS;
}

// 列表的日期筛选参数：缺省或空串表示不限；有值但非法返回错误信息
function readDateParam(raw) {
  if (raw == null || raw.trim() === '') return { ms: null };
  const ms = parseBeijingDate(raw);
  if (ms == null) return { error: '日期格式不正确' };
  return { ms };
}

// createdAt 是否落在 [fromMs, toMsExclusive) 内；缺时间戳的记录不命中
function inDateRange(createdAt, fromMs, toMsExclusive) {
  if (fromMs == null && toMsExclusive == null) return true;
  const ts = Date.parse(createdAt);
  if (!Number.isFinite(ts)) return false;
  if (fromMs != null && ts < fromMs) return false;
  if (toMsExclusive != null && ts >= toMsExclusive) return false;
  return true;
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
  if (error instanceof MigrationBusyError) {
    console.warn('[repair] 数据迁移进行中，写请求暂时拒绝');
    return json(context, { ret: 1, msg: '数据正在迁移，请稍后再试' }, 503);
  }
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

function compareIndexEntries(a, b) {
  const diff = (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
  if (diff !== 0) return diff;
  return (Number(b.id) || 0) - (Number(a.id) || 0);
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
  // 日期筛选按北京时间自然日，含首尾两天：from 取当天 00:00:00.000，to 的次日 00:00:00.000 作开区间上界
  const fromDate = readDateParam(url.searchParams.get('from'));
  if (fromDate.error) return json(context, { ret: 1, msg: fromDate.error }, 400);
  const toDate = readDateParam(url.searchParams.get('to'));
  if (toDate.error) return json(context, { ret: 1, msg: toDate.error }, 400);
  if (fromDate.ms != null && toDate.ms != null && fromDate.ms > toDate.ms) {
    return json(context, { ret: 1, msg: '起始日期不能晚于结束日期' }, 400);
  }
  const fromMs = fromDate.ms;
  const toMsExclusive = toDate.ms == null ? null : toDate.ms + DAY_MS;

  const limitParam = readIntParam(url.searchParams.get('limit'), DEFAULT_LIST_LIMIT);
  const limit = limitParam > 0 ? Math.min(limitParam, MAX_LIST_LIMIT) : DEFAULT_LIST_LIMIT;
  // offset 缺省 0；非负整数，非法或负数回落 0
  const offsetParam = readIntParam(url.searchParams.get('offset'), 0);
  const offset = offsetParam > 0 ? offsetParam : 0;

  // 索引只用来过滤、排序和分页，翻到当前页后再并行取单条键拿完整记录
  const { entries, legacy } = await readIndexForList();
  const matched = entries
    .filter(entry => status === 'all' || normalizeStatus(entry.status) === status)
    .filter(entry => !keyword || [entry.name, entry.studentNumber, entry.description]
      .some(v => String(v || '').toLowerCase().indexOf(keyword) >= 0))
    .filter(entry => inDateRange(entry.createdAt, fromMs, toMsExclusive))
    .sort(compareIndexEntries);

  const page = matched.slice(offset, offset + limit);
  const orders = await mapLimit(page, 25, async entry => {
    const record = (await readRecord(entry.id))
      || (legacy && legacy.get(String(entry.id)))
      || fromIndexEntry(entry);
    return sanitizeOrder(record);
  });

  return json(context, {
    ret: 0,
    data: { orders, total: matched.length, limit, offset },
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

  const index = await loadIndexForWrite();

  // 同一学工号 10 分钟内已有报修单时要求验证码，挡重复提交与脚本刷单
  // 学工号里的 Y 不区分大小写，冷却判断同样归一化后再比
  const studentDuplicated = index.some(o => String(o.studentNumber || '').toUpperCase() === form.studentNumber.toUpperCase()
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
  while (index.some(o => String(o.id) === String(id))) id += 1;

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

  // 先写单条记录再更新索引，索引里不会出现 ipHash 与联系方式
  await writeRecord(record);
  index.unshift(toIndexEntry(record));
  const dropped = index.length > MAX_ORDERS ? index.splice(MAX_ORDERS) : [];
  if (dropped.length) {
    // 只记录丢弃条数，不含任何记录内容
    console.warn(`[repair] ${INDEX_KEY} 超过 ${MAX_ORDERS} 条上限，丢弃最旧 ${dropped.length} 条`);
  }
  await writeIndex(index);
  await Promise.all(dropped.map(entry => deleteRecord(entry.id)));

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

  const index = await loadIndexForWrite();
  const position = index.findIndex(o => parseOrderId(o.id) === id);
  if (position < 0) {
    return json(context, { ret: 1, msg: '未找到该报修单' }, 404);
  }

  // 单条键缺失时用索引字段兜底，保证更新仍可完成
  const stored = await readRecord(id);
  if (!stored) console.warn('[repair] 单条键缺失，按索引兜底重建');
  const current = stored || fromIndexEntry(index[position]);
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
  await writeRecord(next);
  index[position] = toIndexEntry(next);
  await writeIndex(index);

  return json(context, { ret: 0, data: sanitizeOrder(next) });
}

function batchIdError(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 'id 参数不合法';
  if (ids.length > MAX_BATCH_IDS) return `id 数量不能超过 ${MAX_BATCH_IDS}`;
  return null;
}

async function handleBatchStatus(context) {
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  if (!isJsonContentType(context.request)) {
    return json(context, { ret: 1, msg: '请求格式错误' }, 415);
  }

  const parsed = await readJsonBody(context);
  if (parsed.error) return json(context, { ret: 1, msg: parsed.error }, parsed.status);
  const body = parsed.body;

  const idError = batchIdError(body.ids);
  if (idError) return json(context, { ret: 1, msg: idError }, 400);
  const normalized = normalizeIdList(body.ids);
  if (normalized.error) return json(context, { ret: 1, msg: normalized.error }, 400);

  if (typeof body.status !== 'string' || STATUSES.indexOf(body.status) < 0) {
    return json(context, { ret: 1, msg: 'status 取值不合法' }, 400);
  }

  const index = await loadIndexForWrite();
  const positions = new Map();
  index.forEach((entry, position) => {
    const id = parseOrderId(entry.id);
    if (id && !positions.has(id)) positions.set(id, position);
  });

  // 一次请求共用一个 updatedAt；handledAt 与单条更新的语义一致
  const updatedAt = new Date().toISOString();
  const missing = [];
  const targets = [];
  for (const id of normalized.ids) {
    const position = positions.get(id);
    if (position === undefined) {
      missing.push(id);
      continue;
    }
    targets.push({ id, position });
  }

  // 写入顺序沿用单条更新：先写 repair:<id>，再把内存里改好的索引写一次
  await mapLimit(targets, 25, async target => {
    const stored = await readRecord(target.id);
    if (!stored) console.warn('[repair] 单条键缺失，按索引兜底重建');
    const current = stored || fromIndexEntry(index[target.position]);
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
      staffNote: current.staffNote || '',
      createdAt: current.createdAt || null,
      updatedAt,
      handledAt,
      ipHash: current.ipHash || null,
    };
    await writeRecord(next);
    index[target.position] = toIndexEntry(next);
  });

  if (targets.length) await writeIndex(index);

  return json(context, { ret: 0, data: { updated: targets.length, missing } });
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

  const index = await loadIndexForWrite();
  const next = index.filter(o => parseOrderId(o.id) !== id);
  if (next.length === index.length) {
    return json(context, { ret: 1, msg: '未找到该报修单' }, 404);
  }

  // 先摘掉索引条目（列表立刻不可见），再删单条键
  await writeIndex(next);
  await deleteRecord(id);
  return json(context, { ret: 0, msg: 'deleted' });
}

async function handleBatchDelete(context, url) {
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  const rawIds = url.searchParams.get('ids');
  if (rawIds == null || rawIds.trim() === '') {
    return json(context, { ret: 1, msg: '缺少 id 参数' }, 400);
  }
  const parts = rawIds.split(',');
  if (parts.length > MAX_BATCH_IDS) {
    return json(context, { ret: 1, msg: `id 数量不能超过 ${MAX_BATCH_IDS}` }, 400);
  }
  const normalized = normalizeIdList(parts);
  if (normalized.error) return json(context, { ret: 1, msg: normalized.error }, 400);

  const index = await loadIndexForWrite();
  const known = new Set();
  for (const entry of index) {
    const id = parseOrderId(entry.id);
    if (id) known.add(id);
  }

  const missing = [];
  const removed = new Set();
  for (const id of normalized.ids) {
    if (known.has(id)) removed.add(id);
    else missing.push(id);
  }

  if (removed.size) {
    // 先摘索引（列表立刻不可见），再删单条键；删除失败只告警不阻断
    await writeIndex(index.filter(entry => !removed.has(parseOrderId(entry.id))));
    await mapLimit([...removed], 25, deleteRecord);
  }

  return json(context, { ret: 0, data: { deleted: removed.size, missing } });
}

async function handleMigrate(context) {
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  const index = await readIndex();
  // 只有索引里真有数据才算已迁移；空索引说明迁移没完成过，旧键里可能还有数据
  if (index && index.length) {
    // 索引就绪：顺手清掉并发迁移可能残留的旧键
    await deleteLegacyOrders();
    return json(context, { ret: 0, data: { migrated: 0, skipped: true } });
  }

  const legacy = await readLegacyOrders();
  if (!legacy || legacy.length === 0) {
    // 没有旧数据：确保索引存在，并清掉可能残留的空旧键
    if (!index) await writeIndex([]);
    if (legacy) await deleteLegacyOrders();
    return json(context, { ret: 0, data: { migrated: 0 } });
  }

  const { migrated } = await runMigration(legacy);
  return json(context, { ret: 0, data: { migrated } });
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
    if (action === 'batch') return await handleBatchStatus(context);
    if (action === 'migrate') return await handleMigrate(context);
    return json(context, { ret: 1, msg: '接口不存在' }, 404);
  } catch (e) {
    return serverError(context, e);
  }
}

export async function onRequestDelete(context) {
  const url = new URL(context.request.url);
  const action = actionOf(url);
  try {
    if (action === 'detail') return await handleDelete(context, url);
    if (action === 'batch') return await handleBatchDelete(context, url);
    return json(context, { ret: 1, msg: '接口不存在' }, 404);
  } catch (e) {
    return serverError(context, e);
  }
}

export function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: corsHeaders(context) });
}
