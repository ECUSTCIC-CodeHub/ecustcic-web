import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, beforeEach, test } from "node:test";
import * as repairApi from "../edge-functions/api/repair/[action].js";

const SITE_URL = "https://www.ecustcic.com";
const MACHINE_TOKEN = "machine-token-for-tests";
const SECRET = "oauth-state-secret-for-tests";

const INDEX_KEY = "repair:index";
const LEGACY_KEY = "repair:orders";
const LOCK_KEY = "repair:migrating";
const FAILED_KEY = "repair:migrateFailed";
const orderKey = id => `repair:${id}`;

// activities_kv 内存桩：键不存在返回 null，get(key, 'json') 解析已存内容，
// seed() 用于注入损坏值（值存在但形状不对），writes 记录写调用（断言读路径不写库），
// failPutPrefix 指定哪些键的写失败，failDelete 让单条键删除失败，
// putGate 用于卡住迁移制造并发，lockPutToken 替换落库的租约 token（模拟同毫秒被后写覆盖），
// 无网络、无外部依赖。
const kv = {
  data: new Map(),
  writes: [],
  failPut: false,
  failPutPrefix: "",
  failDelete: false,
  putGate: null,
  lockPutToken: null,
  async get(key, type) {
    if (!this.data.has(key)) return null;
    const raw = this.data.get(key);
    return type === "json" ? JSON.parse(raw) : raw;
  },
  async put(key, value) {
    this.writes.push(key);
    const gate = this.putGate;
    if (gate && key.startsWith(gate.prefix)) await gate.promise;
    if (this.failPut && (!this.failPutPrefix || key.startsWith(this.failPutPrefix))) {
      throw new Error("kv put 失败");
    }
    const stored = typeof value === "string" ? value : String(value);
    this.data.set(key, this.lockPutToken && key === LOCK_KEY
      ? JSON.stringify({ ...JSON.parse(stored), token: this.lockPutToken })
      : stored);
  },
  async delete(key) {
    this.writes.push(key);
    if (this.failDelete) throw new Error("kv delete 失败");
    this.data.delete(key);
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
  kv.writes = [];
  kv.failPut = false;
  kv.failPutPrefix = "";
  kv.failDelete = false;
  kv.putGate = null;
  kv.lockPutToken = null;
});

async function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("等待条件超时");
    await new Promise(resolve => setTimeout(resolve, 1));
  }
}

function makeContext(path, { method = "GET", headers = {}, body, env, eo } = {}) {
  const request = new Request(`${SITE_URL}${path}`, { method, headers, body });
  if (eo) request.eo = eo;
  return {
    request,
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
function newRequest(formOverrides = {}, { ip = "10.0.0.1", headers = {}, contentType, eo } = {}) {
  const merged = { ...(headers || {}) };
  if (contentType !== "") merged["Content-Type"] = contentType || "application/json";
  return makeContext("/api/repair/new", {
    method: "POST",
    headers: merged,
    body: JSON.stringify(makeForm(formOverrides)),
    eo: eo || (ip ? { clientIp: ip } : undefined)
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

// 索引条目：只放列表需要的元数据
function toEntry(order) {
  return {
    id: order.id,
    name: order.name,
    studentNumber: order.studentNumber,
    description: order.description,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    handledAt: order.handledAt
  };
}

// 按新结构落库：索引 + 每条一个单条键
function seedOrders(list) {
  kv.seed(INDEX_KEY, list.map(toEntry));
  for (const order of list) kv.seed(orderKey(order.id), order);
  return list;
}

// 按索引顺序读回完整记录，单条键缺失时为 null
function readAllOrders() {
  return (kv.read(INDEX_KEY) || []).map(entry => kv.read(orderKey(entry.id)));
}

function readIndexEntries() {
  return kv.read(INDEX_KEY) || [];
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

  const stored = readAllOrders();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].status, "pending");
  assert.equal(stored[0].handledAt, null);
  assert.equal(stored[0].ipHash, expectedHash("10.0.0.1"));
  assert.equal(stored[0].computer, "ThinkPad X1");
  // 索引只放列表元数据，不含 ipHash 与电脑型号
  const entries = readIndexEntries();
  assert.deepEqual(Object.keys(entries[0]).sort(), [
    "createdAt", "description", "handledAt", "id", "name",
    "status", "studentNumber", "updatedAt"
  ]);
  assert.equal(entries[0].id, body.data.id);
});

test("同一学号 10 分钟内重复提交返回 captcha_required", async () => {
  seedOrders([makeOrder()]);
  const response = await submitNew();
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.ret, 1);
  assert.equal(body.code, "captcha_required");
  assert.equal(body.msg, "该学工号刚刚提交过报修，无需重复提交");
});

test("验证码答案错误返回 captcha_invalid", async () => {
  seedOrders([makeOrder()]);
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
  seedOrders([makeOrder()]);
  const { token, question } = await challenge();
  const response = await submitNew({
    captchaToken: token,
    captchaAnswer: String(solveQuestion(question))
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ret, 0);

  const stored = readAllOrders();
  assert.equal(stored.length, 2);
  assert.equal(stored[0].studentNumber, "12345678");
});

test("蜜罐字段非空时返回 200 且不落库", async () => {
  const response = await submitNew({ website: "http://spam.example" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ret, 0);
  assert.equal(body.data.id, "");
  assert.equal(kv.data.size, 0);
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
  assert.equal(kv.data.size, 0);
});

test("computer 去首尾空白后再判长度与入库", async () => {
  const padded = `  ${"X".repeat(20)}  `;
  const response = await submitNew({ computer: padded });
  assert.equal(response.status, 200);
  const stored = readAllOrders();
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
  assert.equal(kv.data.has(INDEX_KEY), false);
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

  const stored = readAllOrders();
  assert.equal(stored.length, 30);
  assert.equal(stored.every(order => order.ipHash === "unknown"), true);
  assert.deepEqual(Object.keys(kv.read("repair:rate")), ["unknown"]);
});

test("只信任平台字段 request.eo.clientIp，伪造请求头不生效", async () => {
  const response = await submitNew({ studentNumber: "12345678" }, {
    ip: null,
    headers: {
      "eo-connecting-ip": "1.1.1.1",
      "x-real-ip": "2.2.2.2",
      "x-forwarded-for": "3.3.3.3, 4.4.4.4"
    }
  });
  assert.equal(response.status, 200);
  const id = (await response.json()).data.id;
  assert.equal(kv.read(`repair:${id}`).ipHash, "unknown");
  assert.deepEqual(Object.keys(kv.read("repair:rate")), ["unknown"]);
});

// ── 鉴权 ──

test("优先使用平台字段 request.eo.clientIp，忽略可伪造的请求头", async () => {
  const first = await submitNew({ studentNumber: "12345678" }, {
    eo: { clientIp: "203.0.113.77" },
    headers: { "eo-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2, 3.3.3.3" }
  });
  assert.equal(first.status, 200);
  const id = (await first.json()).data.id;
  assert.equal(kv.read(`repair:${id}`).ipHash, expectedHash("203.0.113.77"));

  const second = await submitNew({ studentNumber: "23456789" }, {
    eo: { clientIp: "203.0.113.77" }
  });
  assert.equal(second.status, 400);
  const body = await second.json();
  assert.equal(body.code, "captcha_required");
  assert.equal(body.msg, "该网络刚刚提交过报修，请填写验证码后继续");
});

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
  seedOrders(orders);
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
  const orders = seedFiveOrders();
  orders[0].status = "done";
  seedOrders(orders);

  const body = await (await repairApi.onRequestGet(
    adminContext("/api/repair/list?status=done")
  )).json();
  assert.equal(body.data.total, 1);
  assert.equal(body.data.orders.length, 1);
  assert.equal(body.data.orders[0].status, "done");
});

// ── 列表日期筛选 ──

// 北京时间文本 → UTC ISO 文本，测试机时区不影响结果
const bj = text => new Date(Date.parse(`${text}+08:00`)).toISOString();

function listResponse(query) {
  return repairApi.onRequestGet(adminContext(`/api/repair/list${query}`));
}

function seedDatedOrders() {
  const orders = [
    makeOrder({ id: 1700000000001, description: "北京 03-09 23:59:59.999" }),
    makeOrder({ id: 1700000000002, description: "北京 03-10 00:00:00.000" }),
    makeOrder({ id: 1700000000003, description: "北京 03-10 23:59:59.999" }),
    makeOrder({ id: 1700000000004, description: "北京 03-11 00:00:00.000" })
  ];
  const created = [
    "2026-03-09T23:59:59.999",
    "2026-03-10T00:00:00.000",
    "2026-03-10T23:59:59.999",
    "2026-03-11T00:00:00.000"
  ];
  orders.forEach((order, i) => {
    order.createdAt = bj(created[i]);
    order.updatedAt = order.createdAt;
  });
  seedOrders(orders);
  return orders;
}

test("list 的 from/to 按北京时间自然日筛选，含当天首尾毫秒", async () => {
  seedDatedOrders();

  const sameDay = await listResponse("?from=2026-03-10&to=2026-03-10");
  assert.equal(sameDay.status, 200);
  const sameDayBody = await sameDay.json();
  // 03-10 00:00:00.000 与 03-10 23:59:59.999 都在当天内，前后一天不命中
  assert.equal(sameDayBody.data.total, 2);
  assert.deepEqual(sameDayBody.data.orders.map(order => order.id), [1700000000003, 1700000000002]);

  const twoDays = await (await listResponse("?from=2026-03-09&to=2026-03-10")).json();
  assert.equal(twoDays.data.total, 3);
  assert.deepEqual(twoDays.data.orders.map(order => order.id), [1700000000003, 1700000000002, 1700000000001]);

  const allDays = await (await listResponse("?from=2026-03-01&to=2026-03-31")).json();
  assert.equal(allDays.data.total, 4);
  for (const order of allDays.data.orders) assert.equal("ipHash" in order, false);
});

test("list 的日期边界按北京时间换算，UTC 日期不在边界内一天时也按北京日期命中", async () => {
  // UTC 仍是 03-09，北京已是 03-10 04:00
  const utcPrevDay = makeOrder({
    id: 1700000000001,
    createdAt: "2026-03-09T20:00:00.000Z",
    updatedAt: "2026-03-09T20:00:00.000Z"
  });
  // UTC 是 03-10 中午，北京 03-10 20:00
  const utcSameDay = makeOrder({
    id: 1700000000002,
    createdAt: "2026-03-10T04:00:00.000Z",
    updatedAt: "2026-03-10T04:00:00.000Z"
  });
  // UTC 仍是 03-10 20:00，北京已是 03-11
  const utcNextDay = makeOrder({
    id: 1700000000003,
    createdAt: "2026-03-10T20:00:00.000Z",
    updatedAt: "2026-03-10T20:00:00.000Z"
  });
  seedOrders([utcNextDay, utcSameDay, utcPrevDay]);

  const body = await (await listResponse("?from=2026-03-10&to=2026-03-10")).json();
  assert.equal(body.data.total, 2);
  assert.deepEqual(body.data.orders.map(order => order.id), [1700000000002, 1700000000001]);
});

test("list 只传 from 或只传 to 时另一端不限", async () => {
  seedDatedOrders();

  const onlyFrom = await (await listResponse("?from=2026-03-10")).json();
  assert.equal(onlyFrom.data.total, 3);
  assert.deepEqual(onlyFrom.data.orders.map(order => order.id), [1700000000004, 1700000000003, 1700000000002]);

  const onlyTo = await (await listResponse("?to=2026-03-10")).json();
  assert.equal(onlyTo.data.total, 3);
  assert.deepEqual(onlyTo.data.orders.map(order => order.id), [1700000000003, 1700000000002, 1700000000001]);
});

test("list 的 from/to 为空串时视为不限", async () => {
  seedDatedOrders();
  const body = await (await listResponse("?from=&to=")).json();
  assert.equal(body.data.total, 4);
});

test("list 的 from/to 格式非法返回 400 日期格式不正确", async () => {
  seedDatedOrders();
  const invalid = [
    "2026-3-10",
    "2026/03/10",
    "20260310",
    "2026-13-01",
    "2026-02-30",
    "2026-00-10",
    "2026-03-10T00:00:00",
    "abc"
  ];
  for (const value of invalid) {
    for (const query of [`?from=${encodeURIComponent(value)}`, `?to=${encodeURIComponent(value)}`]) {
      const response = await listResponse(query);
      assert.equal(response.status, 400, `${query} 应返回 400`);
      assert.equal((await response.json()).msg, "日期格式不正确");
    }
  }
});

test("list 的 from 晚于 to 返回 400，相等可用", async () => {
  seedDatedOrders();

  const reversed = await listResponse("?from=2026-03-11&to=2026-03-10");
  assert.equal(reversed.status, 400);
  assert.equal((await reversed.json()).msg, "起始日期不能晚于结束日期");

  const equal = await listResponse("?from=2026-03-10&to=2026-03-10");
  assert.equal(equal.status, 200);
  assert.equal((await equal.json()).data.total, 2);
});

test("日期筛选与 status、keyword、limit、offset 组合，total 为过滤后总数", async () => {
  const base = [
    makeOrder({ id: 1700000000001, name: "张三", description: "屏幕闪烁", status: "pending" }),
    makeOrder({ id: 1700000000002, name: "李四", description: "屏幕碎裂", status: "done" }),
    makeOrder({ id: 1700000000003, name: "王五", description: "屏幕进灰", status: "done" }),
    makeOrder({ id: 1700000000004, name: "赵六", description: "键盘失灵", status: "done" })
  ];
  const times = [
    "2026-03-10T09:00:00.000",
    "2026-03-10T10:00:00.000",
    "2026-03-10T11:00:00.000",
    "2026-03-12T09:00:00.000"
  ];
  base.forEach((order, i) => {
    order.createdAt = bj(times[i]);
    order.updatedAt = order.createdAt;
  });
  seedOrders(base);

  const combined = await (await listResponse("?from=2026-03-10&to=2026-03-11&status=done&keyword=屏幕&limit=1&offset=1")).json();
  assert.equal(combined.data.total, 2);
  assert.equal(combined.data.limit, 1);
  assert.equal(combined.data.offset, 1);
  assert.deepEqual(combined.data.orders.map(order => order.id), [1700000000002]);

  const keywordOnly = await (await listResponse("?from=2026-03-10&to=2026-03-11&keyword=键盘")).json();
  assert.equal(keywordOnly.data.total, 0);
});

// ── 更新 ──

test("update 写 handledAt、回退清空、省略 staffNote 保留原值", async () => {
  seedOrders([makeOrder()]);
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

  const stored = readAllOrders();
  assert.equal(stored[0].staffNote, "已更换电源");
  assert.equal(stored[0].handledAt, null);
  assert.equal(stored[0].status, "processing");
});

test("update 的 id 不合法或不存在时返回 400/404", async () => {
  seedOrders([makeOrder()]);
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
  seedOrders([makeOrder(), makeOrder({ id: 1700000000001, studentNumber: "12345679" })]);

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
  assert.deepEqual(readIndexEntries().map(entry => entry.id), [1700000000001]);
  assert.equal(kv.data.has(orderKey(1700000000000)), false);
  assert.equal(kv.read(orderKey(1700000000001)).studentNumber, "12345679");
});

// ── 批量改状态 ──

function batchPost(payload, { auth = true, contentType = "application/json" } = {}) {
  const headers = {};
  if (contentType !== "") headers["Content-Type"] = contentType;
  if (auth) headers.Authorization = `Bearer ${MACHINE_TOKEN}`;
  return repairApi.onRequestPost(makeContext("/api/repair/batch", {
    method: "POST",
    headers,
    body: typeof payload === "string" ? payload : JSON.stringify(payload)
  }));
}

function batchDelete(query, { auth = true } = {}) {
  const headers = auth ? { Authorization: `Bearer ${MACHINE_TOKEN}` } : {};
  return repairApi.onRequestDelete(makeContext(`/api/repair/batch${query}`, {
    method: "DELETE",
    headers
  }));
}

test("batch 改状态更新存在的记录，返回 updated 与 missing", async () => {
  const first = makeOrder({ id: 1700000000001, studentNumber: "12345671", status: "pending" });
  const second = makeOrder({
    id: 1700000000002,
    studentNumber: "12345672",
    status: "processing",
    staffNote: "处理中"
  });
  seedOrders([second, first]);
  const beforeUpdatedAt = kv.read(orderKey(1700000000001)).updatedAt;

  const response = await batchPost({
    ids: [1700000000001, "1700000000002", 1799999999999, "1800000000000"],
    status: "done"
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json();
  assert.equal(body.ret, 0);
  assert.deepEqual(body.data, { updated: 2, missing: ["1799999999999", "1800000000000"] });
  assert.equal(JSON.stringify(body).includes("ipHash"), false);
  assert.equal(JSON.stringify(body).includes("a".repeat(32)), false);

  // 单条键按单条更新语义改写，未命中的 id 不建键
  const storedFirst = kv.read(orderKey(1700000000001));
  assert.equal(storedFirst.status, "done");
  assert.equal(typeof storedFirst.handledAt, "string");
  assert.equal(Number.isFinite(Date.parse(storedFirst.handledAt)), true);
  // 一次请求共用一个 updatedAt，且是本次写入的时间
  const storedSecond = kv.read(orderKey(1700000000002));
  assert.equal(storedSecond.updatedAt, storedFirst.updatedAt);
  assert.equal(Date.parse(storedFirst.updatedAt) >= Date.parse(beforeUpdatedAt), true);
  assert.equal(storedSecond.status, "done");
  assert.equal(storedSecond.staffNote, "处理中");
  assert.equal(storedSecond.handledAt, storedFirst.handledAt);
  assert.equal(kv.data.has(orderKey(1799999999999)), false);
  assert.equal(kv.data.has(orderKey("1800000000000")), false);

  // 索引条目同步更新，且仍只有列表元数据
  const entries = readIndexEntries();
  assert.deepEqual(entries.map(entry => entry.id), [1700000000002, 1700000000001]);
  for (const entry of entries) {
    assert.equal(entry.status, "done");
    assert.equal(entry.handledAt, storedFirst.handledAt);
    assert.deepEqual(Object.keys(entry).sort(), [
      "createdAt", "description", "handledAt", "id", "name",
      "status", "studentNumber", "updatedAt"
    ]);
  }
});

test("batch 改状态的 handledAt 与单条更新同语义：首次写入、重复不变、回退清空", async () => {
  seedOrders([makeOrder({ id: 1700000000001, status: "pending" })]);

  const done = await batchPost({ ids: [1700000000001], status: "done" });
  assert.deepEqual((await done.json()).data, { updated: 1, missing: [] });
  const handledAt = kv.read(orderKey(1700000000001)).handledAt;
  assert.equal(typeof handledAt, "string");
  assert.equal(readIndexEntries()[0].handledAt, handledAt);

  await new Promise(resolve => setTimeout(resolve, 5));
  await batchPost({ ids: ["1700000000001"], status: "done" });
  assert.equal(kv.read(orderKey(1700000000001)).handledAt, handledAt);

  const reverted = await batchPost({ ids: [1700000000001], status: "processing" });
  assert.equal((await reverted.json()).data.updated, 1);
  assert.equal(kv.read(orderKey(1700000000001)).handledAt, null);
  assert.equal(readIndexEntries()[0].handledAt, null);
  assert.equal(readIndexEntries()[0].status, "processing");
});

test("batch 改状态重复 id 只算一次，全部缺失时不写库", async () => {
  seedOrders([makeOrder({ id: 1700000000001 })]);

  const duplicated = await batchPost({ ids: [1700000000001, "1700000000001"], status: "done" });
  assert.deepEqual((await duplicated.json()).data, { updated: 1, missing: [] });

  kv.writes = [];
  const missing = await batchPost({ ids: [1799999999998, "1799999999999"], status: "done" });
  assert.deepEqual((await missing.json()).data, {
    updated: 0,
    missing: ["1799999999998", "1799999999999"]
  });
  assert.deepEqual(kv.writes, []);
});

test("batch 改状态先写单条键，再一次性写回索引", async () => {
  seedOrders([
    makeOrder({ id: 1700000000002, studentNumber: "12345672" }),
    makeOrder({ id: 1700000000001, studentNumber: "12345671" })
  ]);

  kv.writes = [];
  const response = await batchPost({ ids: [1700000000001, 1700000000002], status: "done" });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { updated: 2, missing: [] });
  assert.equal(kv.writes.includes(orderKey(1700000000001)), true);
  assert.equal(kv.writes.includes(orderKey(1700000000002)), true);
  assert.equal(kv.writes.filter(key => key === INDEX_KEY).length, 1);
  assert.equal(kv.writes[kv.writes.length - 1], INDEX_KEY);
});

test("batch 改状态时单条键缺失按索引兜底重建并告警", async () => {
  const orphan = makeOrder({ id: 1700000000001, name: "王五", description: "索引兜底" });
  kv.seed(INDEX_KEY, [toEntry(orphan)]);

  const captured = captureConsole();
  let response;
  try {
    response = await batchPost({ ids: [orphan.id], status: "done" });
  } finally {
    captured.restore();
  }

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { updated: 1, missing: [] });
  const rebuilt = kv.read(orderKey(orphan.id));
  assert.equal(rebuilt.name, "王五");
  assert.equal(rebuilt.description, "索引兜底");
  assert.equal(rebuilt.computer, "");
  assert.equal(rebuilt.mobilephone, "");
  assert.equal(rebuilt.status, "done");
  assert.equal(typeof rebuilt.handledAt, "string");
  assert.deepEqual(captured.logs.warn, ["[repair] 单条键缺失，按索引兜底重建"]);
});

test("batch 改状态未授权 401、非 JSON 415、非法 id 与 status 400、超 200 条 400", async () => {
  seedOrders([makeOrder({ id: 1700000000001 })]);

  const anonymous = await batchPost({ ids: [1700000000001], status: "done" }, { auth: false });
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).msg, "unauthorized");

  const wrongToken = await repairApi.onRequestPost(makeContext("/api/repair/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer not-a-token" },
    body: JSON.stringify({ ids: [1700000000001], status: "done" })
  }));
  assert.equal(wrongToken.status, 401);

  const plain = await batchPost({ ids: [1700000000001], status: "done" }, { contentType: "text/plain" });
  assert.equal(plain.status, 415);
  assert.equal((await plain.json()).msg, "请求格式错误");

  const form = await batchPost(
    { ids: [1700000000001], status: "done" },
    { contentType: "application/x-www-form-urlencoded" }
  );
  assert.equal(form.status, 415);

  for (const ids of [
    [1700000000001, "12abc"],
    [1700000000001, ""],
    [1700000000001, true],
    [1700000000001, -1],
    [1700000000001, 1.5],
    [1700000000001, null]
  ]) {
    const response = await batchPost({ ids, status: "done" });
    assert.equal(response.status, 400, `ids=${JSON.stringify(ids)} 应返回 400`);
    assert.equal((await response.json()).msg, "id 参数不合法");
  }

  for (const ids of ["1700000000001", [], undefined, {}, 1700000000001]) {
    const response = await batchPost({ ids, status: "done" });
    assert.equal(response.status, 400, `ids=${JSON.stringify(ids)} 应返回 400`);
    assert.equal((await response.json()).msg, "id 参数不合法");
  }

  const tooMany = Array.from({ length: 201 }, (_, i) => 1700000000000 + i);
  const overLimit = await batchPost({ ids: tooMany, status: "done" });
  assert.equal(overLimit.status, 400);
  assert.equal((await overLimit.json()).msg, "id 数量不能超过 200");

  for (const status of ["archived", "", null, 1]) {
    const response = await batchPost({ ids: [1700000000001], status });
    assert.equal(response.status, 400, `status=${JSON.stringify(status)} 应返回 400`);
    assert.equal((await response.json()).msg, "status 取值不合法");
  }

  // 校验失败不改动任何记录，也不产生写入
  assert.equal(kv.read(orderKey(1700000000001)).status, "pending");
  assert.equal(readIndexEntries()[0].status, "pending");
});

test("batch 改状态接受 200 条上限", async () => {
  const orders = Array.from({ length: 200 }, (_, i) => makeOrder({
    id: 1700000000000 + i,
    studentNumber: String(20000000 + i)
  }));
  seedOrders(orders);

  const ids = orders.map(order => order.id);
  const response = await batchPost({ ids, status: "processing" });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { updated: 200, missing: [] });
  assert.equal(readIndexEntries().every(entry => entry.status === "processing"), true);
});

// ── 批量删除 ──

test("batch 删除按索引移除条目并删除单条键，重复 id 取并集", async () => {
  const first = makeOrder({ id: 1700000000001, studentNumber: "12345671" });
  const second = makeOrder({ id: 1700000000002, studentNumber: "12345672" });
  const kept = makeOrder({ id: 1700000000003, studentNumber: "12345673" });
  seedOrders([kept, second, first]);
  const keptRaw = kv.data.get(orderKey(kept.id));

  const response = await batchDelete("?ids=1700000000001,1700000000001,1700000000002,1799999999999");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json();
  assert.equal(body.ret, 0);
  assert.deepEqual(body.data, { deleted: 2, missing: ["1799999999999"] });
  assert.equal(JSON.stringify(body).includes("ipHash"), false);

  assert.deepEqual(readIndexEntries().map(entry => entry.id), [kept.id]);
  assert.equal(kv.data.has(orderKey(1700000000001)), false);
  assert.equal(kv.data.has(orderKey(1700000000002)), false);
  // 未涉及的记录不受影响
  assert.equal(kv.data.get(orderKey(kept.id)), keptRaw);

  const list = await (await listResponse("")).json();
  assert.deepEqual(list.data.orders.map(order => order.id), [kept.id]);
});

test("batch 删除全部缺失时返回 0 且不写库", async () => {
  seedOrders([makeOrder({ id: 1700000000001 })]);
  kv.writes = [];

  const response = await batchDelete("?ids=1799999999998,1799999999999");
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {
    deleted: 0,
    missing: ["1799999999998", "1799999999999"]
  });
  assert.deepEqual(kv.writes, []);
  assert.deepEqual(readIndexEntries().map(entry => entry.id), [1700000000001]);
});

test("batch 删除时单条键删除失败只告警不阻断", async () => {
  seedOrders([makeOrder({ id: 1700000000001 }), makeOrder({ id: 1700000000002, studentNumber: "12345672" })]);
  const captured = captureConsole();
  let response;
  try {
    kv.failDelete = true;
    response = await batchDelete("?ids=1700000000001,1700000000002");
  } finally {
    kv.failDelete = false;
    captured.restore();
  }

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { deleted: 2, missing: [] });
  // 索引已经摘掉，单条键残留并留痕
  assert.deepEqual(readIndexEntries(), []);
  assert.equal(kv.data.has(orderKey(1700000000001)), true);
  assert.equal(captured.logs.warn.length, 2);
  for (const line of captured.logs.warn) {
    assert.match(line, /删除单条键失败/);
    assert.equal(line.includes("13800000000"), false);
  }
});

test("batch 删除未授权 401、缺参 400、非法 id 400、超 200 条 400", async () => {
  seedOrders([makeOrder({ id: 1700000000001 })]);

  const anonymous = await batchDelete("?ids=1700000000001", { auth: false });
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).msg, "unauthorized");
  assert.equal(kv.data.has(orderKey(1700000000001)), true);

  for (const query of ["", "?ids=", "?ids=%20", "?id=1"]) {
    const response = await batchDelete(query);
    assert.equal(response.status, 400, `${query} 应返回 400`);
    assert.equal((await response.json()).msg, "缺少 id 参数");
  }

  for (const query of ["?ids=undefined", "?ids=12abc", "?ids=1,,2", "?ids=1,1.5"]) {
    const response = await batchDelete(query);
    assert.equal(response.status, 400, `${query} 应返回 400`);
    assert.equal((await response.json()).msg, "id 参数不合法");
  }

  const tooMany = Array.from({ length: 201 }, (_, i) => 1700000000000 + i).join(",");
  const overLimit = await batchDelete(`?ids=${tooMany}`);
  assert.equal(overLimit.status, 400);
  assert.equal((await overLimit.json()).msg, "id 数量不能超过 200");

  // 校验失败不删除任何记录
  assert.deepEqual(readIndexEntries().map(entry => entry.id), [1700000000001]);
  assert.equal(kv.data.has(orderKey(1700000000001)), true);
});

test("批量接口不影响单条 new、update、detail、migrate 路由", async () => {
  seedOrders([makeOrder({ id: 1700000000001, studentNumber: "12345671" })]);

  const updated = await repairApi.onRequestPost(adminContext("/api/repair/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: 1700000000001, status: "done" })
  }));
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).data.status, "done");

  const deleted = await repairApi.onRequestDelete(
    adminContext("/api/repair/detail?id=1700000000001", { method: "DELETE" })
  );
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { ret: 0, msg: "deleted" });

  // 索引已被删空但旧键不存在：不算已迁移，返回 migrated 0
  const migrated = await repairApi.onRequestPost(adminContext("/api/repair/migrate", { method: "POST" }));
  assert.equal(migrated.status, 200);
  assert.deepEqual(await migrated.json(), { ret: 0, data: { migrated: 0 } });

  // 批量接口本身不接受单条形式的参数
  const batchUpdateMissingIds = await batchPost({ status: "done" });
  assert.equal(batchUpdateMissingIds.status, 400);
  assert.equal((await batchUpdateMissingIds.json()).msg, "id 参数不合法");
});

// ── KV 值损坏 ──

test("旧键 repair:orders 存在但不是数组时返回 500", async () => {
  const captured = captureConsole();
  try {
    kv.seed(LEGACY_KEY, { orders: [] });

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

test("repair:index 存在但不是数组时返回 500", async () => {
  const captured = captureConsole();
  try {
    kv.seed(INDEX_KEY, { orders: [] });

    const list = await repairApi.onRequestGet(adminContext("/api/repair/list"));
    assert.equal(list.status, 500);
    assert.deepEqual(await list.json(), { ret: 1, msg: "服务暂时不可用" });

    const created = await submitNew();
    assert.equal(created.status, 500);
    assert.equal((await created.json()).msg, "服务暂时不可用");
  } finally {
    captured.restore();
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
  assert.equal(kv.data.has(INDEX_KEY), false);
});

test("MAX_ORDERS 截断时告警丢弃条数且不带记录内容", async () => {
  const base = Date.parse("2026-12-01T00:00:00.000Z");
  const orders = Array.from({ length: 2000 }, (_, i) => makeOrder({
    id: 1700000000000 + i,
    studentNumber: `1234${String(i).padStart(4, "0")}`,
    createdAt: new Date(base + i).toISOString()
  }));
  seedOrders(orders);

  const captured = captureConsole();
  try {
    const response = await submitNew({ studentNumber: "12345678" });
    assert.equal(response.status, 200);
  } finally {
    captured.restore();
  }

  const stored = readAllOrders();
  assert.equal(stored.length, 2000);
  assert.equal(stored[0].studentNumber, "12345678");
  assert.equal(readIndexEntries().length, 2000);
  assert.equal("ipHash" in readIndexEntries()[0], false);
  // 被丢弃的最旧记录，其单条键同时删除
  assert.equal(kv.data.has(orderKey(1700000001999)), false);
  assert.equal(kv.data.has(orderKey(1700000000000)), true);
  assert.equal(captured.logs.warn.length, 1);
  assert.match(captured.logs.warn[0], /丢弃最旧 1 条/);
  assert.equal(captured.logs.warn[0].includes("李四"), false);
});

// ── 索引 + 单条键 ──

test("list 返回完整记录且不含 ipHash，单条键缺失时用索引兜底", async () => {
  const full = makeOrder({
    computer: "MacBook Pro",
    mobilephone: "13800000000",
    qqNumber: "123456",
    staffNote: "已联系用户"
  });
  const orphan = makeOrder({
    id: 1700000000001,
    name: "王五",
    studentNumber: "23456789",
    description: "索引兜底",
    createdAt: new Date(Date.parse(full.createdAt) + 60000).toISOString()
  });
  // 只写索引，orphan 没有单条键
  kv.seed(INDEX_KEY, [toEntry(orphan), toEntry(full)]);
  kv.seed(orderKey(full.id), full);

  const response = await repairApi.onRequestGet(adminContext("/api/repair/list"));
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.total, 2);
  for (const order of data.orders) assert.equal("ipHash" in order, false);

  const [newer, older] = data.orders;
  assert.equal(newer.id, 1700000000001);
  assert.equal(newer.name, "王五");
  assert.equal(newer.description, "索引兜底");
  assert.equal(newer.computer, "");
  assert.equal(newer.mobilephone, "");
  assert.equal(newer.qqNumber, "");
  assert.equal(newer.staffNote, "");
  assert.equal(newer.status, "pending");

  assert.equal(older.id, 1700000000000);
  assert.equal(older.computer, "MacBook Pro");
  assert.equal(older.mobilephone, "13800000000");
  assert.equal(older.qqNumber, "123456");
  assert.equal(older.staffNote, "已联系用户");
});

test("索引存在但单条键缺失时 update 不崩，用索引字段兜底并告警", async () => {
  const orphan = makeOrder();
  kv.seed(INDEX_KEY, [toEntry(orphan)]);

  const captured = captureConsole();
  let response;
  try {
    response = await repairApi.onRequestPost(adminContext("/api/repair/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: orphan.id, status: "done" })
    }));
  } finally {
    captured.restore();
  }

  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.name, "李四");
  assert.equal(data.description, "屏幕闪烁");
  assert.equal(data.computer, "");
  assert.equal(data.mobilephone, "");
  assert.equal(data.status, "done");
  assert.equal(kv.read(orderKey(orphan.id)).status, "done");
  assert.equal(readIndexEntries()[0].status, "done");
  // 兜底重建必须留痕，且日志不含 PII
  assert.deepEqual(captured.logs.warn, ["[repair] 单条键缺失，按索引兜底重建"]);
  assert.equal(captured.logs.warn[0].includes("李四"), false);
  assert.equal(captured.logs.warn[0].includes("13800000000"), false);
});

test("新增与更新只重写对应单条键，索引同步更新", async () => {
  const first = makeOrder({ computer: "旧电脑" });
  const second = makeOrder({ id: 1700000000001, studentNumber: "12345679", description: "二号单" });
  seedOrders([second, first]);
  const firstRaw = kv.data.get(orderKey(first.id));
  const secondRaw = kv.data.get(orderKey(second.id));

  const created = await submitNew({ studentNumber: "12345670" });
  assert.equal(created.status, 200);
  const createdId = (await created.json()).data.id;
  // 其它单条键内容未被动过
  assert.equal(kv.data.get(orderKey(first.id)), firstRaw);
  assert.equal(kv.data.get(orderKey(second.id)), secondRaw);
  assert.equal(kv.read(orderKey(createdId)).ipHash, expectedHash("10.0.0.1"));

  const entries = readIndexEntries();
  assert.equal(entries.length, 3);
  assert.equal(entries[0].id, createdId);
  assert.equal(entries[0].studentNumber, "12345670");
  for (const entry of entries) {
    assert.deepEqual(Object.keys(entry).sort(), [
      "createdAt", "description", "handledAt", "id", "name",
      "status", "studentNumber", "updatedAt"
    ]);
  }

  const updated = await repairApi.onRequestPost(adminContext("/api/repair/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: first.id, status: "done", staffNote: "已修好" })
  }));
  assert.equal(updated.status, 200);
  const updatedData = (await updated.json()).data;
  assert.equal(updatedData.computer, "旧电脑");
  assert.equal(updatedData.staffNote, "已修好");
  // 更新只影响目标记录的单条键与索引条目
  assert.equal(kv.data.get(orderKey(second.id)), secondRaw);
  const storedFirst = kv.read(orderKey(first.id));
  assert.equal(storedFirst.status, "done");
  assert.equal(storedFirst.staffNote, "已修好");
  const updatedEntry = readIndexEntries().find(entry => entry.id === first.id);
  assert.equal(updatedEntry.status, "done");
  assert.equal("staffNote" in updatedEntry, false);
  assert.equal("computer" in updatedEntry, false);
  assert.equal("ipHash" in updatedEntry, false);
});

// ── 迁移 ──

function postMigrate(context = adminContext("/api/repair/migrate", { method: "POST" })) {
  return repairApi.onRequestPost(context);
}

test("POST /api/repair/migrate 迁移旧键后删除旧键，且幂等", async () => {
  kv.seed(LEGACY_KEY, [makeOrder(), makeOrder({ id: 1700000000001, studentNumber: "12345679" })]);

  const anonymous = await postMigrate(makeContext("/api/repair/migrate", { method: "POST" }));
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).msg, "unauthorized");

  const first = await postMigrate();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await first.json(), { ret: 0, data: { migrated: 2 } });
  assert.equal(kv.data.has(LEGACY_KEY), false);

  const entries = readIndexEntries();
  assert.deepEqual(entries.map(entry => entry.id), [1700000000000, 1700000000001]);
  for (const entry of entries) assert.equal("ipHash" in entry, false);
  // 单条键保存完整记录
  const record = kv.read(orderKey(1700000000000));
  assert.equal(record.mobilephone, "13800000000");
  assert.equal(record.ipHash, "a".repeat(32));

  const second = await postMigrate();
  assert.deepEqual(await second.json(), { ret: 0, data: { migrated: 0, skipped: true } });
  assert.equal(kv.data.has(LEGACY_KEY), false);
});

test("索引已存在时 migrate 返回 skipped 并清理残留旧键", async () => {
  seedOrders([makeOrder({ id: 1700000000001, studentNumber: "12345679" })]);
  kv.seed(LEGACY_KEY, [makeOrder()]);

  const response = await postMigrate();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ret: 0, data: { migrated: 0, skipped: true } });
  assert.equal(kv.data.has(LEGACY_KEY), false);
  // 索引不被旧数据覆盖
  assert.deepEqual(readIndexEntries().map(entry => entry.id), [1700000000001]);
});

test("没有旧数据时 migrate 返回 migrated 0", async () => {
  const response = await postMigrate();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ret: 0, data: { migrated: 0 } });
  assert.deepEqual(readIndexEntries(), []);
});

test("只有旧键时 GET 列表只读返回，不触发迁移也不写库", async () => {
  kv.seed(LEGACY_KEY, [makeOrder({ computer: "旧电脑" })]);

  const response = await repairApi.onRequestGet(adminContext("/api/repair/list"));
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.total, 1);
  assert.equal(data.orders[0].computer, "旧电脑");
  assert.equal("ipHash" in data.orders[0], false);

  // 读路径不写任何键：旧键保留，索引仍不存在，迁移留给写入口
  assert.deepEqual(kv.writes, []);
  assert.equal(kv.data.has(LEGACY_KEY), true);
  assert.equal(kv.data.has(INDEX_KEY), false);
});

test("写入口也先惰性迁移，学工号冷却照旧生效", async () => {
  kv.seed(LEGACY_KEY, [makeOrder()]);

  const response = await submitNew();
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "captcha_required");
  assert.equal(kv.data.has(LEGACY_KEY), false);
  assert.equal(readIndexEntries().length, 1);
});

test("迁移进行中并发提交返回 503，租约释放后重试成功", async () => {
  kv.seed(LEGACY_KEY, [makeOrder()]);
  let release;
  const blocked = new Promise(resolve => {
    release = resolve;
  });
  // 卡住第一条旧记录的单条键写入，让迁移停在租约持有状态
  kv.putGate = { prefix: orderKey(1700000000000), promise: blocked };

  const first = submitNew({ studentNumber: "23456789" }, { ip: "202.120.96.5" });
  await waitFor(() => kv.writes.includes("repair:migrating"));

  const second = await submitNew({ studentNumber: "34567890" }, { ip: "202.120.96.5" });
  assert.equal(second.status, 503);
  assert.deepEqual(await second.json(), { ret: 1, msg: "数据正在迁移，请稍后再试" });
  assert.equal(kv.data.has(INDEX_KEY), false);

  release();
  const firstResponse = await first;
  assert.equal(firstResponse.status, 200);
  kv.putGate = null;
  assert.equal(kv.data.has("repair:migrating"), false);
  assert.equal(kv.data.has(LEGACY_KEY), false);
  // 迁移进来的旧记录 + 第一次提交
  assert.deepEqual(readIndexEntries().map(entry => entry.studentNumber).sort(), ["12345678", "23456789"]);

  const third = await submitNew({ studentNumber: "45678901" }, { ip: "202.120.96.5" });
  assert.equal(third.status, 200);
  assert.deepEqual(
    readIndexEntries().map(entry => entry.studentNumber).sort(),
    ["12345678", "23456789", "45678901"]
  );
});

test("迁移写失败时读请求只读返回，写请求 500 且 30 秒内其它写请求 503", async () => {
  kv.seed(LEGACY_KEY, [makeOrder({ computer: "旧电脑", staffNote: "旧备注" })]);
  // 只让单条键写入失败，租约本身可以正常获取与释放
  kv.failPut = true;
  kv.failPutPrefix = orderKey(1700000000000);
  const captured = captureConsole();
  try {
    const list = await repairApi.onRequestGet(adminContext("/api/repair/list"));
    assert.equal(list.status, 200);
    const data = (await list.json()).data;
    assert.equal(data.total, 1);
    assert.equal(data.orders[0].name, "李四");
    assert.equal(data.orders[0].computer, "旧电脑");
    assert.equal(data.orders[0].staffNote, "旧备注");
    assert.equal("ipHash" in data.orders[0], false);
    assert.deepEqual(kv.writes, []);

    const created = await submitNew();
    assert.equal(created.status, 500);
    assert.deepEqual(await created.json(), { ret: 1, msg: "服务暂时不可用" });

    // 失败窗口内其它写请求直接 503，不再撞 KV
    const blocked = await submitNew({ studentNumber: "23456789" });
    assert.equal(blocked.status, 503);
    assert.deepEqual(await blocked.json(), { ret: 1, msg: "数据正在迁移，请稍后再试" });
  } finally {
    kv.failPut = false;
    kv.failPutPrefix = "";
    captured.restore();
  }

  // 迁移失败既不写索引也不删旧键，租约已释放
  assert.equal(kv.data.has(LEGACY_KEY), true);
  assert.equal(kv.data.has(INDEX_KEY), false);
  assert.equal(kv.data.has("repair:migrating"), false);
  assert.equal(captured.logs.error.length, 1);
  assert.equal(captured.logs.warn.length, 1);
  assert.match(captured.logs.warn[0], /写请求暂时拒绝/);
  for (const line of [...captured.logs.error, ...captured.logs.warn]) {
    assert.equal(line.includes("李四"), false);
    assert.equal(line.includes("旧备注"), false);
    assert.equal(line.includes("13800000000"), false);
  }
});

test("空索引加旧键数据时 migrate 走迁移，不再静默删旧键", async () => {
  // 旧版本 migrate 在无旧数据时落下的空索引，随后旧键里出现数据
  kv.seed(INDEX_KEY, []);
  kv.seed(LEGACY_KEY, [makeOrder({ computer: "旧电脑", staffNote: "旧备注" })]);

  const first = await postMigrate();
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { ret: 0, data: { migrated: 1 } });
  assert.equal(kv.data.has(LEGACY_KEY), false);
  assert.deepEqual(readIndexEntries().map(entry => entry.id), [1700000000000]);
  assert.equal("ipHash" in readIndexEntries()[0], false);
  const record = kv.read(orderKey(1700000000000));
  assert.equal(record.computer, "旧电脑");
  assert.equal(record.staffNote, "旧备注");
  assert.equal(record.ipHash, "a".repeat(32));

  const second = await postMigrate();
  assert.equal(second.status, 200);
  assert.deepEqual(await second.json(), { ret: 0, data: { migrated: 0, skipped: true } });
  // 幂等：条目不重复
  assert.deepEqual(readIndexEntries().map(entry => entry.id), [1700000000000]);
});

test("空索引且没有旧数据时 migrate 返回 migrated 0 且不改写索引", async () => {
  kv.seed(INDEX_KEY, []);
  kv.writes = [];

  const response = await postMigrate();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ret: 0, data: { migrated: 0 } });
  assert.deepEqual(kv.writes, []);
  assert.deepEqual(readIndexEntries(), []);
});

test("空索引加旧键数据时列表与写入口都按未迁移处理", async () => {
  kv.seed(INDEX_KEY, []);
  kv.seed(LEGACY_KEY, [makeOrder({
    computer: "旧电脑",
    status: "done",
    handledAt: "2026-03-10T00:00:00.000Z"
  })]);

  // 读入口：内存旧数组直接返回，不写 KV
  kv.writes = [];
  const list = await (await listResponse("")).json();
  assert.equal(list.data.total, 1);
  assert.equal(list.data.orders[0].computer, "旧电脑");
  assert.equal(list.data.orders[0].status, "done");
  assert.equal("ipHash" in list.data.orders[0], false);
  assert.deepEqual(kv.writes, []);
  assert.equal(kv.data.has(LEGACY_KEY), true);
  assert.deepEqual(kv.read(INDEX_KEY), []);

  // 写入口：空索引视为未就绪，新单先触发迁移，旧单与新单都在索引里
  const created = await submitNew({ studentNumber: "23456789" }, { ip: "202.120.96.5" });
  assert.equal(created.status, 200);
  const newId = (await created.json()).data.id;
  assert.equal(kv.data.has(LEGACY_KEY), false);
  assert.equal(kv.data.has(LOCK_KEY), false);
  const entries = readIndexEntries();
  assert.deepEqual(entries.map(entry => entry.studentNumber), ["23456789", "12345678"]);
  assert.equal(entries[0].id, newId);
  assert.equal(entries[1].id, 1700000000000);
  assert.equal(entries[1].handledAt, "2026-03-10T00:00:00.000Z");
  assert.equal(kv.read(orderKey(1700000000000)).computer, "旧电脑");
  assert.equal(kv.read(orderKey(newId)).status, "pending");

  // 此后再 migrate 判定 skipped，且不改动任何数据
  const beforeMigrate = new Map(kv.data);
  const skipped = await postMigrate();
  assert.equal(skipped.status, 200);
  assert.deepEqual(await skipped.json(), { ret: 0, data: { migrated: 0, skipped: true } });
  assert.deepEqual([...kv.data.entries()], [...beforeMigrate.entries()]);
});

test("空索引且没有旧键时列表为空、正常写入且不触发迁移", async () => {
  kv.seed(INDEX_KEY, []);

  kv.writes = [];
  const list = await (await listResponse("")).json();
  assert.equal(list.data.total, 0);
  assert.deepEqual(list.data.orders, []);
  assert.deepEqual(kv.writes, []);

  const created = await submitNew({ studentNumber: "23456789" }, { ip: "202.120.96.5" });
  assert.equal(created.status, 200);
  const newId = (await created.json()).data.id;
  // 没有旧键可迁：不抢租约、不写冷却键、不碰旧键
  assert.deepEqual(
    kv.writes.filter(key => key === LOCK_KEY || key === FAILED_KEY || key === LEGACY_KEY),
    []
  );
  assert.equal(kv.data.has(LOCK_KEY), false);
  assert.equal(kv.data.has(FAILED_KEY), false);
  assert.equal(kv.data.has(LEGACY_KEY), false);
  assert.deepEqual(readIndexEntries().map(entry => entry.studentNumber), ["23456789"]);
  assert.equal(kv.read(orderKey(newId)).studentNumber, "23456789");
});

test("迁移租约用 token 区分同毫秒双抢，只有一个实例进入迁移", async () => {
  kv.seed(LEGACY_KEY, [makeOrder()]);
  // 桩控制：本实例写入的租约被"另一个实例"同毫秒后写覆盖
  kv.lockPutToken = "ffffffffffffffff";

  const lost = await submitNew({ studentNumber: "23456789" }, { ip: "202.120.96.5" });
  assert.equal(lost.status, 503);
  assert.deepEqual(await lost.json(), { ret: 1, msg: "数据正在迁移，请稍后再试" });
  // 没抢到租约：旧键、单条键、索引都不动
  assert.equal(kv.data.has(LEGACY_KEY), true);
  assert.equal(kv.data.has(INDEX_KEY), false);
  assert.equal(kv.data.has(orderKey(1700000000000)), false);
  const heldLock = kv.read(LOCK_KEY);
  assert.equal(heldLock.token, "ffffffffffffffff");

  // 对方持有租约期间本实例继续 503，不会重复迁移
  const blocked = await submitNew({ studentNumber: "34567890" }, { ip: "202.120.96.5" });
  assert.equal(blocked.status, 503);
  assert.equal(kv.data.has(INDEX_KEY), false);

  // 租约过期后可重试，迁移只发生一次
  kv.seed(LOCK_KEY, { ...heldLock, ts: Date.now() - 61 * 1000 });
  kv.lockPutToken = null;
  const retried = await submitNew({ studentNumber: "45678901" }, { ip: "202.120.96.5" });
  assert.equal(retried.status, 200);
  assert.deepEqual(
    readIndexEntries().map(entry => entry.studentNumber).sort(),
    ["12345678", "45678901"]
  );
  assert.equal(kv.data.has(LEGACY_KEY), false);
  assert.equal(kv.data.has(LOCK_KEY), false);
});

test("迁移失败写入冷却键，30 秒内写请求 503，过期后可重试且成功删除冷却键", async () => {
  kv.seed(LEGACY_KEY, [makeOrder({ computer: "旧电脑" })]);
  kv.failPut = true;
  kv.failPutPrefix = orderKey(1700000000000);

  const captured = captureConsole();
  let failed;
  try {
    failed = await submitNew({ studentNumber: "23456789" }, { ip: "202.120.96.5" });
  } finally {
    kv.failPut = false;
    kv.failPutPrefix = "";
    captured.restore();
  }

  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { ret: 1, msg: "服务暂时不可用" });
  // 失败冷却记到 KV，租约已释放，数据保持旧结构
  const failedAt = kv.read(FAILED_KEY).ts;
  assert.equal(Number.isFinite(failedAt), true);
  assert.equal(kv.data.has(LOCK_KEY), false);
  assert.equal(kv.data.has(INDEX_KEY), false);
  assert.equal(kv.data.has(LEGACY_KEY), true);
  assert.equal(kv.data.has(orderKey(1700000000000)), false);
  assert.equal(captured.logs.error.length, 1);

  // 冷却窗口内其它写请求直接 503
  const blocked = await submitNew({ studentNumber: "34567890" }, { ip: "202.120.96.5" });
  assert.equal(blocked.status, 503);
  assert.deepEqual(await blocked.json(), { ret: 1, msg: "数据正在迁移，请稍后再试" });

  // 冷却过期后可以重试，成功后冷却键被删除
  kv.seed(FAILED_KEY, { ts: Date.now() - 31 * 1000 });
  const retried = await submitNew({ studentNumber: "45678901" }, { ip: "202.120.96.5" });
  assert.equal(retried.status, 200);
  assert.equal(kv.data.has(FAILED_KEY), false);
  assert.equal(kv.data.has(LOCK_KEY), false);
  assert.equal(kv.data.has(LEGACY_KEY), false);
  assert.deepEqual(
    readIndexEntries().map(entry => entry.studentNumber).sort(),
    ["12345678", "45678901"]
  );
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

  seedOrders([makeOrder({ studentNumber: "12345678" })]);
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
