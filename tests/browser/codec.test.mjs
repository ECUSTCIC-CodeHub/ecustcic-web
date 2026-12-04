import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";
import config from "../../vite.config.mjs";

let server;
let browser;
let origin;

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

async function createPage(t, options) {
  const context = await browser.newContext(options);
  t.after(() => context.close());
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { ret: 0, data: null } });
    if (request.resourceType() === "script") return route.fulfill({ contentType: "application/javascript", body: "" });
    return route.fulfill({ json: { items: [] } });
  });
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.text().startsWith("[Vue warn]")) errors.push(message.text());
  });
  return { page, errors };
}

function visiblePanel(page) {
  return page.locator(".codec-panel:visible");
}

test("编解码工具各转换方向在页面上可用", { timeout: 30000 }, async t => {
  const { page, errors } = await createPage(t, { viewport: { width: 1280, height: 800 } });
  await page.goto(`${origin}/service/codec`);
  await page.getByRole("heading", { name: "BASE64 编码 / 解码" }).waitFor();
  assert.equal(await page.locator(".tool-tab").count(), 8);

  const panel = visiblePanel(page);
  const areas = panel.locator(".codec-area");
  await areas.nth(0).fill("你好 CIC");
  assert.equal(await areas.nth(1).inputValue(), "5L2g5aW9IENJQw==");

  // 结果转输入：结果回到输入框并切换为解码方向
  await panel.getByRole("button", { name: "结果转输入" }).click();
  assert.equal(await areas.nth(0).inputValue(), "5L2g5aW9IENJQw==");
  assert.equal(await areas.nth(1).inputValue(), "你好 CIC");
  assert.equal(await panel.getByRole("button", { name: "解码" }).getAttribute("aria-pressed"), "true");

  await areas.nth(0).fill("====");
  await panel.getByText("不是合法的 BASE64 字符串").waitFor();
  assert.equal(await areas.nth(1).inputValue(), "");

  await page.getByRole("button", { name: "Hex", exact: true }).click();
  await page.getByRole("heading", { name: "Hex 编码 / 解码" }).waitFor();
  const hexPanel = visiblePanel(page);
  await hexPanel.locator(".codec-area").nth(0).fill("你好");
  assert.equal(await hexPanel.locator(".codec-area").nth(1).inputValue(), "E4 BD A0 E5 A5 BD");

  // 第二种工具上再验证一次「结果转输入」，避免只覆盖 BASE64 链路
  await hexPanel.getByRole("button", { name: "结果转输入" }).click();
  assert.equal(await hexPanel.locator(".codec-area").nth(0).inputValue(), "E4 BD A0 E5 A5 BD");
  assert.equal(await hexPanel.locator(".codec-area").nth(1).inputValue(), "你好");

  assert.deepEqual(errors, []);
});

test("非法的 tool 参数回落默认工具并清理地址栏", { timeout: 30000 }, async t => {
  const { page, errors } = await createPage(t, { viewport: { width: 1280, height: 800 } });
  await page.goto(`${origin}/service/codec?tool=bogus`);
  await page.getByRole("heading", { name: "BASE64 编码 / 解码" }).waitFor();
  await page.waitForFunction(() => !location.search.includes("tool="));
  assert.equal(await page.locator(".tool-tab.active").innerText(), "BASE64");
  assert.equal(await page.locator(".codec-panel:visible").count(), 1);

  // 空值同样应被清理
  await page.goto(`${origin}/service/codec?tool=`);
  await page.getByRole("heading", { name: "BASE64 编码 / 解码" }).waitFor();
  await page.waitForFunction(() => !location.search.includes("tool="));
  assert.equal(await page.locator(".tool-tab.active").innerText(), "BASE64");

  assert.deepEqual(errors, []);
});

test("切换工具不会把页面拉回顶部", { timeout: 30000 }, async t => {
  const { page, errors } = await createPage(t, {
    viewport: { width: 390, height: 640 },
    isMobile: true,
    hasTouch: true
  });
  await page.goto(`${origin}/service/codec`);
  await page.getByRole("heading", { name: "BASE64 编码 / 解码" }).waitFor();

  const scrollable = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight
  );
  assert.ok(scrollable > 300, "窄屏下页面应可滚动，才能验证切换工具不掉回顶部");

  await page.evaluate(() => window.scrollTo(0, 280));
  const before = await page.evaluate(() => window.scrollY);
  assert.ok(before > 200, "滚动位置应生效");

  await page.getByRole("button", { name: "时间戳" }).click();
  await page.getByRole("heading", { name: "Unix 时间戳" }).waitFor();
  const after = await page.evaluate(() => window.scrollY);
  assert.ok(after > 100, `切换工具后应保留滚动位置，实际为 ${after}`);
  assert.ok(page.url().includes("tool=timestamp"));

  // 吸顶标签条应停在站点头栏下方，方便继续切换
  const { navTop, navbarH } = await page.evaluate(() => ({
    navTop: document.querySelector(".tool-nav").getBoundingClientRect().top,
    navbarH: Math.round(document.querySelector(".navbar").getBoundingClientRect().height)
  }));
  assert.ok(Math.abs(navTop - navbarH) < 2, `工具标签条应贴在头栏下方（top=${navTop}, 头栏=${navbarH}）`);

  assert.deepEqual(errors, []);
});