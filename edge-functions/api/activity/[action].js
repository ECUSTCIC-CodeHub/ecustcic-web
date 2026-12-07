// [action].js — Edge Function：读取/写入内容条目（活动 / 快讯）
// 使用 EdgeOne Pages KV Storage（必须在控制台启用 KV 并绑定命名为 activities_kv 的全局变量）
//
// 路由:
//   GET  /api/activity/all                       → 列表（默认只返回未隐藏的条目，不含正文）
//        ?kind=activity|news                     → 按类型过滤
//        ?limit=N                                → 限制条数，按日期倒序
//        ?includeHidden=1                        → 含隐藏条目（需管理员令牌）
//   GET  /api/activity/detail?id=x               → 单条详情（含正文）
//   POST /api/activity/all                       → 新增/更新（管理员令牌校验）
//   POST /api/activity/migrate                   → 旧版单键数据迁移到索引 + 单条键（管理员，无请求体）
//   DELETE /api/activity/detail?id=x             → 删除（管理员令牌校验）
//   OPTIONS                                      → 204 + CORS
//
// 鉴权：Authorization: Bearer <短时管理令牌>（/api/auth/token 签发）
//       或服务端配置的机器凭证 MACHINE_TOKEN（运维脚本用，不下发浏览器）
//
// KV（activities_kv 命名空间）：
//   activities:index  JSON 数组，列表需要的轻量元数据，不含正文
//                     { id, kind, title, date, author, cover, summary, link, hidden,
//                       hasContent, excerpt, imageKeys, createdAt, updatedAt }
//   activity:<id>     单条完整记录（原有字段全部保留，含 content）
//   activities:list   旧版单键存储（整个数组，含正文）；迁移完成后删除
//   activities:migrating     迁移租约 { ts, token }，60 秒视为过期；迁移结束即删除
//   activities:migrateFailed 最近一次迁移失败 { ts }，30 秒内写请求直接 503，不再重试
//
// 迁移策略：读入口只读，索引缺失时在内存里把旧数组转成索引条目返回，绝不写 KV；
// 写入口（POST/DELETE/migrate）才迁移，并用租约 + 写索引前二次确认避免覆盖并发写入。
//
// 数据模型：
//   {
//     id, kind: 'activity' | 'news',
//     title, date, author,
//     cover,       // 封面 URL，可为空，前台无封面时用无图样式
//     summary,     // 列表摘要，可为空（后台列表用索引 excerpt 兜底）
//     content,     // Markdown 正文，只存在单条键里
//     link,        // 非空 = 外链型条目，前台卡片直接跳转该地址
//     hidden,      // true = 不在前台展示（草稿/下架）
//     createdAt, updatedAt
//   }
// 兼容旧数据：缺 kind 视为 activity，缺 link/hidden/summary/cover 视为空/false。

const KINDS = ['activity', 'news'];

const INDEX_KEY = 'activities:index';
const LEGACY_KEY = 'activities:list';
const ITEM_PREFIX = 'activity:';
const LEASE_KEY = 'activities:migrating';
const FAILED_KEY = 'activities:migrateFailed';
const EXCERPT_LENGTH = 120;
const LEASE_TTL_MS = 60 * 1000;
const MIGRATE_COOLDOWN_MS = 30 * 1000;

// 字段长度上限，避免异常请求把 KV 值撑爆
const LIMITS = {
  title: 200,
  summary: 2000,
  content: 200000,
  link: 500,
  cover: 500,
  author: 60,
  date: 20,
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
      // 接口返回动态内容（含草稿），禁止任何中间层缓存
      'Cache-Control': 'no-store',
      ...corsHeaders(context),
    },
  });
}

function errorMessage(error) {
  return error && error.message ? error.message : String(error);
}

// ── KV 存取：索引只放列表元数据，正文单独一条键 ──

// 键不存在返回 null；值存在但不是数组属于数据损坏，抛错交给外层统一处理
async function readIndex() {
  const raw = await activities_kv.get(INDEX_KEY, 'json');
  if (raw == null) return null;
  if (!Array.isArray(raw)) throw new Error(`${INDEX_KEY} 值不是数组`);
  return raw.filter(item => item && typeof item === 'object');
}

async function writeIndex(list) {
  await activities_kv.put(INDEX_KEY, JSON.stringify(list));
}

async function readLegacy() {
  const raw = await activities_kv.get(LEGACY_KEY, 'json');
  if (raw == null) return null;
  if (!Array.isArray(raw)) throw new Error(`${LEGACY_KEY} 值不是数组`);
  return raw.filter(item => item && typeof item === 'object');
}

async function readItem(id) {
  const raw = await activities_kv.get(ITEM_PREFIX + id, 'json');
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
}

async function writeItem(record) {
  await activities_kv.put(ITEM_PREFIX + record.id, JSON.stringify(record));
}

// 删除失败只记录简短原因，不阻断主流程
async function deleteKey(key) {
  try {
    await activities_kv.delete(key);
  } catch (e) {
    console.warn(`[activity] 删除 ${key} 失败：${errorMessage(e)}`);
  }
}

function busyError() {
  const error = new Error('数据正在迁移');
  error.busy = true;
  return error;
}

async function readLease() {
  const raw = await activities_kv.get(LEASE_KEY, 'json');
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
}

function leaseValid(lease) {
  const ts = Number(lease && lease.ts);
  return Number.isFinite(ts) && Date.now() - ts < LEASE_TTL_MS;
}

function randomToken() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

// 最佳努力的租约：读租约 → 过期或不存在则写 now → 再读确认自己持有。
// token 用来区分同一毫秒内抢租约的两个实例；抢不到返回 null，调用方回 503。
async function acquireLease() {
  if (leaseValid(await readLease())) return null;
  const token = randomToken();
  const mine = { ts: Date.now(), token };
  await activities_kv.put(LEASE_KEY, JSON.stringify(mine));
  const confirmed = await readLease();
  return confirmed && confirmed.token === token ? mine : null;
}

// 只释放自己手里的租约，避免误删别的实例刚抢到的租约
async function releaseLease(lease) {
  if (!lease) return;
  try {
    const current = await readLease();
    if (current && current.token === lease.token) await activities_kv.delete(LEASE_KEY);
  } catch (e) {
    console.warn(`[activity] 释放迁移租约失败：${errorMessage(e)}`);
  }
}

async function readFailureTs() {
  const raw = await activities_kv.get(FAILED_KEY, 'json');
  const ts = Number(raw && raw.ts);
  return Number.isFinite(ts) ? ts : 0;
}

async function clearMigrationFailed() {
  try {
    await deleteKey(FAILED_KEY);
  } catch (e) {
    console.warn(`[activity] 清理迁移失败标记失败：${errorMessage(e)}`);
  }
}

async function markMigrationFailed() {
  try {
    await activities_kv.put(FAILED_KEY, JSON.stringify({ ts: Date.now() }));
  } catch (e) {
    console.warn(`[activity] 记录迁移失败时间失败：${errorMessage(e)}`);
  }
}

// 旧数组 → 完整记录；缺 id 的条目无法定位单条键，跳过并只记录条数
function legacyRecords(legacy) {
  const records = [];
  let skipped = 0;
  for (const raw of legacy) {
    const record = normalize(raw);
    if (record.id == null || record.id === '') {
      skipped += 1;
      continue;
    }
    records.push(record);
  }
  if (skipped) console.warn(`[activity] 旧数据中有 ${skipped} 条缺少 id，已跳过`);
  return records;
}

// 旧版单键 → 索引 + 单条键：先逐条写单条键，再二次确认索引，最后写索引并删旧键。
// 写索引前的二次确认用于避免覆盖别的实例刚写好的索引（租约过期重入时也靠它兜底）。
async function migrateLegacy(legacy) {
  const records = legacyRecords(legacy);
  for (const record of records) await writeItem(record);
  const existing = await readIndex();
  if (existing && existing.length) return { list: existing, migrated: 0 };
  const entries = records.map(indexEntry);
  await writeIndex(entries);
  await deleteKey(LEGACY_KEY);
  return { list: entries, migrated: entries.length };
}

// 读入口只读：索引缺失或为空、且旧键有数据时，在内存里转换后返回，绝不写 KV
// （读请求不能打断并发写入）；空索引不能当成"已迁移"，否则旧数据会被后续写入掩盖
async function loadIndexForRead() {
  const index = await readIndex();
  if (index && index.length) return { list: index, legacy: null };
  const legacy = await readLegacy();
  if (!legacy || !legacy.length) return { list: index || [], legacy: null };
  return { list: legacyRecords(legacy).map(indexEntry), legacy };
}

// 写入口：索引非空就直接用；索引缺失或为空、旧键有数据时用租约串行迁移。
// 迁移中或失败冷却窗口内抛 busy，由外层返回 503，避免在旧结构上继续读改写。
async function requireIndexForWrite() {
  const index = await readIndex();
  if (index && index.length) return index;
  const legacy = await readLegacy();
  if (!legacy || !legacy.length) {
    // 读旧键期间别的实例可能刚好完成迁移，再确认一次，避免拿空索引覆盖刚写好的数据
    const current = await readIndex();
    return current || [];
  }

  const failedAt = await readFailureTs();
  if (failedAt && Date.now() - failedAt < MIGRATE_COOLDOWN_MS) throw busyError();

  const lease = await acquireLease();
  if (!lease) throw busyError();
  try {
    const result = await migrateLegacy(legacy);
    await clearMigrationFailed();
    return result.list;
  } catch (e) {
    await markMigrationFailed();
    throw e;
  } finally {
    await releaseLease(lease);
  }
}

// 迁移中（busy）回 503，迁移失败回 500；两者都不在响应里暴露旧键细节
function writeUnavailable(context, error) {
  if (error && error.busy) {
    return json(context, { ret: 1, msg: '数据正在迁移，请稍后再试' }, 503);
  }
  console.warn(`[activity] 迁移旧数据失败：${errorMessage(error)}`);
  return json(context, { ret: 1, msg: '服务暂时不可用' }, 500);
}

// 补齐默认字段，保证老数据也能被前台正常渲染
function normalize(item) {
  return {
    id: item.id,
    kind: KINDS.indexOf(item.kind) >= 0 ? item.kind : 'activity',
    title: item.title || '',
    date: item.date || '',
    author: item.author || 'CIC',
    cover: item.cover || '',
    summary: item.summary || '',
    content: item.content || '',
    link: item.link || '',
    hidden: !!item.hidden,
    createdAt: item.createdAt || item.updatedAt || null,
    updatedAt: item.updatedAt || null,
  };
}

// 索引条目补齐默认值；字段白名单保证列表响应不会带出 content
function normalizeEntry(entry) {
  return {
    id: entry.id,
    kind: KINDS.indexOf(entry.kind) >= 0 ? entry.kind : 'activity',
    title: entry.title || '',
    date: entry.date || '',
    author: entry.author || 'CIC',
    cover: entry.cover || '',
    summary: entry.summary || '',
    link: entry.link || '',
    hidden: !!entry.hidden,
    hasContent: !!entry.hasContent,
    excerpt: entry.excerpt || '',
    imageKeys: Array.isArray(entry.imageKeys) ? entry.imageKeys.filter(key => typeof key === 'string') : [],
    createdAt: entry.createdAt || entry.updatedAt || null,
    updatedAt: entry.updatedAt || null,
  };
}

// 正文转纯文本：去掉代码块、HTML 标签、图片、链接语法与列表符号后压缩空白
function plainText(markdown) {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:[-+*]|\d+\.)\s+/gm, '')
    .replace(/[#>*`_~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const IMAGE_KEY_RE = /[?&]key=([^&"'\s)>#]+)/g;

// 与 cloud-functions/api/storage.js 的 collectKeys、后台 StorageList.vue 的 extractKeys 同口径：
// 支持 ?key= 与 &key=、截掉 #fragment、还原 %2F 等编码，去重
function extractImageKeys(text) {
  const src = String(text || '');
  const keys = new Set();
  IMAGE_KEY_RE.lastIndex = 0;
  let match;
  while ((match = IMAGE_KEY_RE.exec(src))) {
    let key = match[1];
    try {
      key = decodeURIComponent(key);
    } catch (e) {
      // 非法编码按原样保留
    }
    if (key) keys.add(key);
  }
  return Array.from(keys);
}

function indexEntry(record) {
  const content = String(record.content || '');
  const hasContent = content.trim().length > 0;
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    date: record.date,
    author: record.author,
    cover: record.cover,
    summary: record.summary,
    link: record.link,
    hidden: record.hidden,
    hasContent,
    excerpt: hasContent ? plainText(content).slice(0, EXCERPT_LENGTH) : '',
    imageKeys: extractImageKeys(content),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function sortByDate(list) {
  return list.sort((a, b) => {
    const diff = new Date(b.date) - new Date(a.date);
    if (diff !== 0) return diff;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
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

// 管理员校验：短时 HMAC 令牌（含 exp），或服务端机器凭证
async function isAdmin(request, context) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  if (!token) return false;

  // 机器凭证：与旧 ADMIN_TOKEN 分离（旧值历史上外泄过，不再接受）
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

// 外链校验：只允许 http(s) 绝对地址或站内相对路径，挡住 javascript:/data: 等协议
function safeUrl(value, maxLen) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  if (raw.length > maxLen) return null;
  // 站内相对路径：拒绝 //evil.com（协议相对）和 /\evil.com（浏览器把 \ 当 /）
  if (raw.startsWith('/')) {
    if (raw.startsWith('//') || raw.indexOf('\\') >= 0) return null;
    return raw;
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (e) {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return raw;
}

// 正文不做服务端 HTML 重写：
// 没有真正的 HTML 解析器时，正则/手写扫描会改坏合法内容（如 "a < b"、CommonMark autolink、
// 代码块里的示例标签），且引入新的绕过面。正文的 XSS 防护落在渲染层——前台用
// mavon-editor 渲染，其内置 FilterXSS 会按白名单过滤 HTML。若将来更换渲染方式，
// 必须同样接入 DOMPurify / FilterXSS 之类的白名单清洗。
function clip(value, maxLen) {
  return String(value == null ? '' : value).slice(0, maxLen);
}

function actionOf(context) {
  const url = new URL(context.request.url);
  return url.pathname.replace(/\/+$/, '').split('/').pop();
}

// POST /api/activity/migrate：把旧版单键数据搬成索引 + 单条键，幂等
async function migrateManually(context) {
  try {
    const index = await readIndex();
    if (index && index.length) {
      // 索引已就绪：顺手清掉可能残留的旧键，避免旧数据继续占用 KV
      await deleteKey(LEGACY_KEY);
      return json(context, { ret: 0, data: { migrated: 0, skipped: true } });
    }
    const legacy = await readLegacy();
    if (!legacy || !legacy.length) {
      // 没有旧数据时落下空索引，后续写入不再反复探测旧键
      if (!index) await writeIndex([]);
      return json(context, { ret: 0, data: { migrated: 0 } });
    }
    const lease = await acquireLease();
    if (!lease) {
      return json(context, { ret: 1, msg: '数据正在迁移，请稍后再试' }, 503);
    }
    try {
      const result = await migrateLegacy(legacy);
      if (result.migrated === 0 && result.list.length) {
        // 别的实例已经完成迁移：以现有索引为准，顺手清掉旧键
        await deleteKey(LEGACY_KEY);
        await clearMigrationFailed();
        return json(context, { ret: 0, data: { migrated: 0, skipped: true } });
      }
      await clearMigrationFailed();
      return json(context, { ret: 0, data: { migrated: result.migrated } });
    } catch (e) {
      await markMigrationFailed();
      throw e;
    } finally {
      await releaseLease(lease);
    }
  } catch (e) {
    console.warn(`[activity] 数据迁移失败：${errorMessage(e)}`);
    return json(context, { ret: 1, msg: '服务暂时不可用' }, 500);
  }
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const action = actionOf(context); // "all" | "detail"

  // 只有管理员能看到隐藏条目；明确要求草稿却没通过鉴权时直接报错，
  // 避免静默降级成公开列表导致后台误以为数据缺失
  const wantsHidden = url.searchParams.get('includeHidden') === '1';
  if (wantsHidden && !(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }
  const includeHidden = wantsHidden;

  let view;
  try {
    view = await loadIndexForRead();
  } catch (e) {
    console.warn(`[activity] 读取索引失败：${errorMessage(e)}`);
    return json(context, { ret: 1, msg: '服务暂时不可用' }, 500);
  }

  const all = view.list.map(normalizeEntry);
  const visible = includeHidden ? all : all.filter(a => !a.hidden);
  sortByDate(visible);

  if (action === 'detail') {
    const id = url.searchParams.get('id');
    const entry = visible.find(a => String(a.id) === String(id));
    if (!entry) {
      return json(context, { ret: 1, msg: '内容不存在' }, 404);
    }

    let record;
    try {
      record = await readItem(entry.id);
    } catch (e) {
      console.warn(`[activity] 读取单条内容失败：${errorMessage(e)}`);
      return json(context, { ret: 1, msg: '服务暂时不可用' }, 500);
    }
    // 惰性迁移失败时的只读兜底：旧数组里还有正文；索引落地后走不到这里，
    // 等旧键（activities:list）被迁移删除、确认线上无旧数据后即可整段删除
    if (!record && view.legacy) {
      record = view.legacy.find(item => String(item.id) === String(entry.id)) || null;
    }
    if (!record) {
      return json(context, { ret: 1, msg: '内容不存在' }, 404);
    }
    return json(context, { ret: 0, data: normalize(record) });
  }

  // 默认 / all：按类型过滤 + 限制条数
  let list = visible;
  const kind = url.searchParams.get('kind');
  if (kind) list = list.filter(a => a.kind === kind);

  const total = list.length;
  const limitParam = Number(url.searchParams.get('limit'));
  const activities = Number.isFinite(limitParam) && limitParam > 0
    ? list.slice(0, Math.min(Math.floor(limitParam), 200))
    : list;

  return json(context, {
    ret: 0,
    data: { activities, total, hiddenIncluded: includeHidden },
  });
}

export async function onRequestPost(context) {
  // 鉴权（all 与 detail 均走此入口创建/更新；migrate 同样只允许管理员）
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  if (actionOf(context) === 'migrate') {
    return migrateManually(context);
  }

  let body;
  try {
    body = await context.request.json();
  } catch (e) {
    return json(context, { ret: 1, msg: 'invalid json' }, 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json(context, { ret: 1, msg: 'invalid body' }, 400);
  }

  const { id, kind, title, cover, date, author, content, summary, link, hidden } = body;
  if (!title || !date) {
    return json(context, { ret: 1, msg: 'title 和 date 必填' }, 400);
  }
  if (String(title).length > LIMITS.title || String(summary || '').length > LIMITS.summary) {
    return json(context, { ret: 1, msg: '标题或摘要过长' }, 400);
  }
  if (String(content || '').length > LIMITS.content) {
    return json(context, { ret: 1, msg: '正文过长' }, 400);
  }

  // 链接协议白名单：服务端必须校验，前端正则只是体验层的提示
  const safeLink = safeUrl(link, LIMITS.link);
  if (safeLink === null) {
    return json(context, { ret: 1, msg: 'link 只支持 http(s) 地址或站内路径' }, 400);
  }
  const safeCover = safeUrl(cover, LIMITS.cover);
  if (safeCover === null) {
    return json(context, { ret: 1, msg: 'cover 只支持 http(s) 地址或站内路径' }, 400);
  }

  let list;
  try {
    list = await requireIndexForWrite();
  } catch (e) {
    return writeUnavailable(context, e);
  }

  // 更新 or 新增
  const idx = id ? list.findIndex(a => String(a.id) === String(id)) : -1;
  const current = idx >= 0 ? normalize(list[idx]) : null;
  const now = new Date().toISOString();

  // 用时间戳作 id，同毫秒并发时递增避让，避免覆盖已有条目
  let newId = Date.now();
  while (idx < 0 && list.some(a => String(a.id) === String(newId))) newId += 1;

  const record = {
    id: current ? current.id : newId,
    kind: KINDS.indexOf(kind) >= 0 ? kind : (current ? current.kind : 'activity'),
    title: clip(title, LIMITS.title),
    cover: safeCover,
    date: clip(date, LIMITS.date) || now.slice(0, 10),
    author: clip(author, LIMITS.author) || 'CIC',
    summary: clip(summary, LIMITS.summary),
    content: clip(content, LIMITS.content),
    link: safeLink,
    hidden: hidden === true || hidden === 'true' || hidden === 1 || hidden === '1',
    createdAt: current ? (current.createdAt || current.updatedAt || now) : now,
    updatedAt: now,
  };

  // 先写单条键再更新索引：索引始终只放元数据，正文只存在单条键里
  const entry = indexEntry(record);
  const next = idx >= 0
    ? list.map((item, i) => (i === idx ? entry : item))
    : [entry].concat(list);

  try {
    await writeItem(record);
    await writeIndex(next);
  } catch (e) {
    console.warn(`[activity] 保存内容失败：${errorMessage(e)}`);
    return json(context, { ret: 1, msg: '服务暂时不可用' }, 500);
  }

  return json(context, { ret: 0, data: record });
}

export async function onRequestDelete(context) {
  if (!(await isAdmin(context.request, context))) {
    return json(context, { ret: 1, msg: 'unauthorized' }, 401);
  }

  const url = new URL(context.request.url);
  const id = url.searchParams.get('id');
  if (!id) {
    return json(context, { ret: 1, msg: '缺少 id 参数' }, 400);
  }

  let list;
  try {
    list = await requireIndexForWrite();
  } catch (e) {
    return writeUnavailable(context, e);
  }

  const idx = list.findIndex(a => String(a.id) === String(id));
  if (idx < 0) {
    return json(context, { ret: 1, msg: '未找到该内容' }, 404);
  }

  const target = list[idx].id;
  try {
    await writeIndex(list.filter((item, i) => i !== idx));
  } catch (e) {
    console.warn(`[activity] 更新索引失败：${errorMessage(e)}`);
    return json(context, { ret: 1, msg: '服务暂时不可用' }, 500);
  }
  await deleteKey(ITEM_PREFIX + target);

  return json(context, { ret: 0, msg: 'deleted' });
}

export function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: corsHeaders(context) });
}
