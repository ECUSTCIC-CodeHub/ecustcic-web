import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, beforeEach, test } from "node:test";
import * as repairApi from "../edge-functions/api/repair/[action].js";

const SITE_URL = "https://www.ecustcic.com";
const MACHINE_TOKEN = "machine-token-for-tests";
const SECRET = "oauth-state-secret-for-tests";

// activities_kv 内存桩：键不存在返回 null，get(key, 'json') 解析已存内容，
// seed() 用于注入损坏值（值存在但形状不对），无网络、无外部依赖。
const kv = {
  data: new Map(),
  async get(key, type) {
    if (!this.data.has(key)) return null;
    const raw = this.data.get(key);
    return type === "json" ? JSON.parse(raw) : raw;
  },
  async put(key, value) {
    this.data.set(key, typeof value === "string" ? value : String(value));
  },
  read(key) {
    if (!this.data.has(key)) return null;
    return JSON.parse(this.data.get(key));
  },
  seed(key, value) {
    this.data.set(key, JSON.stringify(value));
  }
};

let baseEnv;

before(() => {
  globalThis.activities_kv = kv;
  baseEnv = { OAUTH_STATE_SECRET: SECRET, SITE_URL, MACHINE_TOKEN };
});

beforeEach(() => {
  kv.data.clear();
});

function makeContext(path, { method = "GET", headers = {}, body, env } = {}) {
  return {
    request: new Request(`${SITE_URL}${path}`, { method, headers, body }),
    env: { ...baseEnv, ...env }
  };
}

function adminContext(path, options = {}) {
  return makeContext(path, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${MACHINE_TOKEN}` }
  });
}

function makeForm(overrides = {}) {
  return {
    name: "张三",
    studentNumber: "12345678",
    computer: "ThinkPad X1",
    description: "电脑无法开机",
    mobilephone: "13812345678",
    qqNumber: "",
    ...overrides
  };
}

// 默认用 eo-connecting-ip 指定来源；ip: null 时完全不发送 IP 头，走 unknown 共享桶
function newRequest(formOverrides = {}, { ip = "10.0.0.1", headers = {}, contentType } = {}) {
  const merged = { ...(headers || {}) };
  if (contentType !== "") merged["Content-Type"] = contentType || "application/json";
  if (ip) merged["eo-connecting-ip"] = ip;
  return makeContext("/api/repair/new", {
    method: "POST",
    headers: merged,
    body: JSON.stringify(makeForm(formOverrides))
  });
}

function submitNew(formOverrides = {}, options) {
  return repairApi.onRequestPost(newRequest(formOverrides, options));
}

async function challenge() {
  const response = await repairApi.onRequestGet(makeContext("/api/repair/challenge"));
  assert.equal(response.status, 200);
  return (await response.json()).data;
}

function solveQuestion(question) {
  const match = question.match(/^(\d+) ([+-×]) (\d+) = \?$/);
  assert.ok(match, `题面格式不符: ${question}`);
  const a = Number(match[1]);
  const b = Number(match[3]);
  if (match[2] === "+") return a + b;
  if (match[2] === "-") return a - b;
  return a * b;
}

function expectedHash(ip) {
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

function makeOrder(overrides = {}) {
  const createdAt = new Date().toISOString();
  return {
    id: 1700000000000,
    name: "李四",
    studentNumber: "12345678",
    computer: "",
    description: "屏幕闪烁",
    mobilephone: "13800000000",
    qqNumber: "",
    status: "pending",
    staffNote: "",
    createdAt,
    updatedAt: createdAt,
    handledAt: null,
    ipHash: "a".repeat(32),
    ...overrides
  };
}

function captureConsole() {
  const origin = { error: console.error, warn: console.warn };
  const logs = { error: [], warn: [] };
  console.error = (...args) => logs.error.push(args.map(String).join(" "));
  console.warn = (...args) => logs.warn.push(args.map(String).join(" "));
  return {
    logs,
    restore() {
      console.error = origin.error;
      console.warn = origin.warn;
    }
  };
}

// ── 验证码 ──

test("challenge 返回题面与签名 token，并禁止缓存", async () => {
  const response = await repairApi.onRequestGet(makeContext("/api/repair/challenge"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Content-Type"), "application/json");

  const body = await response.json();
  assert.equal(body.ret, 0);
  assert.deepEqual(Object.keys(body.data).sort(), ["expiresIn", "question", "token"]);
  assert.match(body.data.question, /^\d+ [+-×] \d+ = \?$/);
  assert.match(body.data.token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(body.data.expiresIn, 300);
  assert.equal(solveQuestion(body.data.question) >= 0, true);
});

test("challenge 在缺少 OAUTH_STATE_SECRET 时返回 500", async () => {
  const captured = captureConsole();
  try {
    const response = await repairApi.onRequestGet(
      makeContext("/api/repair/challenge", { env: { OAUTH_STATE_SECRET: "" } })
    );
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.ret, 1);
    assert.equal(body.msg, "验证码服务未配置");
  } finally {
    captured.restore();
  }
});

// ── 提交 ──

test("首次提交返回 200，响应只含 id 与 createdAt", async () => {
  const response = await submitNew();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");

  const body = await response.json();
  assert.equal(body.ret, 0);
  assert.deepEqual(Object.keys(body.data).sort(), ["createdAt", "id"]);
  assert.equal(typeof body.data.id, "number");
  // 只要求是合法 ISO 时间，不依赖系统时间精度
  assert.equal(Number.isFinite(Date.parse(body.data.createdAt)), true);

  const stored = kv.read("repair:orders");
  assert.equal(stored.length, 1);
  assert.equal(stored[0].status, "pending");
  assert.equal(stored[0].handledAt, null);
  assert.equal(stored[0].ipHash, expectedHash("10.0.0.1"));
  assert.equal(stored[0].computer, "ThinkPad X1");
});

test("同一学号 10 分钟内重复提交返回 captcha_required", async () => {
  kv.seed("repair:orders", [makeOrder()]);
  const response = await submitNew();
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.ret, 1);
  assert.equal(body.code, "captcha_required");
  assert.equal(body.msg, "该学工号刚刚提交过报修，无需重复提交");
});

test("验证码答案错误返回 captcha_invalid", async () => {
  kv.seed("repair:orders", [makeOrder()]);
  const { token, question } = await challenge();
  const response = await submitNew({
    captchaToken: token,
    captchaAnswer: String(solveQuestion(question) + 1)
  });
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.code, "captcha_invalid");
  assert.equal(body.msg, "验证码不正确，请重新填写");
});

test("按 challenge 题面算出正确答案后重复提交成功", async () => {
  kv.seed("repair:orders", [makeOrder()]);
  const { token, question } = await challenge();
  const response = await submitNew({
    captchaToken: token,
    captchaAnswer: String(solveQuestion(question))
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ret, 0);

  const stored = kv.read("repair:orders");
  assert.equal(stored.length, 2);
  assert.equal(stored[0].studentNumber, "12345678");
});

test("蜜罐字段非空时返回 200 且不落库", async () => {
  const response = await submitNew({ website: "http://spam.example" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ret, 0);
  assert.equal(body.data.id, "");
  assert.equal(kv.read("repair:orders"), null);
  assert.equal(kv.data.has("repair:orders"), false);
});

test("学工号大小写不同仍按同一学工号冷却", async () => {
  const first = await submitNew({ studentNumber: "Y12345678" });
  assert.equal(first.status, 200);
  const second = await submitNew({ studentNumber: "y12345678" });
  assert.equal(second.status, 400);
  assert.equal((await second.json()).code, "captcha_required");
});

test("列表关键词对学工号大小写不敏感", async () => {
  const created = await submitNew({ studentNumber: "Y12345678" });
  assert.equal(created.status, 200);
  const response = await repairApi.onRequestGet(adminContext("/api/repair/list?keyword=y1234"));
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.total, 1);
  assert.equal(data.orders[0].studentNumber, "Y12345678");
});

test("学工号接受 8 位数字、Y+8 位数字与 5 位数字", async () => {
  for (const studentNumber of ["12345678", "23456789", "Y12345678", "Y87654321", "12345"]) {
    const response = await submitNew({ studentNumber }, { ip: "202.120.96.5" });
    assert.equal(response.status, 200, studentNumber);
  }
});

test("字段校验返回中文提示", async () => {
  const cases = [
    [{ name: "" }, "请填写姓名"],
    [{ name: "张".repeat(21) }, "姓名不能超过20个字符"],
    [{ studentNumber: "123456789" }, "请填写学工号"],
    [{ computer: "X".repeat(21) }, "电脑型号不能超过20个字符"],
    [{ description: "   " }, "请填写问题描述"],
    [{ description: "问".repeat(201) }, "问题描述不能超过200个字符"],
    [{ mobilephone: "", qqNumber: "" }, "手机号和QQ号至少填写一个"],
    [{ mobilephone: "23812345678" }, "请填写以1开头的11位手机号"],
    [{ qqNumber: "01234" }, "请填写首位非0的5至12位QQ号"],
    [{ name: 123 }, "请求格式错误"]
  ];
  for (const [overrides, message] of cases) {
    const response = await submitNew(overrides);
    assert.equal(response.status, 400, `${JSON.stringify(overrides)} 应返回 400`);
    const body = await response.json();
    assert.equal(body.ret, 1);
    assert.equal(body.msg, message);
  }
  assert.equal(kv.data.has("repair:orders"), false);
});

test("computer 去首尾空白后再判长度与入库", async () => {
  const padded = `  ${"X".repeat(20)}  `;
  const response = await submitNew({ computer: padded });
  assert.equal(response.status, 200);
  const stored = kv.read("repair:orders");
  assert.equal(stored[0].computer, "X".repeat(20));
});

// ── IP 频控 ──

test("同一 IP 10 分钟内第 16 次提交返回 429", async () => {
  const now = Date.now();
  kv.seed("repair:rate", {
    [expectedHash("10.0.0.1")]: Array.from({ length: 15 }, (_, i) => now - i * 1000)
  });
  const response = await submitNew({ studentNumber: "12345678" });
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.ret, 1);
  assert.equal(body.code, "too_many_requests");
  assert.equal(kv.data.has("repair:orders"), false);
});

test("同一 IP 10 分钟内第二次提交需要网络验证码，答对后放行", async () => {
  const first = await submitNew({ studentNumber: "12345678" }, { ip: "203.0.113.9" });
  assert.equal(first.status, 200);

  const second = await submitNew({ studentNumber: "23456789" }, { ip: "203.0.113.9" });
  assert.equal(second.status, 400);
  const secondBody = await second.json();
  assert.equal(secondBody.code, "captcha_required");
  assert.equal(secondBody.msg, "该网络刚刚提交过报修，请填写验证码后继续");

  const { token, question } = await challenge();
  const third = await submitNew({
    studentNumber: "23456789",
    captchaToken: token,
    captchaAnswer: String(solveQuestion(question))
  }, { ip: "203.0.113.9" });
  assert.equal(third.status, 200);
});

test("同一客户端的 IPv4 与 IPv4-mapped 写法落到同一个频控桶", async () => {
  const first = await submitNew({ studentNumber: "12345678" }, { ip: "203.0.113.50" });
  assert.equal(first.status, 200);
  const second = await submitNew({ studentNumber: "23456789" }, { ip: "::ffff:203.0.113.50" });
  assert.equal(second.status, 400);
  assert.equal((await second.json()).code, "captcha_required");
  assert.equal(Object.keys(kv.read("repair:rate")).length, 1);
});

test("白名单 IP 跳过 IP 频控与网络验证码", async () => {
  for (let i = 0; i < 3; i++) {
    const response = await submitNew({ studentNumber: String(20000000 + i) }, { ip: "202.120.96.5" });
    assert.equal(response.status, 200, `第 ${i + 1} 次应成功`);
  }
  assert.equal(kv.data.has("repair:rate"), false);
});

test("白名单覆盖 IPv6 校园网段", async () => {
  const first = await submitNew({ studentNumber: "12345678" }, { ip: "2408:860c:0:9300::1" });
  assert.equal(first.status, 200);
  const second = await submitNew({ studentNumber: "23456789" }, { ip: "2408:860c:0:9300::2" });
  assert.equal(second.status, 200);
});

function ipToBigInt(ip) {
  if (ip.includes(":")) {
    let text = ip.toLowerCase();
    const v4 = text.match(/(^|:)((?:\d{1,3}\.){3}\d{1,3})$/);
    if (v4) {
      const parts = v4[2].split(".").map(Number);
      text = text.slice(0, text.length - v4[2].length)
        + ((parts[0] << 8) | parts[1]).toString(16) + ":"
        + ((parts[2] << 8) | parts[3]).toString(16);
    }
    const halves = text.split("::");
    const head = halves[0] ? halves[0].split(":") : [];
    const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
    const groups = halves.length === 2
      ? head.concat(new Array(8 - head.length - tail.length).fill("0"), tail)
      : head;
    return groups.reduce((value, group) => (value << 16n) | BigInt(parseInt(group, 16)), 0n);
  }
  return ip.split(".").reduce((value, part) => (value << 8n) | BigInt(Number(part)), 0n);
}

function bigIntToIp(value, bits) {
  if (bits === 32) {
    return [24n, 16n, 8n, 0n].map(shift => Number((value >> shift) & 255n)).join(".");
  }
  const groups = [];
  for (let shift = 112n; shift >= 0n; shift -= 16n) {
    groups.push(((value >> shift) & 0xffffn).toString(16));
  }
  return groups.join(":");
}

test("白名单清单与需求逐条一致，且每个网段边界匹配", () => {
  assert.deepEqual(repairApi.TRUSTED_CIDRS, [
    "210.51.42.0/24",
    "210.13.73.32/28",
    "58.246.50.1/25",
    "202.120.96.0/20",
    "59.78.88.0/21",
    "59.78.96.0/20",
    "175.185.0.0/20",
    "49.52.32.0/20",
    "219.220.218.0/23",
    "219.220.220.0/22",
    "180.169.49.128/25",
    "116.247.126.120/29",
    "116.236.209.128/26",
    "116.236.209.192/26",
    "116.228.3.0/28",
    "116.228.241.0/24",
    "101.230.76.128/25",
    "114.94.170.64/26",
    "2408:860c:0:9300::/56",
    "2408:860c:91::/48",
    "2408:860c:40::/48",
    "2001:da8:8007::/48",
    "240c:0704::/32",
    "240e:0688:0044::/48",
    "240e:0688:0043::/48",
    "240e:0688:0048::/48"
  ]);

  const ranges = repairApi.TRUSTED_CIDRS.map(cidr => {
    const [address, prefixText] = cidr.split("/");
    const bits = address.includes(":") ? 128 : 32;
    const size = 1n << BigInt(bits - Number(prefixText));
    return { bits, base: ipToBigInt(address) & ~(size - 1n), size };
  });
  const expectedTrusted = (value, bits) => ranges.some(range =>
    range.bits === bits && value >= range.base && value < range.base + range.size);

  // 相邻网段（如 59.78.88/21 与 59.78.96/20）拼在一起，所以按整体并集判断，
  // 同时覆盖网络地址、末地址与紧邻的下一个地址
  for (const range of ranges) {
    for (const offset of [0n, range.size - 1n, range.size]) {
      const value = range.base + offset;
      if (value >= 1n << BigInt(range.bits)) continue;
      const ip = bigIntToIp(value, range.bits);
      assert.equal(repairApi.isTrustedIp(ip), expectedTrusted(value, range.bits), ip);
    }
  }
});

test("白名单网段按前缀匹配，含 host 位归一化与 IPv4-mapped IPv6", () => {
  for (const ip of [
    "210.51.42.1",
    "210.13.73.33",
    "58.246.50.1",
    "58.246.50.127",
    "202.120.96.0",
    "202.120.111.255",
    "2408:860c:0:9300::1",
    "2408:860c:91::1",
    "2408:860c:40::1",
    "2001:da8:8007::1",
    "240c:0704::1",
    "240e:688:44::1",
    "240e:688:43::1",
    "240e:688:48::1",
    "::ffff:202.120.96.5"
  ]) {
    assert.equal(repairApi.isTrustedIp(ip), true, ip);
  }
  for (const ip of [
    "210.51.43.1",
    "58.246.50.128",
    "202.120.112.0",
    "2408:860c:0:9400::1",
    "2001:da8:8008::1",
    "240d::1",
    "not-an-ip",
    ""
  ]) {
    assert.equal(repairApi.isTrustedIp(ip), false, ip);
  }
});

test("取不到 IP 时回落到 unknown 共享桶，第 31 次返回 429", async () => {
  for (let i = 0; i < 30; i++) {
    const response = await submitNew({ studentNumber: String(12340000 + i) }, { ip: null });
    assert.equal(response.status, 200, `第 ${i + 1} 次应成功`);
  }
  const blocked = await submitNew({ studentNumber: "12345678" }, { ip: null });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, "too_many_requests");

  const stored = kv.read("repair:orders");
  assert.equal(stored.length, 30);
  assert.equal(stored.every(order => order.ipHash === "unknown"), true);
  assert.deepEqual(Object.keys(kv.read("repair:rate")), ["unknown"]);
});

test("IP 依次取 eo-connecting-ip、x-real-ip、x-forwarded-for 最后一段", async () => {
  const eo = await submitNew({}, { ip: "203.0.113.1", headers: { "x-real-ip": "203.0.113.2" } });
  assert.equal(eo.status, 200);
  assert.equal(kv.read("repair:orders")[0].ipHash, expectedHash("203.0.113.1"));

  kv.data.clear();
  const realIp = await submitNew({}, {
    ip: null,
    headers: { "x-real-ip": "203.0.113.3", "x-forwarded-for": "203.0.113.4" }
  });
  assert.equal(realIp.status, 200);
  assert.equal(kv.read("repair:orders")[0].ipHash, expectedHash("203.0.113.3"));

  kv.data.clear();
  // XFF 第一段可被客户端伪造，只认最后一段
  const forwarded = await submitNew({}, {
    ip: null,
    headers: { "x-forwarded-for": "1.1.1.1, 203.0.113.5, 203.0.113.6" }
  });
  assert.equal(forwarded.status, 200);
  assert.equal(kv.read("repair:orders")[0].ipHash, expectedHash("203.0.113.6"));

  kv.data.clear();
  const spoofed = await submitNew({}, {
    ip: null,
    headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.6" }
  });
  assert.equal(spoofed.status, 200);
  assert.equal(kv.read("repair:orders")[0].ipHash, expectedHash("203.0.113.6"));
});

// ── 鉴权 ──

test("管理接口无令牌或错令牌返回 401，MACHINE_TOKEN 放行", async () => {
  const anonymous = await repairApi.onRequestGet(makeContext("/api/repair/list"));
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).msg, "unauthorized");

  const wrong = await repairApi.onRequestGet(
    makeContext("/api/repair/list", { headers: { Authorization: "Bearer not-a-token" } })
  );
  assert.equal(wrong.status, 401);

  const machine = await repairApi.onRequestGet(adminContext("/api/repair/list"));
  assert.equal(machine.status, 200);
  assert.equal((await machine.json()).ret, 0);

  const updateAnonymous = await repairApi.onRequestPost(
    makeContext("/api/repair/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: 1700000000000, status: "done" })
    })
  );
  assert.equal(updateAnonymous.status, 401);

  const deleteAnonymous = await repairApi.onRequestDelete(
    makeContext(`/api/repair/detail?id=1700000000000`, { method: "DELETE" })
  );
  assert.equal(deleteAnonymous.status, 401);
});

// ── 列表分页 ──

function seedFiveOrders() {
  const base = Date.parse("2026-12-01T00:00:00.000Z");
  const orders = Array.from({ length: 5 }, (_, i) => makeOrder({
    id: 1700000000000 + i,
    name: `用户${i}`,
    studentNumber: `1234567${i}`,
    description: `问题${i}`,
    createdAt: new Date(base + i * 60000).toISOString(),
    updatedAt: new Date(base + i * 60000).toISOString()
  }));
  kv.seed("repair:orders", orders);
  return orders;
}

test("list 支持 offset/limit，total 为过滤后总数，倒序且不含 ipHash", async () => {
  seedFiveOrders();
  const response = await repairApi.onRequestGet(
    adminContext("/api/repair/list?limit=2&offset=1")
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ret, 0);
  assert.equal(body.data.total, 5);
  assert.equal(body.data.limit, 2);
  assert.equal(body.data.offset, 1);
  assert.deepEqual(body.data.orders.map(order => order.id), [1700000000003, 1700000000002]);
  for (const order of body.data.orders) {
    assert.equal("ipHash" in order, false);
  }
});

test("list 缺省 limit 为 50，超限按 200，非法 offset 回落 0", async () => {
  seedFiveOrders();

  const defaults = await (await repairApi.onRequestGet(adminContext("/api/repair/list"))).json();
  assert.equal(defaults.data.limit, 50);
  assert.equal(defaults.data.offset, 0);
  assert.equal(defaults.data.orders.length, 5);

  const capped = await (await repairApi.onRequestGet(
    adminContext("/api/repair/list?limit=9999")
  )).json();
  assert.equal(capped.data.limit, 200);

  for (const query of ["offset=-3", "offset=abc", "offset="]) {
    const body = await (await repairApi.onRequestGet(
      adminContext(`/api/repair/list?${query}`)
    )).json();
    assert.equal(body.data.offset, 0, `${query} 应回落为 0`);
  }
});

test("list 的 status 过滤后 total 为过滤后条数", async () => {
  seedFiveOrders();
  const orders = kv.read("repair:orders");
  orders[0].status = "done";
  kv.seed("repair:orders", orders);

  const body = await (await repairApi.onRequestGet(
    adminContext("/api/repair/list?status=done")
  )).json();
  assert.equal(body.data.total, 1);
  assert.equal(body.data.orders.length, 1);
  assert.equal(body.data.orders[0].status, "done");
});

// ── 更新 ──

test("update 写 handledAt、回退清空、省略 staffNote 保留原值", async () => {
  kv.seed("repair:orders", [makeOrder()]);
  const path = "/api/repair/update";
  const update = payload => repairApi.onRequestPost(adminContext(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }));

  const done = await update({ id: 1700000000000, status: "done" });
  assert.equal(done.status, 200);
  const doneData = (await done.json()).data;
  assert.equal(doneData.status, "done");
  assert.equal(typeof doneData.handledAt, "string");
  assert.equal(Number.isFinite(Date.parse(doneData.handledAt)), true);
  const firstHandledAt = doneData.handledAt;

  const again = await update({ id: 1700000000000, status: "done" });
  assert.equal((await again.json()).data.handledAt, firstHandledAt);

  const noted = await update({ id: "1700000000000", status: "done", staffNote: "已更换电源" });
  const notedData = (await noted.json()).data;
  assert.equal(notedData.staffNote, "已更换电源");
  assert.equal(notedData.handledAt, firstHandledAt);

  const reverted = await update({ id: 1700000000000, status: "processing" });
  const revertedData = (await reverted.json()).data;
  assert.equal(revertedData.handledAt, null);
  assert.equal(revertedData.staffNote, "已更换电源");

  const stored = kv.read("repair:orders");
  assert.equal(stored[0].staffNote, "已更换电源");
  assert.equal(stored[0].handledAt, null);
  assert.equal(stored[0].status, "processing");
});

test("update 的 id 不合法或不存在时返回 400/404", async () => {
  kv.seed("repair:orders", [makeOrder()]);
  const update = payload => repairApi.onRequestPost(adminContext("/api/repair/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }));

  for (const id of ["undefined", "12abc", "", null, 1.5, -1, true]) {
    const response = await update({ id, status: "done" });
    assert.equal(response.status, 400, `id=${JSON.stringify(id)} 应返回 400`);
    assert.equal((await response.json()).msg, "id 参数不合法");
  }

  const missing = await repairApi.onRequestPost(adminContext("/api/repair/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "done" })
  }));
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).msg, "id 参数不合法");

  const notFound = await update({ id: 1700000000001, status: "done" });
  assert.equal(notFound.status, 404);
  assert.equal((await notFound.json()).msg, "未找到该报修单");

  const badStatus = await update({ id: 1700000000000, status: "archived" });
  assert.equal(badStatus.status, 400);
  assert.equal((await badStatus.json()).msg, "status 取值不合法");

  const longNote = await update({ id: 1700000000000, status: "done", staffNote: "备".repeat(501) });
  assert.equal(longNote.status, 400);
  assert.equal((await longNote.json()).msg, "处理备注不能超过500个字符");
});

// ── 删除 ──

test("delete 覆盖 404、成功与参数校验", async () => {
  kv.seed("repair:orders", [makeOrder(), makeOrder({ id: 1700000000001, studentNumber: "12345679" })]);

  const notFound = await repairApi.onRequestDelete(
    adminContext("/api/repair/detail?id=1799999999999", { method: "DELETE" })
  );
  assert.equal(notFound.status, 404);
  assert.equal((await notFound.json()).msg, "未找到该报修单");

  const missing = await repairApi.onRequestDelete(
    adminContext("/api/repair/detail", { method: "DELETE" })
  );
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).msg, "缺少 id 参数");

  const invalid = await repairApi.onRequestDelete(
    adminContext("/api/repair/detail?id=undefined", { method: "DELETE" })
  );
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).msg, "id 参数不合法");

  const deleted = await repairApi.onRequestDelete(
    adminContext("/api/repair/detail?id=1700000000000", { method: "DELETE" })
  );
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { ret: 0, msg: "deleted" });
  assert.deepEqual(kv.read("repair:orders").map(order => order.id), [1700000000001]);
});

// ── KV 值损坏 ──

test("repair:orders 存在但不是数组时返回 500", async () => {
  const captured = captureConsole();
  try {
    kv.seed("repair:orders", { orders: [] });

    const list = await repairApi.onRequestGet(adminContext("/api/repair/list"));
    assert.equal(list.status, 500);
    const listBody = await list.json();
    assert.deepEqual(listBody, { ret: 1, msg: "服务暂时不可用" });
    assert.equal(list.headers.get("Cache-Control"), "no-store");

    const created = await submitNew();
    assert.equal(created.status, 500);
    assert.equal((await created.json()).msg, "服务暂时不可用");
  } finally {
    captured.restore();
  }

  assert.equal(captured.logs.error.length, 2);
  for (const line of captured.logs.error) {
    assert.equal(line.includes("张三"), false);
    assert.equal(line.includes("13812345678"), false);
    assert.equal(line.includes("12345678"), false);
  }
});

test("repair:rate 存在但不是对象时返回 500", async () => {
  const captured = captureConsole();
  try {
    kv.seed("repair:rate", [1, 2, 3]);
    const response = await submitNew();
    assert.equal(response.status, 500);
    assert.equal((await response.json()).msg, "服务暂时不可用");
  } finally {
    captured.restore();
  }
  // 500 之前没有写入任何报修单
  assert.equal(kv.data.has("repair:orders"), false);
});

test("MAX_ORDERS 截断时告警丢弃条数且不带记录内容", async () => {
  const base = Date.parse("2026-12-01T00:00:00.000Z");
  const orders = Array.from({ length: 2000 }, (_, i) => makeOrder({
    id: 1700000000000 + i,
    studentNumber: `1234${String(i).padStart(4, "0")}`,
    createdAt: new Date(base + i).toISOString()
  }));
  kv.seed("repair:orders", orders);

  const captured = captureConsole();
  try {
    const response = await submitNew({ studentNumber: "12345678" });
    assert.equal(response.status, 200);
  } finally {
    captured.restore();
  }

  const stored = kv.read("repair:orders");
  assert.equal(stored.length, 2000);
  assert.equal(stored[0].studentNumber, "12345678");
  assert.equal(captured.logs.warn.length, 1);
  assert.match(captured.logs.warn[0], /丢弃最旧 1 条/);
  assert.equal(captured.logs.warn[0].includes("李四"), false);
});

// ── Content-Type ──

test("POST /new、/update 只接受 application/json", async () => {
  const plain = await submitNew({}, { contentType: "text/plain" });
  assert.equal(plain.status, 415);
  assert.deepEqual(await plain.json(), { ret: 1, msg: "请求格式错误" });

  const form = await submitNew({}, { contentType: "application/x-www-form-urlencoded" });
  assert.equal(form.status, 415);

  const update = await repairApi.onRequestPost(adminContext("/api/repair/update", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ id: 1700000000000, status: "done" })
  }));
  assert.equal(update.status, 415);
  assert.equal((await update.json()).msg, "请求格式错误");

  kv.seed("repair:orders", [makeOrder({ studentNumber: "12345678" })]);
  const withCharset = await submitNew({ captchaToken: "", captchaAnswer: "" }, {
    contentType: "application/json; charset=utf-8"
  });
  // 同学号未带有效验证码 → 说明 Content-Type 已放行，进入业务校验
  assert.equal(withCharset.status, 400);
  assert.equal((await withCharset.json()).code, "captcha_required");
});

test("请求体不是合法 JSON 对象时返回 400 请求格式错误", async () => {
  const notJson = await repairApi.onRequestPost(makeContext("/api/repair/new", {
    method: "POST",
    headers: { "Content-Type": "application/json", "eo-connecting-ip": "10.0.0.9" },
    body: "{oops"
  }));
  assert.equal(notJson.status, 400);
  assert.equal((await notJson.json()).msg, "请求格式错误");

  const arrayBody = await repairApi.onRequestPost(makeContext("/api/repair/new", {
    method: "POST",
    headers: { "Content-Type": "application/json", "eo-connecting-ip": "10.0.0.9" },
    body: "[]"
  }));
  assert.equal(arrayBody.status, 400);
  assert.equal((await arrayBody.json()).msg, "请求格式错误");

  const tooLarge = await repairApi.onRequestPost(makeContext("/api/repair/new", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(9 * 1024),
      "eo-connecting-ip": "10.0.0.9"
    },
    body: JSON.stringify(makeForm({ description: "问".repeat(100) }))
  }));
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).msg, "请求体过大");
});

// ── 路由与 CORS ──

test("未命中的 action 返回 404", async () => {
  const getResponse = await repairApi.onRequestGet(makeContext("/api/repair/unknown"));
  assert.equal(getResponse.status, 404);
  assert.equal((await getResponse.json()).msg, "接口不存在");

  const postResponse = await repairApi.onRequestPost(makeContext("/api/repair/unknown", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}"
  }));
  assert.equal(postResponse.status, 404);

  const deleteResponse = await repairApi.onRequestDelete(
    makeContext("/api/repair/unknown", { method: "DELETE" })
  );
  assert.equal(deleteResponse.status, 404);
});

test("OPTIONS 返回 204 且只回显 SITE_URL 来源", async () => {
  const allowed = await repairApi.onRequestOptions(makeContext("/api/repair/new", {
    method: "OPTIONS",
    headers: { Origin: SITE_URL }
  }));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), SITE_URL);
  assert.match(allowed.headers.get("Access-Control-Allow-Headers"), /Authorization/);

  const denied = await repairApi.onRequestOptions(makeContext("/api/repair/new", {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example" }
  }));
  assert.equal(denied.status, 204);
  assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
});
