import assert from "node:assert/strict";
import test from "node:test";
import * as codec from "../src/utils/codec.mjs";

test("BASE64 往返中文与表情", () => {
  const text = "你好，CIC 2026 😀";
  const encoded = codec.encodeBase64(text);
  assert.match(encoded, /^[A-Za-z0-9+/]+=*$/);
  assert.equal(codec.decodeBase64(encoded), text);
});

test("BASE64 兼容 URL 安全变体与换行", () => {
  const encoded = codec.encodeBase64("a?b>c").replace(/\+/g, "-").replace(/\//g, "_");
  assert.equal(codec.decodeBase64(encoded), "a?b>c");
  const wrapped = codec.encodeBase64("hello world").replace(/(.{4})/g, "$1\n");
  assert.equal(codec.decodeBase64(wrapped), "hello world");
});

test("BASE64 非法输入报错", () => {
  assert.throws(() => codec.decodeBase64("===="), /BASE64/);
  assert.throws(() => codec.decodeBase64("A"), /BASE64/);
  assert.throws(() => codec.decodeBase64("//8="), /UTF-8/);
});

test("URL 编码解码", () => {
  const text = "中文 & 空格=/?#";
  assert.equal(codec.decodeUrl(codec.encodeUrl(text)), text);
  assert.equal(codec.encodeUrl("a b"), "a%20b");
  assert.throws(() => codec.decodeUrl("%E4"), /URL/);
});

test("Hex 编码解码", () => {
  assert.equal(codec.encodeHex("你好"), "E4 BD A0 E5 A5 BD");
  assert.equal(codec.decodeHex("E4 BD A0 E5 A5 BD"), "你好");
  assert.equal(codec.decodeHex("0xe4 0xbd 0xa0"), "你");
  assert.equal(codec.decodeHex("e4bda0"), "你");
  assert.throws(() => codec.decodeHex("ABC"), /偶数/);
  assert.throws(() => codec.decodeHex("ZZ"), /十六进制/);
  assert.throws(() => codec.decodeHex("FF"), /UTF-8/);
});

test("UTF-8 百分号编码解码", () => {
  assert.equal(codec.encodeUtf8("A中"), "%41%E4%B8%AD");
  assert.equal(codec.decodeUtf8("%41%E4%B8%AD"), "A中");
  // 同一字节序列也能直接喂十六进制
  assert.equal(codec.decodeUtf8("41 E4 B8 AD"), "A中");
});

test("Unicode 转义往返", () => {
  assert.equal(codec.encodeUnicode("中"), "\\u4E2D");
  assert.equal(codec.encodeUnicode("A中\n"), "A\\u4E2D\n");
  assert.equal(codec.encodeUnicode("😀"), "\\uD83D\\uDE00");
  assert.equal(codec.decodeUnicode("\\u4E2D\\u6587"), "中文");
  assert.equal(codec.decodeUnicode("\\uD83D\\uDE00"), "😀");
  assert.equal(codec.decodeUnicode("\\u{1F600}"), "😀");
  assert.equal(codec.decodeUnicode("\\uD83D\\uDE00"), codec.decodeUnicode(codec.encodeUnicode("😀")));
  assert.throws(() => codec.decodeUnicode("\\uZZZZ"), /\\u/);
});

test("Unicode 往返覆盖长文本", () => {
  const text = "CIC 组宣 · Hello\\世界 123 换行\n制表\t";
  assert.equal(codec.decodeUnicode(codec.encodeUnicode(text)), text);
});

test("Unicode 编码结果可解回原文（含字面反斜杠转义）", () => {
  assert.equal(codec.encodeUnicode("\\"), "\\u005C");
  assert.equal(codec.decodeUnicode(codec.encodeUnicode("C:\\users\\u0041")), "C:\\users\\u0041");
});

test("HTML 编码解码", () => {
  assert.equal(codec.encodeHtml('<a href="x">Tom & Jerry\'s</a>'), "&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;");
  assert.equal(codec.decodeHtml("&lt;b&gt;&amp;&#39;&lt;/b&gt;"), "<b>&'</b>");
  assert.equal(codec.decodeHtml("&#x4E2D;&#25991;"), "中文");
  // 大写 X 的十六进制实体同样支持
  assert.equal(codec.decodeHtml("&#X4E2D;&#X6587;"), "中文");
  assert.equal(codec.decodeHtml("&nbsp;"), "\u00a0");
  // 未知实体与越界码点原样保留
  assert.equal(codec.decodeHtml("&unknown;"), "&unknown;");
  assert.equal(codec.decodeHtml("&#x110000;"), "&#x110000;");
  assert.equal(codec.decodeHtml("&amp;"), "&");
});

test("ASCII / Native 互转", () => {
  assert.equal(codec.encodeAscii("Hi 中"), "72 105 32 20013");
  assert.equal(codec.decodeAscii("72 105 32 20013"), "Hi 中");
  assert.equal(codec.decodeAscii("0x48 0x69"), "Hi");
  assert.equal(codec.decodeAscii("0X48 0X69"), "Hi");
  assert.equal(codec.decodeAscii("72,105"), "Hi");
  // 孤立代理项编码成替换字符，保证结果可被解码方向接受
  assert.equal(codec.encodeAscii("\uD800"), "65533");
  assert.equal(codec.decodeAscii("65533"), "\uFFFD");
  assert.throws(() => codec.decodeAscii("abc"), /码点/);
  assert.throws(() => codec.decodeAscii("1114112"), /Unicode/);
  assert.throws(() => codec.decodeAscii("55296"), /Unicode/);
});

test("URL 编码无法表示的字符给出中文错误", () => {
  assert.throws(() => codec.encodeUrl("\uD800"), /URL 编码/);
});

test("时间戳解析：秒与毫秒", () => {
  assert.equal(codec.parseTimestamp("1796264000"), 1796264000 * 1000);
  assert.equal(codec.parseTimestamp("1796264000123"), 1796264000123);
  assert.equal(codec.parseTimestamp(1796264000), 1796264000000);
});

test("时间戳量级边界：10 位按秒、11 位按毫秒", () => {
  assert.equal(codec.parseTimestamp("9999999999"), 9999999999 * 1000);
  assert.equal(codec.parseTimestamp("10000000000"), 10000000000);
  assert.equal(codec.parseTimestamp("99999999999"), 99999999999);
});

test("时间戳解析：日期时间字符串按本地时区", () => {
  const local = new Date(2026, 11, 4, 23, 10, 0).getTime();
  assert.equal(codec.parseTimestamp("2026-12-04 23:10:00"), local);
  assert.equal(codec.parseTimestamp("2026-12-04T23:10:00"), local);
  assert.equal(codec.parseTimestamp("2026/12/04 23:10:00"), local);
  // 纯日期没有时间部分，按本地 0 点解析；月和日未补零也要能解析
  assert.equal(codec.parseTimestamp("2026-12-04"), new Date(2026, 11, 4).getTime());
  assert.equal(codec.parseTimestamp("2026-12-4"), new Date(2026, 11, 4).getTime());
  assert.equal(codec.parseTimestamp("2026/1/4"), new Date(2026, 0, 4).getTime());
  // 带时间时同样接受未补零的月/日与时分秒
  assert.equal(codec.parseTimestamp("2026-12-4 23:10:00"), new Date(2026, 11, 4, 23, 10).getTime());
  assert.equal(codec.parseTimestamp("2026/1/4 8:05"), new Date(2026, 0, 4, 8, 5).getTime());
  assert.throws(() => codec.parseTimestamp("不是时间"), /时间格式/);
  assert.throws(() => codec.parseTimestamp(""), /请输入/);
});

test("时间戳解析：不存在的日期不被静默进位", () => {
  assert.throws(() => codec.parseTimestamp("2026-02-31"), /日期不存在/);
  assert.throws(() => codec.parseTimestamp("2026-02-29"), /日期不存在/);
  assert.throws(() => codec.parseTimestamp("2026-04-31"), /日期不存在/);
  assert.throws(() => codec.parseTimestamp("2026.02.31"), /日期不存在/);
  assert.throws(() => codec.parseTimestamp("2026-13-01"), /月份/);
  assert.throws(() => codec.parseTimestamp("2026-00-04"), /月份/);
  assert.equal(codec.parseTimestamp("2028-02-29"), new Date(2028, 1, 29).getTime());
});

test("时间戳解析：带时区后缀的时间同样补零", () => {
  assert.equal(codec.parseTimestamp("2026-12-04 8:05:00+08:00"), Date.parse("2026-12-04T08:05:00+08:00"));
  assert.equal(codec.parseTimestamp("2026-12-4T8:05:00Z"), Date.parse("2026-12-04T08:05:00Z"));
  assert.equal(codec.parseTimestamp("2026-12-04 23:10:00.123"), new Date(2026, 11, 4, 23, 10, 0, 123).getTime());
  // 从表格粘贴常见 Tab / 不换行空格分隔
  assert.equal(codec.parseTimestamp("2026-12-04\t23:10:00"), new Date(2026, 11, 4, 23, 10).getTime());
  assert.equal(codec.parseTimestamp("2026-12-04\u00a023:10:00"), new Date(2026, 11, 4, 23, 10).getTime());
});

test("时间戳解析：无法回读校验的写法直接拒绝", () => {
  assert.throws(() => codec.parseTimestamp("Feb 31, 2026"), /时间格式/);
  assert.throws(() => codec.parseTimestamp("02-31-2026"), /时间格式/);
  assert.throws(() => codec.parseTimestamp("12/04/2026"), /时间格式/);
});

test("年份补零到四位", () => {
  assert.equal(codec.formatLocal(codec.parseTimestamp("0026-12-04")), "0026-12-04 00:00:00");
  // Date.UTC(26, ...) 会被当成 1926，这里显式设置年份
  const early = new Date(0);
  early.setUTCFullYear(26, 11, 4);
  early.setUTCHours(0, 0, 0, 0);
  assert.equal(codec.formatUtc(early.getTime()), "0026-12-04 00:00:00");
});

test("时间戳超出可表示范围时报错", () => {
  assert.throws(() => codec.parseTimestamp("999999999999999999999999"), /范围/);
  assert.throws(() => codec.parseTimestamp("8700000000000000"), /范围/);
});

test("时间戳输出格式", () => {
  const ms = new Date(2026, 11, 4, 23, 10, 30).getTime();
  const info = codec.timestampInfo(ms, ms);
  const iso = new Date(ms).toISOString();
  assert.equal(info.seconds, Math.floor(ms / 1000));
  assert.equal(info.millis, ms);
  assert.equal(info.local, "2026-12-04 23:10:30");
  // UTC / ISO 由同一个毫秒值推导，避免测试依赖运行机器时区
  assert.equal(codec.formatUtc(ms), iso.slice(0, 19).replace("T", " "));
  assert.equal(info.iso, iso);
  assert.equal(info.relative, "刚刚");
});

test("UTC 格式对固定瞬间保持稳定", () => {
  const utcMs = Date.UTC(2026, 11, 4, 15, 10, 30);
  assert.equal(codec.formatUtc(utcMs), "2026-12-04 15:10:30");
});

test("相对时间分档", () => {
  const base = Date.parse("2026-12-04T12:00:00Z");
  assert.equal(codec.relativeTime(base - 3 * 60 * 1000, base), "3 分钟前");
  assert.equal(codec.relativeTime(base - 5 * 60 * 60 * 1000, base), "5 小时前");
  assert.equal(codec.relativeTime(base + 2 * 24 * 60 * 60 * 1000, base), "2 天后");
  // 59.999 秒不应进位成「60 秒前」
  assert.equal(codec.relativeTime(base - 59999, base), "59 秒前");
});