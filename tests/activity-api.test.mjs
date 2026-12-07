import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import * as activityApi from "../edge-functions/api/activity/[action].js";

const SITE_URL = "https://www.ecustcic.com";
const MACHINE_TOKEN = "machine-token-for-tests";
const SECRET = "oauth-state-secret-for-tests";
// 图片接口：正文里的图片 URL 形如 <IMAGE_QUERY>covers%2Fx.jpg
const IMAGE_BASE = "/" + "api/activity-image";
const IMAGE_QUERY = IMAGE_BASE + "?key=";

// activities_kv 内存桩：键不存在返回 null，get(key, 'json') 解析已存内容。
// seed() 注入旧键/损坏值；failPut/failDelete 按 key 注入失败；hold 用闸门卡住指定 put，
// 用来模拟迁移进行中的并发请求。无网络、无外部依赖。
const kv = {
  data: new Map(),
  puts: [],
  failPut: null,
  failDelete: null,
  hold: null,
  async get(key, type) {
    if (!this.data.has(key)) return null;
    const raw = this.data.get(key);
    return type === "json" ? JSON.parse(raw) : raw;
  },
  async put(key, value) {
    if (this.failPut && this.failPut(key)) throw new Error("kv put failed");
    if (this.hold && this.hold.match(key)) await this.hold.promise;
    this.puts.push(key);
    this.data.set(key, typeof value === "string" ? value : String(value));
  },
  async delete(key) {
    if (this.failDelete && this.failDelete(key)) throw new Error("kv delete failed");
    this.data.delete(key);
  },
  has(key) {
    return this.data.has(key);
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
  kv.puts = [];
  kv.failPut = null;
  kv.failDelete = null;
  kv.hold = null;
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

function createPayload(overrides = {}) {
  return {
    title: "活动标题",
    date: "2026-05-01",
    author: "CIC",
    content: "# 正文",
    ...overrides
  };
}

function postRequest(path, payload, { token = MACHINE_TOKEN, contentType = "application/json" } = {}) {
  const headers = { "Content-Type": contentType };
  if (token) headers.Authorization = `Bearer ${token}`;
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  return activityApi.onRequestPost(makeContext(path, { method: "POST", headers, body }));
}

async function postRecord(overrides = {}) {
  const response = await postRequest("/api/activity/all", createPayload(overrides));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ret, 0);
  return body.data;
}

function migrateRequest({ token = MACHINE_TOKEN } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  return activityApi.onRequestPost(makeContext("/api/activity/migrate", { method: "POST", headers }));
}

function deleteRequest(id, { token = MACHINE_TOKEN } = {}) {
  const context = token
    ? adminContext(`/api/activity/detail?id=${id}`, { method: "DELETE" })
    : makeContext(`/api/activity/detail?id=${id}`, { method: "DELETE" });
  return activityApi.onRequestDelete(context);
}

async function readResponse(promise) {
  const response = await promise;
  return { status: response.status, headers: response.headers, body: await response.json() };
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

async function waitFor(predicate, timeout = 1000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error("等待迁移状态超时");
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

function decodeKey(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// URL 里的 key 参数以 & 或 # 结束，取前缀再解码
function paramKey(raw) {
  return decodeKey(raw.split("&")[0].split("#")[0]);
}

function unique(list) {
  return list.filter((item, index) => list.indexOf(item) === index);
}

// ── 列表 / 详情 ──

test("列表只返回索引元数据，不含 content", async () => {
  const withContent = await postRecord({ title: "有正文", date: "2026-05-01", content: "# 标题\n\n正文内容" });
  const withoutContent = await postRecord({ title: "无正文", date: "2026-05-02", content: "   " });

  const { status, body } = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(status, 200);
  assert.equal(body.ret, 0);
  assert.equal(body.data.total, 2);
  assert.equal(body.data.hiddenIncluded, false);
  // 按日期倒序
  assert.deepEqual(body.data.activities.map(item => item.title), ["无正文", "有正文"]);

  for (const item of body.data.activities) {
    assert.equal("content" in item, false);
    assert.equal(typeof item.hasContent, "boolean");
    assert.equal(typeof item.excerpt, "string");
    assert.ok(Array.isArray(item.imageKeys));
    for (const field of ["id", "kind", "title", "date", "author", "cover", "summary", "link", "hidden", "createdAt", "updatedAt"]) {
      assert.ok(field in item, `索引条目缺少 ${field}`);
    }
  }

  const full = body.data.activities.find(item => item.id === withContent.id);
  assert.equal(full.hasContent, true);
  assert.equal(full.excerpt, "标题 正文内容");

  const empty = body.data.activities.find(item => item.id === withoutContent.id);
  assert.equal(empty.hasContent, false);
  assert.equal(empty.excerpt, "");

  // 索引落盘同样不带正文
  const index = kv.read("activities:index");
  assert.equal(index.length, 2);
  for (const entry of index) assert.equal("content" in entry, false);
  assert.equal(kv.read(`activity:${withContent.id}`).content, "# 标题\n\n正文内容");
});

test("excerpt 截断到 120 字符，索引脏字段不会带出正文", async () => {
  await postRecord({ title: "长正文", content: "字".repeat(300) });
  const { body } = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(body.data.activities[0].excerpt.length, 120);

  kv.seed("activities:index", [
    { id: 1, title: "旧索引", date: "2026-01-01", content: "不该出现的正文", hasContent: true }
  ]);
  const second = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(second.body.data.activities.length, 1);
  assert.equal("content" in second.body.data.activities[0], false);
});

test("detail 返回单条键里的完整正文", async () => {
  const created = await postRecord({ title: "详情", content: "正文 **加粗**" });
  assert.equal(kv.has(`activity:${created.id}`), true);

  const { status, body } = await readResponse(
    activityApi.onRequestGet(makeContext(`/api/activity/detail?id=${created.id}`))
  );
  assert.equal(status, 200);
  assert.equal(body.ret, 0);
  assert.equal(body.data.content, "正文 **加粗**");
  assert.equal(body.data.title, "详情");
});

test("单条键缺失时 detail 返回 404，不用索引凑", async () => {
  kv.seed("activities:index", [
    { id: 9, title: "只剩索引", date: "2026-01-01", hasContent: true, excerpt: "摘要" }
  ]);
  const { status, body } = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/detail?id=9")));
  assert.equal(status, 404);
  assert.equal(body.msg, "内容不存在");
});

test("隐藏条目在列表和详情里都需要管理员令牌", async () => {
  const created = await postRecord({ title: "草稿", hidden: true });

  const publicList = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(publicList.body.data.activities.length, 0);

  const unauthHidden = await readResponse(
    activityApi.onRequestGet(makeContext("/api/activity/all?includeHidden=1"))
  );
  assert.equal(unauthHidden.status, 401);

  const adminList = await readResponse(
    activityApi.onRequestGet(adminContext("/api/activity/all?includeHidden=1"))
  );
  assert.equal(adminList.body.data.activities.length, 1);
  assert.equal(adminList.body.data.hiddenIncluded, true);

  const publicDetail = await readResponse(
    activityApi.onRequestGet(makeContext(`/api/activity/detail?id=${created.id}`))
  );
  assert.equal(publicDetail.status, 404);

  const adminDetail = await readResponse(
    activityApi.onRequestGet(adminContext(`/api/activity/detail?id=${created.id}&includeHidden=1`))
  );
  assert.equal(adminDetail.status, 200);
  assert.equal(adminDetail.body.data.title, "草稿");
});

test("kind 过滤、limit 与同日期按 updatedAt 倒序", async () => {
  kv.seed("activities:index", [
    { id: 1, kind: "activity", title: "活动旧", date: "2026-05-01", updatedAt: "2026-05-01T00:00:00.000Z" },
    { id: 2, kind: "activity", title: "活动新", date: "2026-05-01", updatedAt: "2026-05-02T00:00:00.000Z" },
    { id: 3, kind: "news", title: "快讯", date: "2026-04-01", updatedAt: "2026-04-01T00:00:00.000Z" }
  ]);

  const all = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.deepEqual(all.body.data.activities.map(item => item.title), ["活动新", "活动旧", "快讯"]);

  const names = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all?kind=news")));
  assert.deepEqual(names.body.data.activities.map(item => item.title), ["快讯"]);
  assert.equal(names.body.data.total, 1);

  const limited = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all?limit=1")));
  assert.deepEqual(limited.body.data.activities.map(item => item.title), ["活动新"]);
  assert.equal(limited.body.data.total, 3);
});

// ── 写入 / 删除 ──

test("新增只写单条键与索引，更新不重写其它条目", async () => {
  const first = await postRecord({ title: "旧标题", content: "v1" });
  assert.deepEqual(kv.puts, [`activity:${first.id}`, "activities:index"]);

  const second = await postRecord({ title: "另一条", date: "2026-05-02" });
  kv.puts = [];

  const updated = await postRecord({ id: first.id, title: "新标题", content: "v2", date: "2026-05-03" });
  assert.equal(updated.id, first.id);
  assert.deepEqual(kv.puts, [`activity:${first.id}`, "activities:index"]);
  assert.equal(kv.read(`activity:${second.id}`).title, "另一条");

  const index = kv.read("activities:index");
  assert.equal(index.length, 2);
  const entry = index.find(item => item.id === first.id);
  assert.equal(entry.title, "新标题");
  assert.equal(entry.date, "2026-05-03");
  assert.equal("content" in entry, false);
  assert.equal(kv.read(`activity:${first.id}`).content, "v2");
  assert.equal(updated.content, "v2");
});

test("新增沿用时间戳 id，同毫秒已占用时递增避让", async () => {
  const fixed = 1700000000000;
  const originNow = Date.now;
  try {
    Date.now = () => fixed;
    kv.seed("activities:index", [
      { id: fixed, title: "已占用零" },
      { id: fixed + 1, title: "已占用一" }
    ]);
    const created = await postRecord({ title: "时间戳" });
    assert.equal(created.id, fixed + 2);
    assert.equal(kv.has(`activity:${fixed + 2}`), true);
  } finally {
    Date.now = originNow;
  }
});

test("删除同时清索引与单条键，删除失败只记日志", async () => {
  const keep = await postRecord({ title: "保留", date: "2026-05-01" });
  const drop = await postRecord({ title: "删除", date: "2026-05-02" });

  const { status, body } = await readResponse(deleteRequest(drop.id));
  assert.equal(status, 200);
  assert.equal(body.msg, "deleted");
  assert.equal(kv.has(`activity:${drop.id}`), false);
  assert.deepEqual(kv.read("activities:index").map(item => item.id), [keep.id]);

  const missing = await readResponse(deleteRequest(123456));
  assert.equal(missing.status, 404);
  assert.equal(missing.body.msg, "未找到该内容");

  // 单条键删除失败不影响响应，索引已经先更新
  const kept = await postRecord({ title: "再删", date: "2026-05-03" });
  kv.failDelete = key => key.startsWith("activity:");
  const logs = captureConsole();
  try {
    const orphan = await readResponse(deleteRequest(kept.id));
    assert.equal(orphan.status, 200);
    assert.equal(kv.has(`activity:${kept.id}`), true);
    assert.equal(kv.read("activities:index").some(item => item.id === kept.id), false);
    assert.ok(logs.logs.warn.some(text => text.includes("删除")));
  } finally {
    logs.restore();
    kv.failDelete = null;
  }
});

// ── 迁移 ──

const LEGACY = [
  { id: 1001, kind: "activity", title: "旧活动一", date: "2026-01-02", content: "# 旧正文一", cover: "" },
  { id: 1002, kind: "news", title: "旧快讯二", date: "2026-01-01", content: "", link: "https://example.com/a" }
];

test("读列表与详情不触发迁移，不写任何 KV", async () => {
  kv.seed("activities:list", LEGACY);

  const list = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(list.status, 200);
  assert.equal(list.body.data.total, 2);
  assert.deepEqual(list.body.data.activities.map(item => item.title), ["旧活动一", "旧快讯二"]);
  for (const item of list.body.data.activities) assert.equal("content" in item, false);
  assert.equal(list.body.data.activities[0].hasContent, true);
  assert.equal(list.body.data.activities[0].excerpt, "旧正文一");

  const detail = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/detail?id=1001")));
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.content, "# 旧正文一");
  assert.equal(detail.body.data.kind, "activity");

  // 读路径绝不写 KV：没有 put，旧键仍在，索引仍未生成
  assert.deepEqual(kv.puts, []);
  assert.equal(kv.has("activities:list"), true);
  assert.equal(kv.has("activities:index"), false);
  assert.equal(kv.has("activity:1001"), false);
  assert.equal(kv.has("activities:migrating"), false);
});

test("写入口在索引缺失时完成迁移并保留新写入", async () => {
  kv.seed("activities:list", LEGACY);

  const created = await postRecord({ title: "新条目", date: "2026-03-01" });
  assert.equal(typeof created.id, "number");
  assert.equal(kv.has("activities:list"), false);
  assert.equal(kv.has("activities:migrating"), false);
  assert.equal(kv.read("activity:1001").content, "# 旧正文一");

  const index = kv.read("activities:index");
  assert.equal(index.length, 3);
  assert.deepEqual(index.map(item => item.id), [created.id, 1001, 1002]);
  for (const entry of index) assert.equal("content" in entry, false);

  const list = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(list.body.data.total, 3);
});

test("POST /migrate 迁移旧键并在重复调用时跳过", async () => {
  kv.seed("activities:list", LEGACY);

  const first = await readResponse(migrateRequest());
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.data, { migrated: 2 });
  assert.equal(kv.has("activities:list"), false);
  assert.equal(kv.has("activities:migrating"), false);
  assert.equal(kv.read("activity:1001").content, "# 旧正文一");
  assert.equal(kv.read("activity:1002").link, "https://example.com/a");
  const index = kv.read("activities:index");
  assert.deepEqual(index.map(item => item.id), [1001, 1002]);
  for (const entry of index) assert.equal("content" in entry, false);
  assert.equal(index[0].hasContent, true);
  assert.equal(index[1].hasContent, false);

  const second = await readResponse(migrateRequest());
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.data, { migrated: 0, skipped: true });

  // 索引已就绪但旧键残留时，再次迁移应跳过并清掉旧键
  kv.seed("activities:list", LEGACY);
  const third = await readResponse(migrateRequest());
  assert.deepEqual(third.body.data, { migrated: 0, skipped: true });
  assert.equal(kv.has("activities:list"), false);

  const unauthorized = await readResponse(migrateRequest({ token: "" }));
  assert.equal(unauthorized.status, 401);
});

test("没有旧数据时 migrate 返回 migrated:0 并落下空索引", async () => {
  const { status, body } = await readResponse(migrateRequest());
  assert.equal(status, 200);
  assert.deepEqual(body.data, { migrated: 0 });
  assert.deepEqual(kv.read("activities:index"), []);
});

test("索引为空数组但旧键仍有数据时不会当成已迁移", async () => {
  kv.seed("activities:index", []);
  kv.seed("activities:list", [LEGACY[0]]);

  const list = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(list.status, 200);
  assert.equal(list.body.data.total, 1);
  assert.equal(list.body.data.activities[0].title, "旧活动一");
  assert.deepEqual(kv.puts, []);
  assert.deepEqual(kv.read("activities:index"), []);

  // 保存时按迁移流程处理：旧条目与新条目都进索引，旧键删除
  const created = await postRecord({ title: "新增", date: "2026-03-01" });
  assert.equal(kv.has("activities:list"), false);
  assert.equal(kv.has("activities:migrating"), false);
  const index = kv.read("activities:index");
  assert.deepEqual(index.map(item => item.id), [created.id, 1001]);
  assert.equal(kv.read("activity:1001").content, "# 旧正文一");
  for (const entry of index) assert.equal("content" in entry, false);

  // 索引非空后 migrate 只跳过，不再改动任何数据
  const snapshot = JSON.stringify(index);
  const skipped = await readResponse(migrateRequest());
  assert.equal(skipped.status, 200);
  assert.deepEqual(skipped.body.data, { migrated: 0, skipped: true });
  assert.equal(JSON.stringify(kv.read("activities:index")), snapshot);
  assert.equal(kv.has("activities:list"), false);
});

test("索引为空数组且无旧键时按空列表处理", async () => {
  kv.seed("activities:index", []);

  const list = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  assert.equal(list.status, 200);
  assert.equal(list.body.data.total, 0);
  assert.deepEqual(kv.puts, []);

  const created = await postRecord({ title: "第一条" });
  const index = kv.read("activities:index");
  assert.equal(index.length, 1);
  assert.equal(index[0].id, created.id);
  assert.equal(kv.has("activities:migrating"), false);
  assert.equal(kv.has("activities:list"), false);
});

test("迁移进行中写请求返回 503，释放租约后重试成功", async () => {
  kv.seed("activities:list", LEGACY);
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  kv.hold = { match: key => key.startsWith("activity:"), promise: gate };

  const migrating = migrateRequest();
  try {
    await waitFor(() => kv.has("activities:migrating"));

    const busy = await readResponse(postRequest("/api/activity/all", createPayload({ title: "并发写入" })));
    assert.equal(busy.status, 503);
    assert.equal(busy.body.msg, "数据正在迁移，请稍后再试");
    assert.equal(kv.has("activities:list"), true);
  } finally {
    release();
    kv.hold = null;
  }

  const done = await readResponse(migrating);
  assert.equal(done.status, 200);
  assert.deepEqual(done.body.data, { migrated: 2 });
  assert.equal(kv.has("activities:migrating"), false);

  // 租约释放、索引就绪后，写请求正常完成
  const created = await postRecord({ title: "并发写入" });
  assert.equal(kv.read("activities:index").length, 3);
  assert.equal(kv.has(`activity:${created.id}`), true);
});

test("迁移失败时读请求仍可用，写请求 500 并在冷却窗口内 503", async () => {
  kv.seed("activities:list", LEGACY);
  kv.failPut = key => key.startsWith("activity:");
  const logs = captureConsole();

  try {
    const list = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
    assert.equal(list.status, 200);
    assert.equal(list.body.data.total, 2);
    assert.equal("content" in list.body.data.activities[0], false);
    assert.deepEqual(kv.puts, []);

    const detail = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/detail?id=1001")));
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.content, "# 旧正文一");

    const write = await readResponse(postRequest("/api/activity/all", createPayload({ title: "新内容" })));
    assert.equal(write.status, 500);
    assert.equal(write.body.msg, "服务暂时不可用");

    // 租约已释放，失败时间戳已记录；冷却窗口内的写请求直接 503，不重复迁移
    assert.equal(kv.has("activities:migrating"), false);
    assert.ok(kv.has("activities:migrateFailed"));
    const remove = await readResponse(deleteRequest(1001));
    assert.equal(remove.status, 503);
    assert.equal(remove.body.msg, "数据正在迁移，请稍后再试");

    const retry = await readResponse(postRequest("/api/activity/all", createPayload({ title: "冷却中" })));
    assert.equal(retry.status, 503);
    assert.equal(retry.body.msg, "数据正在迁移，请稍后再试");

    for (const text of logs.logs.warn) {
      assert.equal(text.includes("旧正文一"), false);
    }
  } finally {
    logs.restore();
  }

  // 冷却窗口过后重试成功，旧键被删除
  kv.seed("activities:migrateFailed", { ts: Date.now() - 31000 });
  kv.failPut = null;
  const ok = await readResponse(postRequest("/api/activity/all", createPayload({ title: "恢复后" })));
  assert.equal(ok.status, 200);
  assert.equal(kv.has("activities:list"), false);
  assert.equal(kv.read("activities:index").length, 3);
});

test("旧数据缺 id 的条目迁移时跳过并只记录条数", async () => {
  kv.seed("activities:list", [{ title: "没有 id" }, ...LEGACY]);
  const logs = captureConsole();
  try {
    const migrated = await readResponse(migrateRequest());
    assert.equal(migrated.status, 200);
    assert.deepEqual(migrated.body.data, { migrated: 2 });
    assert.ok(logs.logs.warn.some(text => text.includes("缺少 id")));
    for (const text of logs.logs.warn) assert.equal(text.includes("没有 id"), false);
    assert.equal(kv.read("activities:index").length, 2);
  } finally {
    logs.restore();
  }
});

// ── imageKeys ──

test("imageKeys 提取正文图片 key：Markdown、HTML、&key=、#fragment、%2F、去重", async () => {
  const fragmentKey = "covers%2Fc.jpg#frag";
  const plainKey = "covers%2Fc.jpg&cb=1";
  const created = await postRecord({
    cover: IMAGE_QUERY + encodeURIComponent("covers/cover.jpg"),
    content: [
      "![普通](" + IMAGE_QUERY + "covers%2Fa.jpg)",
      '<img src="' + IMAGE_QUERY + 'covers%2Fb.png&cb=1" />',
      "![前置参数](" + IMAGE_BASE + "?foo=1&key=covers%2Fc.jpg)",
      "![片段](" + IMAGE_QUERY + "covers%2Fd.jpg#frag)",
      "![追加参数](" + IMAGE_QUERY + "covers%2Fe.jpg&cb=1)",
      "![片段二](" + IMAGE_BASE + "?key=" + fragmentKey + ")",
      "![扩展二](" + IMAGE_BASE + "?key=" + plainKey + ")",
      "![重复](" + IMAGE_QUERY + "covers%2Fa.jpg)",
      "[外链](https://example.com/x)"
    ].join("\n\n")
  });

  const expected = unique([
    "covers/a.jpg",
    "covers/b.png",
    "covers/c.jpg",
    "covers/d.jpg",
    "covers/e.jpg",
    paramKey(fragmentKey),
    paramKey(plainKey)
  ]);
  const index = kv.read("activities:index");
  assert.deepEqual(index[0].imageKeys, expected);
  assert.ok(index[0].imageKeys.every(key => key.includes("#") === false && key.includes("&") === false));

  const detail = await readResponse(activityApi.onRequestGet(makeContext(`/api/activity/detail?id=${created.id}`)));
  assert.equal(detail.body.data.cover, IMAGE_QUERY + encodeURIComponent("covers/cover.jpg"));

  const list = await readResponse(activityApi.onRequestGet(makeContext("/api/activity/all")));
  // 封面不进 imageKeys
  assert.deepEqual(list.body.data.activities[0].imageKeys, expected);
});

// ── 既有校验 ──

test("既有鉴权与字段校验不被破坏", async () => {
  const unauthorized = await postRequest("/api/activity/all", createPayload(), { token: "" });
  assert.equal(unauthorized.status, 401);

  const badJson = await postRequest("/api/activity/all", "{不是 json", { contentType: "text/plain" });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).msg, "invalid json");

  const arrayBody = await postRequest("/api/activity/all", [1, 2]);
  assert.equal(arrayBody.status, 400);
  assert.equal((await arrayBody.json()).msg, "invalid body");

  const missingFields = await postRequest("/api/activity/all", { title: "", date: "" });
  assert.equal(missingFields.status, 400);
  assert.equal((await missingFields.json()).msg, "title 和 date 必填");

  const longTitle = await postRequest("/api/activity/all", createPayload({ title: "标".repeat(201) }));
  assert.equal(longTitle.status, 400);
  assert.equal((await longTitle.json()).msg, "标题或摘要过长");

  const longSummary = await postRequest("/api/activity/all", createPayload({ summary: "摘".repeat(2001) }));
  assert.equal(longSummary.status, 400);

  const longContent = await postRequest("/api/activity/all", createPayload({ content: "字".repeat(200001) }));
  assert.equal(longContent.status, 400);
  assert.equal((await longContent.json()).msg, "正文过长");

  const badLink = await postRequest("/api/activity/all", createPayload({ link: "javascript:alert(1)" }));
  assert.equal(badLink.status, 400);
  assert.equal((await badLink.json()).msg, "link 只支持 http(s) 地址或站内路径");

  const badCover = await postRequest("/api/activity/all", createPayload({ cover: "data:image/png;base64,AAAA" }));
  assert.equal(badCover.status, 400);
  assert.equal((await badCover.json()).msg, "cover 只支持 http(s) 地址或站内路径");

  const relativeLink = await postRequest("/api/activity/all", createPayload({ link: "/news?id=1" }));
  assert.equal(relativeLink.status, 200);
  const saved = await relativeLink.json();
  assert.equal(saved.data.link, "/news?id=1");
  assert.equal(saved.data.author, "CIC");
  assert.equal(saved.data.hidden, false);
});

test("写入失败返回 500 且不留下索引进度", async () => {
  const logs = captureConsole();
  try {
    kv.failPut = () => true;
    const created = await readResponse(postRequest("/api/activity/all", createPayload({ title: "写不进去" })));
    assert.equal(created.status, 500);
    assert.equal(created.body.msg, "服务暂时不可用");
    assert.equal(kv.has("activities:index"), false);
    assert.ok(logs.logs.warn.some(text => text.includes("保存内容失败")));
  } finally {
    logs.restore();
    kv.failPut = null;
  }
});

test("OPTIONS 预检返回 204 与 CORS 头", async () => {
  const response = activityApi.onRequestOptions(
    makeContext("/api/activity/all", { headers: { Origin: SITE_URL } })
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE_URL);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "GET, POST, DELETE, OPTIONS");
});
