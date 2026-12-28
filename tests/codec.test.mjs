import assert from 'node:assert/strict'
import test from 'node:test'
import * as codec from '../src/lib/utils/codec.ts'
import { convertVpnUrl } from '../src/lib/utils/vpnUrl.ts'

test('BASE64 往返中文与表情', () => {
  const text = '你好，CIC 2026 😀'
  const encoded = codec.encodeBase64(text)
  assert.match(encoded, /^[A-Za-z0-9+/]+=*$/)
  assert.equal(codec.decodeBase64(encoded), text)
})

test('BASE64 兼容 URL 安全变体与换行', () => {
  const encoded = codec.encodeBase64('a?b>c').replace(/\+/g, '-').replace(/\//g, '_')
  assert.equal(codec.decodeBase64(encoded), 'a?b>c')
  const wrapped = codec.encodeBase64('hello world').replace(/(.{4})/g, '$1\n')
  assert.equal(codec.decodeBase64(wrapped), 'hello world')
})

test('BASE64 非法输入报错', () => {
  assert.throws(() => codec.decodeBase64('===='), /BASE64/)
  assert.throws(() => codec.decodeBase64('A'), /BASE64/)
  assert.throws(() => codec.decodeBase64('//8='), /UTF-8/)
})

test('URL 编码解码', () => {
  const text = '中文 & 空格=/?#'
  assert.equal(codec.decodeUrl(codec.encodeUrl(text)), text)
  assert.equal(codec.encodeUrl('a b'), 'a%20b')
  assert.throws(() => codec.decodeUrl('%E4'), /URL/)
})

test('Hex 与 UTF-8 字节互转', () => {
  assert.equal(codec.encodeHex('中文'), 'E4 B8 AD E6 96 87')
  assert.equal(codec.decodeHex('e4b8ad e69687'), '中文')
  assert.equal(codec.decodeUtf8('%E4%B8%AD%E6%96%87'), '中文')
  assert.equal(codec.decodeHex('%E4%B8%AD'), '中')
  assert.throws(() => codec.decodeHex('E4B'), /偶数/)
})

test('Unicode 转义往返与增补平面', () => {
  const text = 'a\\b\n中文😀'
  const encoded = codec.encodeUnicode(text)
  assert.equal(codec.decodeUnicode(encoded), text)
  assert.equal(codec.decodeUnicode('\\u{1F600}'), '😀')
  assert.throws(() => codec.decodeUnicode('\\uZZZZ'), /\\u/)
})

test('HTML 实体编解码', () => {
  const text = `<a href="x">&'</a>`
  assert.equal(codec.decodeHtml(codec.encodeHtml(text)), text)
  assert.equal(codec.decodeHtml('&#x4E2D;&#25991;&nbsp;&unknown;'), '中文\u00a0&unknown;')
})

test('ASCII 码点互转', () => {
  assert.equal(codec.encodeAscii('中 A'), '20013 32 65')
  assert.equal(codec.decodeAscii('0x4E2D 65'), '中A')
  assert.throws(() => codec.decodeAscii('0xD800'), /Unicode/)
  assert.throws(() => codec.decodeAscii('abc'), /码点/)
})

test('时间戳解析与格式化', () => {
  const ms = codec.parseTimestamp('1796264000')
  assert.equal(ms, 1796264000000)
  assert.equal(codec.timestampInfo(ms, ms).seconds, 1796264000)
  assert.match(codec.formatUtc(ms), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  assert.throws(() => codec.parseTimestamp('2026-02-31'), /日期不存在/)
  assert.throws(() => codec.parseTimestamp('2026-13-01'), /月份/)
  assert.throws(() => codec.parseTimestamp('', ''), /请输入/)
  assert.throws(() => codec.parseTimestamp('9'.repeat(20)), /超出可表示范围/)
})

test('相对时间描述', () => {
  const now = 1796264000000
  assert.equal(codec.relativeTime(now, now), '刚刚')
  assert.equal(codec.relativeTime(now + 5000, now), '5 秒后')
  assert.equal(codec.relativeTime(now - 120000, now), '2 分钟前')
})

test('华理 VPN 网址转换', () => {
  assert.equal(convertVpnUrl('http://www.baidu.com'), 'https://www-baidu-com.sslvpn.ecust.edu.cn:8118/')
  assert.equal(convertVpnUrl('https://example.com/a?b=1#c'), 'https://example-com-s.sslvpn.ecust.edu.cn:8118/a?b=1#c')
  assert.equal(convertVpnUrl('http://example.com:8118/a'), 'https://example-com-8118-p.sslvpn.ecust.edu.cn:8118/a')
  assert.equal(convertVpnUrl('https://example.com:8118/'), 'https://example-com-8118-p-s.sslvpn.ecust.edu.cn:8118/')
  assert.throws(() => convertVpnUrl(''), /请输入/)
  assert.throws(() => convertVpnUrl('ftp://example.com'), /仅支持/)
})
