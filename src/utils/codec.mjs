// src/utils/codec.mjs
// 编解码工具集的纯函数实现：不依赖 DOM，可直接在 Node 里单测。
// 所有函数在输入非法时抛错，错误信息为中文，由界面统一展示。

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Map(Array.from(B64_CHARS, (char, index) => [char, index]));

function utf8Encode(text) {
  return new TextEncoder().encode(String(text));
}

function utf8Decode(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('不是合法的 UTF-8 字节序列');
  }
}

// 宽松读取十六进制字节：兼容 "E4 B8 AD"、"e4b8ad"、"0xE4 0xB8 0xAD"、"%E4%B8%AD"
function hexToBytes(input) {
  const raw = String(input == null ? '' : input)
    .replace(/0x/gi, '')
    .replace(/%/g, '')
    .replace(/[\s,;:_-]+/g, '');
  if (!raw) return new Uint8Array(0);
  if (!/^[0-9a-fA-F]+$/.test(raw)) throw new Error('包含非法的十六进制字符');
  if (raw.length % 2 !== 0) throw new Error('十六进制位数必须为偶数');
  const bytes = new Uint8Array(raw.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | ((b1 || 0) >> 4)];
    out += i + 1 < bytes.length ? B64_CHARS[((b1 & 15) << 2) | ((b2 || 0) >> 6)] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[b2 & 63] : '=';
  }
  return out;
}

function base64ToBytes(text) {
  const clean = String(text == null ? '' : text).trim();
  if (!clean) return new Uint8Array(0);
  // 去掉空白，兼容 URL 安全变体（-_）；补位最多两位且只能在末尾
  const compact = clean.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) throw new Error('不是合法的 BASE64 字符串');
  const normalized = compact.replace(/=+$/, '');
  if (normalized.length % 4 === 1) throw new Error('BASE64 字符串长度不正确');

  const out = [];
  let buffer = 0;
  let bits = 0;
  for (const char of normalized) {
    buffer = (buffer << 6) | B64_INDEX.get(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export function encodeBase64(text) {
  return bytesToBase64(utf8Encode(text));
}

export function decodeBase64(text) {
  return utf8Decode(base64ToBytes(text));
}

export function encodeUrl(text) {
  try {
    return encodeURIComponent(String(text == null ? '' : text));
  } catch {
    // 孤立代理项等无法编码的字符会抛 URIError，转成中文提示
    throw new Error('包含无法进行 URL 编码的字符（如孤立代理项）');
  }
}

export function decodeUrl(text) {
  const raw = String(text == null ? '' : text);
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new Error('URL 编码格式不正确（% 后应跟两位十六进制）');
  }
}

export function encodeHex(text) {
  return Array.from(utf8Encode(text), byte => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function decodeHex(text) {
  return utf8Decode(hexToBytes(text));
}

// UTF-8 编码以百分号字节形式展示，和 URL 编码不同：这里只处理字节，不做保留字符判断
export function encodeUtf8(text) {
  return Array.from(utf8Encode(text), byte => '%' + byte.toString(16).toUpperCase().padStart(2, '0')).join('');
}

export function decodeUtf8(text) {
  return utf8Decode(hexToBytes(text));
}

// Unicode 转义：可打印 ASCII 与换行、制表符原样保留，其余（含反斜杠）按 UTF-16 码元写成 \uXXXX，
// 保证编码结果可以再次解码回原文
export function encodeUnicode(text) {
  const raw = String(text == null ? '' : text);
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    const printable = (code >= 0x20 && code <= 0x7e) || code === 0x09 || code === 0x0a || code === 0x0d;
    if (printable && code !== 0x5c) out += raw[i];
    else out += '\\u' + code.toString(16).toUpperCase().padStart(4, '0');
  }
  return out;
}

export function decodeUnicode(text) {
  const raw = String(text == null ? '' : text);
  if (/\\u(?!\{[0-9a-fA-F]{1,6}\}|[0-9a-fA-F]{4})/.test(raw)) {
    throw new Error('存在无法识别的 \\u 转义');
  }
  return raw
    .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (all, hex) => {
      const code = parseInt(hex, 16);
      if (code > 0x10ffff) throw new Error('码点超出 Unicode 范围：' + hex);
      return String.fromCodePoint(code);
    })
    .replace(/\\u([0-9a-fA-F]{4})/g, (all, hex) => String.fromCharCode(parseInt(hex, 16)));
}

const HTML_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0'
};

export function encodeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 解码保持宽容：无法识别的实体原样保留，避免粘贴的片段整段报错
export function decodeHtml(text) {
  return String(text == null ? '' : text).replace(
    /&(#(?:[xX])[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (all, body) => {
      if (body[0] === '#') {
        const hex = body[1] === 'x' || body[1] === 'X';
        const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return all;
        return String.fromCodePoint(code);
      }
      const named = HTML_ENTITIES[body.toLowerCase()];
      return named === undefined ? all : named;
    }
  );
}

// ASCII / Native 互转：按 Unicode 码点输出十进制，空格分隔
export function encodeAscii(text) {
  return Array.from(String(text == null ? '' : text), char => {
    const code = char.codePointAt(0);
    // 孤立代理项无法被解码方向还原，统一按替换字符输出
    return code >= 0xd800 && code <= 0xdfff ? 0xfffd : code;
  }).join(' ');
}

export function decodeAscii(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return '';
  return raw
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(part => {
      let code;
      if (/^0[xX][0-9a-fA-F]+$/.test(part)) code = parseInt(part.slice(2), 16);
      else if (/^[0-9]+$/.test(part)) code = Number(part);
      else throw new Error('请用空格分隔十进制码点，或使用 0x 前缀的十六进制');
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        throw new Error('码点超出 Unicode 范围：' + part);
      }
      return String.fromCodePoint(code);
    })
    .join('');
}

// 纯数字按量级判断单位：10 位以内视为秒，更长（11 位起）视为毫秒
export function parseTimestamp(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) throw new Error('请输入时间戳或日期时间');

  let ms;
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    if (!Number.isFinite(num)) throw new Error('时间戳数值无效');
    ms = Math.abs(num) < 1e10 ? Math.round(num * 1000) : Math.round(num);
  } else {
    const normalized = normalizeDateTime(raw);
    ms = Date.parse(normalized);
    if (Number.isNaN(ms)) throw new Error('无法识别的时间格式，可输入时间戳或 2026-12-04 23:10:00');
    assertCalendarDate(normalized);
  }
  // Date 可表示的毫秒上限为 ±8.64e15，超出后格式化会抛错，这里提前拦住
  if (Math.abs(ms) > 8.64e15) throw new Error('时间戳超出可表示范围');
  return ms;
}

const DATE_PREFIX = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[\sTt](.+))?$/;

// 月/日/时分秒补零并统一成 T 分隔：Date.parse 不接受 "2026-12-4T8:00:00"，
// 而纯日期按 UTC 解析，这里统一补上时间部分以按本地时区解析
function normalizeDateTime(raw) {
  const matched = DATE_PREFIX.exec(raw.trim());
  // 只接受 YYYY-M-D 形态：其他写法（如 Feb 31, 2026、02-31-2026）无法回读校验，会被 Date.parse 静默进位
  if (!matched) throw new Error('无法识别的时间格式，可输入时间戳或 2026-12-04 23:10:00');
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  if (month < 1 || month > 12) throw new Error('月份应在 1 到 12 之间');
  if (day < 1 || day > 31) throw new Error('日期应在 1 到 31 之间');
  const time = matched[4] ? normalizeTime(matched[4]) : '00:00:00';
  return `${matched[1]}-${pad2(month)}-${pad2(day)}T${time}`;
}

// 只补零时间主体，秒的小数与时区后缀原样保留
function normalizeTime(value) {
  const matched = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(value.trim());
  if (!matched) return value.trim();
  return `${pad2(matched[1])}:${pad2(matched[2])}:${pad2(matched[3] || 0)}${matched[4] || ''}${matched[5] || ''}`;
}

// Date.parse 会把 2026-02-31 静默进位成 03-03，这里回读校验，避免展示错位日期。
// 用 UTC 探测：本地探测会在跳日界线的时区（如 Pacific/Apia 的 2011-12-30）误判；
// 用 setUTCFullYear 而不是 Date 构造函数，否则 0–99 的年份会被当成 1900+。
function assertCalendarDate(normalized) {
  const matched = DATE_PREFIX.exec(normalized);
  if (!matched) return;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  const probe = new Date(0);
  probe.setUTCHours(0, 0, 0, 0);
  probe.setUTCFullYear(year, month - 1, day);
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new Error('日期不存在，请检查年月日');
  }
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function pad4(value) {
  return value < 0 ? '-' + String(-value).padStart(4, '0') : String(value).padStart(4, '0');
}

export function formatLocal(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) throw new Error('时间无效');
  return `${pad4(date.getFullYear())}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} `
    + `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatUtc(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) throw new Error('时间无效');
  return `${pad4(date.getUTCFullYear())}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} `
    + `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`;
}

export function relativeTime(ms, nowMs) {
  const diff = ms - nowMs;
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? '后' : '前';
  if (abs < 1000) return '刚刚';
  if (abs < 60 * 1000) return `${Math.floor(abs / 1000)} 秒${suffix}`;
  if (abs < 60 * 60 * 1000) return `${Math.floor(abs / (60 * 1000))} 分钟${suffix}`;
  if (abs < 24 * 60 * 60 * 1000) return `${Math.floor(abs / (60 * 60 * 1000))} 小时${suffix}`;
  if (abs < 30 * 24 * 60 * 60 * 1000) return `${Math.floor(abs / (24 * 60 * 60 * 1000))} 天${suffix}`;
  return `${Math.floor(abs / (30 * 24 * 60 * 60 * 1000))} 个月${suffix}`;
}

export function timestampInfo(ms, nowMs) {
  return {
    seconds: Math.floor(ms / 1000),
    millis: Math.round(ms),
    local: formatLocal(ms),
    utc: formatUtc(ms),
    iso: new Date(ms).toISOString(),
    relative: relativeTime(ms, nowMs === undefined ? Date.now() : nowMs)
  };
}