const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_INDEX = new Map(Array.from(B64_CHARS, (char, index) => [char, index]))

function utf8Encode(text: string) {
  return new TextEncoder().encode(String(text))
}

function utf8Decode(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('不是合法的 UTF-8 字节序列')
  }
}

function hexToBytes(input: string) {
  const raw = String(input ?? '')
    .replace(/0x/gi, '')
    .replace(/%/g, '')
    .replace(/[\s,;:_-]+/g, '')
  if (!raw) return new Uint8Array(0)
  if (!/^[0-9a-fA-F]+$/.test(raw)) throw new Error('包含非法的十六进制字符')
  if (raw.length % 2 !== 0) throw new Error('十六进制位数必须为偶数')
  const bytes = new Uint8Array(raw.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

function bytesToBase64(bytes: Uint8Array) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = bytes[i + 1]
    const b2 = bytes[i + 2]
    out += B64_CHARS[b0 >> 2]
    out += B64_CHARS[((b0 & 3) << 4) | ((b1 || 0) >> 4)]
    out += i + 1 < bytes.length ? B64_CHARS[((b1 & 15) << 2) | ((b2 || 0) >> 6)] : '='
    out += i + 2 < bytes.length ? B64_CHARS[b2 & 63] : '='
  }
  return out
}

function base64ToBytes(text: string) {
  const clean = String(text ?? '').trim()
  if (!clean) return new Uint8Array(0)
  const compact = clean.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) throw new Error('不是合法的 BASE64 字符串')
  const normalized = compact.replace(/=+$/, '')
  if (normalized.length % 4 === 1) throw new Error('BASE64 字符串长度不正确')

  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of normalized) {
    buffer = (buffer << 6) | (B64_INDEX.get(char) as number)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return Uint8Array.from(out)
}

export function encodeBase64(text: string) {
  return bytesToBase64(utf8Encode(text))
}

export function decodeBase64(text: string) {
  return utf8Decode(base64ToBytes(text))
}

export function encodeUrl(text: string) {
  try {
    return encodeURIComponent(String(text ?? ''))
  } catch {
    throw new Error('包含无法进行 URL 编码的字符（如孤立代理项）')
  }
}

export function decodeUrl(text: string) {
  const raw = String(text ?? '')
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new Error('URL 编码格式不正确（% 后应跟两位十六进制）')
  }
}

export function encodeHex(text: string) {
  return Array.from(utf8Encode(text), byte => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ')
}

export function decodeHex(text: string) {
  return utf8Decode(hexToBytes(text))
}

export function encodeUtf8(text: string) {
  return Array.from(utf8Encode(text), byte => '%' + byte.toString(16).toUpperCase().padStart(2, '0')).join('')
}

export function decodeUtf8(text: string) {
  return utf8Decode(hexToBytes(text))
}

export function encodeUnicode(text: string) {
  const raw = String(text ?? '')
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    const printable = (code >= 0x20 && code <= 0x7e) || code === 0x09 || code === 0x0a || code === 0x0d
    if (printable && code !== 0x5c) out += raw[i]
    else out += '\\u' + code.toString(16).toUpperCase().padStart(4, '0')
  }
  return out
}

export function decodeUnicode(text: string) {
  const raw = String(text ?? '')
  if (/\\u(?!\{[0-9a-fA-F]{1,6}\}|[0-9a-fA-F]{4})/.test(raw)) {
    throw new Error('存在无法识别的 \\u 转义')
  }
  return raw
    .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (_all, hex: string) => {
      const code = parseInt(hex, 16)
      if (code > 0x10ffff) throw new Error('码点超出 Unicode 范围：' + hex)
      return String.fromCodePoint(code)
    })
    .replace(/\\u([0-9a-fA-F]{4})/g, (_all, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0'
}

export function encodeHtml(text: string) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function decodeHtml(text: string) {
  return String(text ?? '').replace(
    /&(#(?:[xX])[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (all, body: string) => {
      if (body[0] === '#') {
        const hex = body[1] === 'x' || body[1] === 'X'
        const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return all
        return String.fromCodePoint(code)
      }
      const named = HTML_ENTITIES[body.toLowerCase()]
      return named === undefined ? all : named
    }
  )
}

export function encodeAscii(text: string) {
  return Array.from(String(text ?? ''), char => {
    const code = char.codePointAt(0) as number
    return code >= 0xd800 && code <= 0xdfff ? 0xfffd : code
  }).join(' ')
}

export function decodeAscii(text: string) {
  const raw = String(text ?? '').trim()
  if (!raw) return ''
  return raw
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(part => {
      let code: number
      if (/^0[xX][0-9a-fA-F]+$/.test(part)) code = parseInt(part.slice(2), 16)
      else if (/^[0-9]+$/.test(part)) code = Number(part)
      else throw new Error('请用空格分隔十进制码点，或使用 0x 前缀的十六进制')
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        throw new Error('码点超出 Unicode 范围：' + part)
      }
      return String.fromCodePoint(code)
    })
    .join('')
}

export function parseTimestamp(input: string) {
  const raw = String(input ?? '').trim()
  if (!raw) throw new Error('请输入时间戳或日期时间')

  let ms: number
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const num = Number(raw)
    if (!Number.isFinite(num)) throw new Error('时间戳数值无效')
    ms = Math.abs(num) < 1e10 ? Math.round(num * 1000) : Math.round(num)
  } else {
    const normalized = normalizeDateTime(raw)
    ms = Date.parse(normalized)
    if (Number.isNaN(ms)) throw new Error('无法识别的时间格式，可输入时间戳或 2026-12-04 23:10:00')
    assertCalendarDate(normalized)
  }
  if (Math.abs(ms) > 8.64e15) throw new Error('时间戳超出可表示范围')
  return ms
}

const DATE_PREFIX = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[\sTt](.+))?$/

function normalizeDateTime(raw: string) {
  const matched = DATE_PREFIX.exec(raw.trim())
  if (!matched) throw new Error('无法识别的时间格式，可输入时间戳或 2026-12-04 23:10:00')
  const month = Number(matched[2])
  const day = Number(matched[3])
  if (month < 1 || month > 12) throw new Error('月份应在 1 到 12 之间')
  if (day < 1 || day > 31) throw new Error('日期应在 1 到 31 之间')
  const time = matched[4] ? normalizeTime(matched[4]) : '00:00:00'
  return `${matched[1]}-${pad2(month)}-${pad2(day)}T${time}`
}

function normalizeTime(value: string) {
  const matched = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(value.trim())
  if (!matched) return value.trim()
  return `${pad2(matched[1])}:${pad2(matched[2])}:${pad2(matched[3] || 0)}${matched[4] || ''}${matched[5] || ''}`
}

function assertCalendarDate(normalized: string) {
  const matched = DATE_PREFIX.exec(normalized)
  if (!matched) return
  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  const probe = new Date(0)
  probe.setUTCHours(0, 0, 0, 0)
  probe.setUTCFullYear(year, month - 1, day)
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new Error('日期不存在，请检查年月日')
  }
}

function pad2(value: number | string) {
  return String(value).padStart(2, '0')
}

function pad4(value: number) {
  return value < 0 ? '-' + String(-value).padStart(4, '0') : String(value).padStart(4, '0')
}

export function formatLocal(ms: number) {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) throw new Error('时间无效')
  return `${pad4(date.getFullYear())}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} `
    + `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

export function formatUtc(ms: number) {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) throw new Error('时间无效')
  return `${pad4(date.getUTCFullYear())}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} `
    + `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`
}

export function relativeTime(ms: number, nowMs: number) {
  const diff = ms - nowMs
  const abs = Math.abs(diff)
  const suffix = diff >= 0 ? '后' : '前'
  if (abs < 1000) return '刚刚'
  if (abs < 60 * 1000) return `${Math.floor(abs / 1000)} 秒${suffix}`
  if (abs < 60 * 60 * 1000) return `${Math.floor(abs / (60 * 1000))} 分钟${suffix}`
  if (abs < 24 * 60 * 60 * 1000) return `${Math.floor(abs / (60 * 60 * 1000))} 小时${suffix}`
  if (abs < 30 * 24 * 60 * 60 * 1000) return `${Math.floor(abs / (24 * 60 * 60 * 1000))} 天${suffix}`
  return `${Math.floor(abs / (30 * 24 * 60 * 60 * 1000))} 个月${suffix}`
}

export interface TimestampInfo {
  seconds: number
  millis: number
  local: string
  utc: string
  iso: string
  relative: string
}

export function timestampInfo(ms: number, nowMs?: number): TimestampInfo {
  return {
    seconds: Math.floor(ms / 1000),
    millis: Math.round(ms),
    local: formatLocal(ms),
    utc: formatUtc(ms),
    iso: new Date(ms).toISOString(),
    relative: relativeTime(ms, nowMs === undefined ? Date.now() : nowMs)
  }
}
