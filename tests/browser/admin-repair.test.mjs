import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
function makeOrders(count = TOTAL_ORDERS) {
  return Array.from({ length: count }, (_, index) => {
    const id = index + 1;
    const createdAt = new Date(BASE_TIME + id * 60000).toISOString();
    return {
      id,
      // id 7 的姓名刻意写成公式，用于校验 CSV 公式注入防护
      name: id === 7 ? '=HYPERLINK("http://x","点我")' : `学生${id}`,
      studentNumber: `S${String(id).padStart(4, "0")}`,
      computer: `Model-${id}`,
      // id 7 的叙述里刻意带上逗号与双引号，用于校验 CSV 转义
      description: id === 7 ? '故障,含逗号与"引号"' : `故障描述 ${id}`,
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

function createBackend(orderCount = TOTAL_ORDERS) {
  const orders = makeOrders(orderCount);
  const listRequests = [];
  const deleted = [];
  const updates = [];
  const batchCalls = [];

  function sorted(list) {
    return list.slice().sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (diff !== 0) return diff;
      return b.id - a.id;
    });
  }

  // 北京时间日期，用于 from/to 过滤
  function beijingDate(value) {
    const date = new Date(value);
    return new Date(date.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function list(url) {
    const status = url.searchParams.get("status") || "all";
    const keyword = (url.searchParams.get("keyword") || "").trim().toLowerCase();
    const from = url.searchParams.get("from") || "";
    const to = url.searchParams.get("to") || "";
    const limitParam = Number(url.searchParams.get("limit"));
    const offsetParam = Number(url.searchParams.get("offset"));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : PAGE_SIZE;
    const offset = Number.isFinite(offsetParam) && offsetParam > 0 ? offsetParam : 0;
    listRequests.push({ status, keyword, from, to, limit, offset });

    const matched = sorted(orders)
      .filter(order => status === "all" || order.status === status)
      .filter(order => !keyword || [order.name, order.studentNumber, order.description]
        .some(value => String(value).toLowerCase().includes(keyword)))
      .filter(order => {
        if (!from && !to) return true;
        const day = beijingDate(order.createdAt);
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      });

    return {
      orders: matched.slice(offset, offset + limit),
      total: matched.length,
      limit,
      offset
    };
  }

  function dateError(from, to) {
    const pattern = /^\d{4}-\d{2}-\d{2}$/;
    if ((from && !pattern.test(from)) || (to && !pattern.test(to))) return "日期格式不正确";
    if (from && to && from > to) return "起始日期不能晚于结束日期";
    return "";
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

  function batchUpdate(body) {
    const ids = Array.isArray(body?.ids) ? body.ids.map(Number) : [];
    batchCalls.push({ method: "POST", ids, status: body?.status });
    const missing = [];
    let updated = 0;
    ids.forEach(id => {
      const index = orders.findIndex(order => Number(order.id) === id);
      if (index < 0) {
        missing.push(id);
        return;
      }
      orders[index] = {
        ...orders[index],
        status: body?.status || orders[index].status,
        updatedAt: new Date(BASE_TIME + id * 60000).toISOString(),
        handledAt: (body?.status || orders[index].status) === "done"
          ? orders[index].handledAt || "2026-01-01T00:00:00.000Z"
          : null
      };
      updated += 1;
    });
    return { updated, missing };
  }

  function batchDelete(ids) {
    batchCalls.push({ method: "DELETE", ids });
    const missing = [];
    let removed = 0;
    ids.forEach(id => {
      const index = orders.findIndex(order => Number(order.id) === id);
      if (index < 0) {
        missing.push(id);
        return;
      }
      orders.splice(index, 1);
      deleted.push(id);
      removed += 1;
    });
    return { deleted: removed, missing };
  }

  function remove(url) {
    const id = Number(url.searchParams.get("id"));
    const index = orders.findIndex(order => Number(order.id) === id);
    if (index < 0) return false;
    orders.splice(index, 1);
    deleted.push(id);
    return true;
  }

  return {
    orders,
    listRequests,
    deleted,
    updates,
    batchCalls,
    list,
    dateError,
    update,
    batchUpdate,
    batchDelete,
    remove
  };
}

async function createPage(t, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true
  });
  t.after(() => context.close());
  const backend = createBackend(options.orderCount);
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
      const message = backend.dateError(
        url.searchParams.get("from") || "",
        url.searchParams.get("to") || ""
      );
      if (message) return route.fulfill({ status: 400, json: { ret: 1, msg: message } });
      return route.fulfill({ json: { ret: 0, data: backend.list(url) } });
    }
    if (url.pathname === "/api/repair/batch" && request.method() === "POST") {
      return route.fulfill({ json: { ret: 0, data: backend.batchUpdate(request.postDataJSON()) } });
    }
    if (url.pathname === "/api/repair/batch" && request.method() === "DELETE") {
      const ids = (url.searchParams.get("ids") || "")
        .split(",")
        .map(value => Number(value.trim()))
        .filter(value => Number.isFinite(value) && value > 0);
      return route.fulfill({ json: { ret: 0, data: backend.batchDelete(ids) } });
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
    from: "",
    to: "",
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

test("标题与介绍左对齐", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t);
  await openRepairList(page);

  const aligns = await page.evaluate(() => ({
    head: getComputedStyle(document.querySelector(".list-head")).textAlign,
    title: getComputedStyle(document.querySelector(".list-title")).textAlign,
    desc: getComputedStyle(document.querySelector(".list-desc")).textAlign
  }));
  assert.deepEqual(aligns, { head: "left", title: "left", desc: "left" });

  assert.deepEqual(errors, []);
});

test("表头全选当前页 50 条、取消全选回到 0 条", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t);
  await openRepairList(page);

  const selectAll = page.getByRole("checkbox", { name: "全选当前页" });
  await page.locator("tbody tr").first().locator(".row-check").check();
  await page.getByText("已选 1 条").waitFor();
  assert.equal(await selectAll.evaluate(el => el.indeterminate), true);
  assert.equal(await selectAll.isChecked(), false);
  assert.equal(await page.getByRole("combobox", { name: "批量状态" }).inputValue(), "pending");
  assert.equal(await page.getByRole("button", { name: "应用状态" }).isDisabled(), false);

  await selectAll.check();
  await page.getByText("已选 50 条").waitFor();
  await page.waitForFunction(() => !document.querySelector("thead .row-check").indeterminate);
  assert.equal(await page.locator("tbody .row-check:checked").count(), PAGE_SIZE);
  assert.equal(await page.getByRole("button", { name: "清空选择" }).isDisabled(), false);
  assert.equal(await page.getByRole("button", { name: "应用状态" }).isDisabled(), false);

  await page.getByRole("button", { name: "下一页" }).click();
  await waitForList(page, { pageText: "第 2 / 3 页", rows: PAGE_SIZE });
  await page.getByText("已选 50 条").waitFor();
  assert.equal(await page.locator("tbody .row-check:checked").count(), 0);

  await page.getByRole("checkbox", { name: "全选当前页" }).check();
  await page.getByText("已选 100 条").waitFor();

  await page.getByRole("button", { name: "上一页" }).click();
  await waitForList(page, { pageText: "第 1 / 3 页", rows: PAGE_SIZE });
  await page.getByText("已选 100 条").waitFor();

  await page.getByRole("button", { name: "清空选择" }).click();
  await page.getByText("已选 0 条").waitFor();
  assert.equal(await page.locator("tbody .row-check:checked").count(), 0);
  assert.equal(await page.getByRole("button", { name: "清空选择" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "应用状态" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "批量删除" }).isDisabled(), true);

  assert.deepEqual(errors, []);
});

test("选中 2 条批量改状态后重载并保留选中", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);

  const rows = page.locator("tbody tr");
  await rows.nth(0).locator(".row-check").check();
  await rows.nth(1).locator(".row-check").check();
  await page.getByText("已选 2 条").waitFor();

  await page.getByRole("combobox", { name: "批量状态" }).selectOption("done");
  const before = backend.listRequests.length;
  await page.getByRole("button", { name: "应用状态" }).click();
  await page.getByText("已更新 2 条").waitFor();
  await page.waitForFunction(() => {
    const current = document.querySelectorAll("tbody tr");
    return current.length === 50
      && current[0].querySelector(".tag").textContent.trim() === "已完成"
      && current[1].querySelector(".tag").textContent.trim() === "已完成";
  });

  assert.deepEqual(backend.batchCalls, [{ method: "POST", ids: [120, 119], status: "done" }]);
  assert.equal(backend.listRequests.length, before + 1);
  assert.equal(backend.listRequests.at(-1).offset, 0);
  assert.equal(await page.getByText("已选 2 条").count(), 1);
  assert.equal(await page.locator("tbody .row-check:checked").count(), 2);
  assert.equal(
    backend.orders.find(order => order.id === 119).status,
    "done"
  );

  assert.deepEqual(errors, []);
});

test("选中 1 条批量删除后行消失、总数减一且选中清空", { timeout: 60000 }, async t => {
  const { page, errors, backend, dialogs } = await createPage(t);
  await openRepairList(page);

  await page.locator("tbody tr").first().locator(".row-check").check();
  await page.getByText("已选 1 条").waitFor();

  await page.getByRole("button", { name: "批量删除" }).click();
  await page.getByText("已删除 1 条").waitFor();
  await waitForList(page, {
    pageText: "第 1 / 3 页",
    info: pagerInfo(TOTAL_ORDERS - 1),
    rows: PAGE_SIZE
  });

  assert.deepEqual(backend.batchCalls, [{ method: "DELETE", ids: [120] }]);
  assert.deepEqual(backend.deleted, [120]);
  assert.equal(await page.locator("tbody .student-no", { hasText: "S0120" }).count(), 0);
  assert.equal(await page.locator("tbody tr").first().locator(".student-no").innerText(), "S0119");
  await page.getByText("已选 0 条").waitFor();
  assert.equal(await page.getByRole("button", { name: "清空选择" }).isDisabled(), true);

  assert.equal(dialogs.length, 1);
  assert.equal(dialogs[0].type, "confirm");
  assert.match(dialogs[0].message, /确认删除选中的 1 条/);

  assert.deepEqual(errors, []);
});

test("近两周快捷筛选带 14 天 from/to 且 offset 归零", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t);
  await openRepairList(page);

  await page.getByRole("button", { name: "下一页" }).click();
  await waitForList(page, { pageText: "第 2 / 3 页", rows: PAGE_SIZE });

  const [request] = await Promise.all([
    page.waitForRequest(candidate => candidate.url().includes("/api/repair/list")
      && candidate.url().includes("from=")),
    page.getByRole("button", { name: "近两周" }).click()
  ]);

  const url = new URL(request.url());
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  assert.match(from, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(to, /^\d{4}-\d{2}-\d{2}$/);
  const spanDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
  assert.equal(spanDays + 1, 14);
  assert.equal(url.searchParams.get("offset"), "0");

  await page.getByText("没有匹配结果").waitFor();
  assert.equal(await page.getByRole("button", { name: "近两周" }).isDisabled(), false);

  assert.deepEqual(errors, []);
});

test("清除后列表请求不再带 from/to", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);

  const [rangeRequest] = await Promise.all([
    page.waitForRequest(candidate => candidate.url().includes("/api/repair/list")
      && candidate.url().includes("from=")),
    page.getByRole("button", { name: "近一个月" }).click()
  ]);
  const rangeUrl = new URL(rangeRequest.url());
  assert.match(rangeUrl.searchParams.get("from"), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(rangeUrl.searchParams.get("offset"), "0");
  await page.getByText("没有匹配结果").waitFor();
  assert.equal(backend.listRequests.at(-1).from === "", false);

  const [cleared] = await Promise.all([
    page.waitForRequest(candidate => candidate.url().includes("/api/repair/list")
      && !candidate.url().includes("from=")),
    page.getByRole("button", { name: "清除" }).click()
  ]);
  const clearedUrl = new URL(cleared.url());
  assert.equal(clearedUrl.searchParams.get("from"), null);
  assert.equal(clearedUrl.searchParams.get("to"), null);
  assert.equal(clearedUrl.searchParams.get("offset"), "0");
  await waitForList(page, {
    pageText: "第 1 / 3 页",
    info: pagerInfo(TOTAL_ORDERS),
    rows: PAGE_SIZE
  });
  assert.equal(await page.getByRole("button", { name: "清除" }).isDisabled(), true);

  assert.deepEqual(errors, []);
});

test("导出表格只导出选中条目并带 BOM 与中文表头", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t);
  await openRepairList(page);

  const rows = page.locator("tbody tr");
  await rows.nth(0).locator(".row-check").check();
  await rows.nth(1).locator(".row-check").check();
  await page.getByText("已选 2 条").waitFor();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出表格" }).click()
  ]);

  assert.match(download.suggestedFilename(), /^报修单-\d{4}-\d{2}-\d{2}\.csv$/);
  const exportPath1 = "/tmp/repair-export-1.csv";
  await download.saveAs(exportPath1);
  const content = await readFile(exportPath1, "utf8");
  assert.equal(content.startsWith("\uFEFF"), true);
  const lines = content.replace(/^\uFEFF/, "").split("\r\n");
  assert.equal(lines[0], "提交时间,姓名,学工号,电脑型号,问题描述,手机号,QQ,状态,处理备注,完成时间");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /学生120,S0120,Model-120/);
  assert.match(lines[2], /学生119,S0119,Model-119/);

  assert.deepEqual(errors, []);
});

test("导出未选中时导出全部筛选结果并正确转义逗号与引号", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t);
  await openRepairList(page);

  await page.getByRole("searchbox", { name: "搜索报修单" }).fill("故障,含");
  await waitForList(page, { pageText: "第 1 / 1 页", info: pagerInfo(1), rows: 1 });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出表格" }).click()
  ]);

  const exportPath2 = "/tmp/repair-export-2.csv";
  await download.saveAs(exportPath2);
  const content = await readFile(exportPath2, "utf8");
  const lines = content.replace(/^\uFEFF/, "").split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1], /"故障,含逗号与""引号"""/);
  assert.equal(backend.listRequests.at(-1).limit, 200);

  assert.deepEqual(errors, []);
});

test("切换状态、关键词或日期筛选会清空已选集合", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t);
  await openRepairList(page);

  await page.locator("tbody tr").first().locator(".row-check").check();
  await page.getByText("已选 1 条").waitFor();

  await page.getByRole("button", { name: "处理中" }).click();
  await page.getByText("已选 0 条").waitFor();
  assert.equal(await page.locator("tbody .row-check:checked").count(), 0);
  assert.equal(await page.getByRole("button", { name: "应用状态" }).isDisabled(), true);

  await page.getByRole("button", { name: "全部" }).click();
  await waitForList(page, {
    pageText: "第 1 / 3 页",
    info: pagerInfo(TOTAL_ORDERS),
    rows: PAGE_SIZE
  });
  await page.locator("tbody tr").first().locator(".row-check").check();
  await page.getByText("已选 1 条").waitFor();
  await page.getByRole("searchbox", { name: "搜索报修单" }).fill("S007");
  await waitForList(page, { pageText: "第 1 / 1 页", info: pagerInfo(10), rows: 10 });
  await page.getByText("已选 0 条").waitFor();

  await page.locator("tbody tr").first().locator(".row-check").check();
  await page.getByText("已选 1 条").waitFor();
  await Promise.all([
    page.waitForRequest(candidate => candidate.url().includes("/api/repair/list")
      && candidate.url().includes("from=")),
    page.getByRole("button", { name: "近两周" }).click()
  ]);
  await page.getByText("已选 0 条").waitFor();
  assert.equal(await page.getByRole("button", { name: "清空选择" }).isDisabled(), true);

  assert.deepEqual(errors, []);
});

test("总数超过 2000 时选中少量条目仍可导出，未选中才拒绝", { timeout: 60000 }, async t => {
  const { page, errors, backend } = await createPage(t, { orderCount: 2001 });
  await page.goto(`${origin}/admin/repair`);
  await page.getByRole("heading", { name: "报修单管理" }).waitFor();
  await waitForList(page, {
    pageText: "第 1 / 41 页",
    info: pagerInfo(2001),
    rows: PAGE_SIZE
  });

  const rows = page.locator("tbody tr");
  await rows.nth(0).locator(".row-check").check();
  await rows.nth(1).locator(".row-check").check();
  await page.getByText("已选 2 条").waitFor();

  const before = backend.listRequests.length;
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出表格" }).click()
  ]);
  const exportPath3 = "/tmp/repair-export-3.csv";
  await download.saveAs(exportPath3);
  const content = await readFile(exportPath3, "utf8");
  const lines = content.replace(/^\uFEFF/, "").split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /学生2001,S2001,Model-2001/);
  assert.match(lines[2], /学生2000,S2000,Model-2000/);
  assert.equal(backend.listRequests.length, before + 1);
  assert.equal(backend.listRequests.at(-1).limit, 200);
  assert.equal(backend.listRequests.at(-1).offset, 0);

  let downloads = 0;
  page.on("download", () => {
    downloads += 1;
  });
  await page.getByRole("button", { name: "清空选择" }).click();
  await page.getByText("已选 0 条").waitFor();
  await page.getByRole("button", { name: "导出表格" }).click();
  await page.getByText(/数据过多，请缩小筛选范围/).waitFor();
  await page.waitForTimeout(300);
  assert.equal(downloads, 0);

  assert.deepEqual(errors, []);
});

test("导出时给公式前缀字段加单引号，避免 Excel 执行", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t);
  await openRepairList(page);

  await page.getByRole("searchbox", { name: "搜索报修单" }).fill("HYPERLINK");
  await waitForList(page, { pageText: "第 1 / 1 页", info: pagerInfo(1), rows: 1 });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出表格" }).click()
  ]);
  const exportPath4 = "/tmp/repair-export-4.csv";
  await download.saveAs(exportPath4);
  const content = await readFile(exportPath4, "utf8");
  const lines = content.replace(/^\uFEFF/, "").split("\r\n");
  assert.equal(lines[0], "提交时间,姓名,学工号,电脑型号,问题描述,手机号,QQ,状态,处理备注,完成时间");
  assert.equal(lines.length, 2);
  assert.ok(
    lines[1].includes('"\'=HYPERLINK(""http://x"",""点我"")"'),
    `公式字段未按预期转义：${lines[1]}`
  );

  assert.deepEqual(errors, []);
});
