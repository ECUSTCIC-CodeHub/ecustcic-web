import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";
import config from "../../vite.config.mjs";

let server;
let browser;
let origin;

const PAGE_SIZE = 50;
const TOTAL_ORDERS = 120;
const STATUSES = ["pending", "processing", "done"];
const BASE_TIME = Date.parse("2026-01-01T00:00:00Z");

const AVATAR = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const ADMIN = {
  uid: 1001,
  nickname: "管理员",
  email: "admin@ecustvr.top",
  avatar: AVATAR,
  isAdmin: true
};

before(async () => {
  server = await createServer({
    ...config,
    configFile: false,
    envFile: false,
    logLevel: "silent",
    server: { ...config.server, host: "127.0.0.1", port: 0, proxy: {}, hmr: false }
  });
  await server.listen();
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
  });
});

after(async () => {
  await browser?.close();
  await server?.close();
});

// 单号越大提交越晚：倒序后首页第一条是 120，第 51 条是 70
function makeOrders() {
  return Array.from({ length: TOTAL_ORDERS }, (_, index) => {
    const id = index + 1;
    const createdAt = new Date(BASE_TIME + id * 60000).toISOString();
    return {
      id,
      name: `学生${id}`,
      studentNumber: `S${String(id).padStart(4, "0")}`,
      computer: `Model-${id}`,
      description: `故障描述 ${id}`,
      mobilephone: `1380000${String(id).padStart(4, "0")}`,
      qqNumber: "",
      status: STATUSES[index % STATUSES.length],
      staffNote: "",
      createdAt,
      updatedAt: createdAt,
      handledAt: null
    };
  });
}

function createBackend() {
  const orders = makeOrders();
  const listRequests = [];
  const deleted = [];
  const updates = [];

  function sorted(list) {
    return list.slice().sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (diff !== 0) return diff;
      return b.id - a.id;
    });
  }

  function list(url) {
    const status = url.searchParams.get("status") || "all";
    const keyword = (url.searchParams.get("keyword") || "").trim().toLowerCase();
    const limitParam = Number(url.searchParams.get("limit"));
    const offsetParam = Number(url.searchParams.get("offset"));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : PAGE_SIZE;
    const offset = Number.isFinite(offsetParam) && offsetParam > 0 ? offsetParam : 0;
    listRequests.push({ status, keyword, limit, offset });

    const matched = sorted(orders)
      .filter(order => status === "all" || order.status === status)
      .filter(order => !keyword || [order.name, order.studentNumber, order.description]
        .some(value => String(value).toLowerCase().includes(keyword)));

    return {
      orders: matched.slice(offset, offset + limit),
      total: matched.length,
      limit,
      offset
    };
  }

  function update(body) {
    updates.push(body);
    const index = orders.findIndex(order => Number(order.id) === Number(body.id));
    if (index < 0) return null;
    const next = {
      ...orders[index],
      status: body.status || orders[index].status,
      staffNote: body.staffNote === undefined ? orders[index].staffNote : body.staffNote,
      updatedAt: new Date(BASE_TIME + Number(body.id) * 60000).toISOString(),
      handledAt: (body.status || orders[index].status) === "done"
        ? orders[index].handledAt || "2026-01-01T00:00:00.000Z"
        : null
    };
    orders[index] = next;
    return next;
  }

  function remove(url) {
    const id = Number(url.searchParams.get("id"));
    const index = orders.findIndex(order => Number(order.id) === id);
    if (index < 0) return false;
    orders.splice(index, 1);
    deleted.push(id);
    return true;
  }

  return { orders, listRequests, deleted, updates, list, update, remove };
}

async function createPage(t) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  const backend = createBackend();
  const dialogs = [];

  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { ret: 0, data: ADMIN } });
    if (url.pathname === "/api/auth/token") {
      return route.fulfill({ json: { ret: 0, data: { token: "test-token", expiresIn: 600 } } });
    }
    if (url.pathname === "/api/repair/list") {
      return route.fulfill({ json: { ret: 0, data: backend.list(url) } });
    }
    if (url.pathname === "/api/repair/update") {
      const order = backend.update(request.postDataJSON());
      if (!order) return route.fulfill({ status: 404, json: { ret: 1, msg: "未找到该报修单" } });
      return route.fulfill({ json: { ret: 0, data: order } });
    }
    if (url.pathname === "/api/repair/detail" && request.method() === "DELETE") {
      if (!backend.remove(url)) return route.fulfill({ status: 404, json: { ret: 1, msg: "未找到该报修单" } });
      return route.fulfill({ json: { ret: 0, msg: "deleted" } });
    }
    if (url.pathname === "/api/activity/all") {
      return route.fulfill({ json: { ret: 0, data: { activities: [], total: 0 } } });
    }
    if (request.resourceType() === "script") {
      return route.fulfill({ contentType: "application/javascript", body: "" });
    }
    return route.fulfill({ json: { ret: 0, data: { activities: [], orders: [], total: 0 }, items: [] } });
  });

  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.text().startsWith("[Vue warn]")) errors.push(message.text());
  });
  page.on("dialog", dialog => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    if (dialog.type() === "confirm") dialog.accept();
    else dialog.dismiss();
  });
  return { page, errors, backend, dialogs };
}

async function waitForList(page, expected) {
  await page.waitForFunction(want => {
    const normalize = element => element.textContent.replace(/\s+/g, " ").trim();
    const current = document.querySelector(".pager-current");
    const info = document.querySelector(".pager-info");
    if (!current || !info) return false;
    if (want.pageText && normalize(current) !== want.pageText) return false;
    if (want.info && normalize(info) !== want.info) return false;
    if (want.rows !== undefined) {
      if (document.querySelectorAll("tbody tr").length !== want.rows) return false;
    }
    return true;
  }, expected);
}

function pagerInfo(total) {
  return `共 ${total} 条 · 每页 ${PAGE_SIZE} 条`;
}

async function openRepairList(page) {
  await page.goto(`${origin}/admin/repair`);
  await page.getByRole("heading", { name: "报修单管理" }).waitFor();
  await waitForList(page, {
    pageText: "第 1 / 3 页",
    info: pagerInfo(TOTAL_ORDERS),
    rows: PAGE_SIZE
  });
}

test("首屏按每页 50 条拉取第 1 页并禁用上一页", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);

  assert.equal(await page.locator("tbody tr").count(), PAGE_SIZE);
  assert.equal(
    (await page.locator(".pager-info").innerText()).replace(/\s+/g, " ").trim(),
    pagerInfo(TOTAL_ORDERS)
  );
  assert.equal(
    (await page.locator(".pager-current").innerText()).replace(/\s+/g, " ").trim(),
    "第 1 / 3 页"
  );
  assert.equal(await page.getByRole("button", { name: "上一页" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "下一页" }).isDisabled(), false);

  assert.equal(backend.listRequests.length, 1);
  assert.deepEqual(backend.listRequests[0], {
    status: "all",
    keyword: "",
    limit: PAGE_SIZE,
    offset: 0
  });
  assert.equal(await page.locator("tbody tr").first().locator(".student-no").innerText(), "S0120");
  assert.equal(await page.locator("tbody tr").last().locator(".student-no").innerText(), "S0071");

  assert.deepEqual(errors, []);
});

test("下一页请求 offset=50 并从第 51 条开始渲染", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);

  await page.getByRole("button", { name: "下一页" }).click();
  await waitForList(page, { pageText: "第 2 / 3 页", info: pagerInfo(TOTAL_ORDERS), rows: PAGE_SIZE });

  assert.equal(await page.locator("tbody tr").count(), PAGE_SIZE);
  assert.equal(await page.locator("tbody tr").first().locator(".student-no").innerText(), "S0070");
  assert.equal(await page.getByRole("button", { name: "上一页" }).isDisabled(), false);
  assert.equal(await page.getByRole("button", { name: "下一页" }).isDisabled(), false);

  const last = backend.listRequests.at(-1);
  assert.equal(last.offset, 50);
  assert.equal(last.limit, PAGE_SIZE);
  assert.equal(page.url().endsWith("/admin/repair"), true);

  assert.deepEqual(errors, []);
});

test("末页只渲染剩余 20 行并禁用下一页", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);

  await page.getByRole("button", { name: "下一页" }).click();
  await waitForList(page, { pageText: "第 2 / 3 页", rows: PAGE_SIZE });
  await page.getByRole("button", { name: "下一页" }).click();
  await waitForList(page, { pageText: "第 3 / 3 页", info: pagerInfo(TOTAL_ORDERS), rows: 20 });

  assert.equal(await page.locator("tbody tr").count(), 20);
  assert.equal(await page.locator("tbody tr").first().locator(".student-no").innerText(), "S0020");
  assert.equal(await page.getByRole("button", { name: "下一页" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "上一页" }).isDisabled(), false);
  assert.equal(backend.listRequests.at(-1).offset, 100);

  assert.deepEqual(errors, []);
});

test("状态筛选回到第 1 页并只展示待处理报修单", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);
  const pendingTotal = backend.orders.filter(order => order.status === "pending").length;

  await page.getByRole("button", { name: "下一页" }).click();
  await waitForList(page, { pageText: "第 2 / 3 页", rows: PAGE_SIZE });

  await page.getByRole("button", { name: "待处理" }).click();
  await waitForList(page, {
    pageText: "第 1 / 1 页",
    info: pagerInfo(pendingTotal),
    rows: pendingTotal
  });

  const last = backend.listRequests.at(-1);
  assert.equal(last.status, "pending");
  assert.equal(last.offset, 0);
  assert.equal(last.limit, PAGE_SIZE);

  assert.equal(await page.locator("tbody tr").count(), pendingTotal);
  const labels = await page.locator("tbody .tag").allInnerTexts();
  assert.deepEqual([...new Set(labels.map(text => text.trim()))], ["待处理"]);
  assert.equal(await page.getByRole("button", { name: "上一页" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "下一页" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "待处理" }).getAttribute("aria-pressed"), "true");

  assert.deepEqual(errors, []);
});

test("关键词输入 300ms 防抖后只发一次 offset=0 的请求", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);
  const before = backend.listRequests.length;

  await page.getByRole("searchbox", { name: "搜索报修单" }).pressSequentially("S007", { delay: 60 });
  await waitForList(page, { pageText: "第 1 / 1 页", info: pagerInfo(10), rows: 10 });
  await page.waitForTimeout(400);

  assert.equal(backend.listRequests.length - before, 1);
  const last = backend.listRequests.at(-1);
  assert.equal(last.keyword, "s007");
  assert.equal(last.offset, 0);
  assert.equal(await page.locator("tbody tr").count(), 10);
  assert.equal(await page.locator("tbody tr").first().locator(".student-no").innerText(), "S0079");

  assert.deepEqual(errors, []);
});

test("第 1 页删除一条后补拉保持 50 行且只有 confirm 弹窗", { timeout: 60000 }, async t => {
  const { page, errors, backend, dialogs } = await createPage(t);
  await openRepairList(page);
  const before = backend.listRequests.length;

  await page.locator("tbody tr").first().getByRole("button", { name: "删除" }).click();
  await waitForList(page, {
    pageText: "第 1 / 3 页",
    info: pagerInfo(TOTAL_ORDERS - 1),
    rows: PAGE_SIZE
  });
  await page.getByText("已删除该报修单").waitFor();

  assert.deepEqual(backend.deleted, [120]);
  assert.equal(await page.locator("tbody tr").count(), PAGE_SIZE);
  assert.equal(await page.locator("tbody tr").first().locator(".student-no").innerText(), "S0119");
  assert.equal(await page.locator("tbody .student-no", { hasText: "S0120" }).count(), 0);
  assert.equal(backend.listRequests.length, before + 1);
  assert.equal(backend.listRequests.at(-1).offset, 0);

  assert.equal(dialogs.length, 1);
  assert.deepEqual(dialogs.map(dialog => dialog.type), ["confirm"]);
  assert.match(dialogs[0].message, /确认删除报修单/);

  assert.deepEqual(errors, []);
});
