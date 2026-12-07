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

const LONG_KEY = "covers/very-long-file-name-example-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg";

function routeApi(route) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin === origin && !url.pathname.startsWith("/api/")) return route.continue();
  if (url.pathname === "/api/auth/me") {
    return route.fulfill({
      json: {
        ret: 0,
        data: { uid: 1, nickname: "管理员", email: "a@example.com", avatar: "", isAdmin: true }
      }
    });
  }
  if (url.pathname === "/api/auth/token") {
    return route.fulfill({ json: { ret: 0, data: { token: "token", expiresIn: 600 } } });
  }
  if (url.pathname === "/api/storage") {
    return route.fulfill({
      json: { ret: 0, data: { blobs: [{ key: LONG_KEY, size: 123456 }], total: 1, truncated: false } }
    });
  }
  if (url.pathname === "/api/activity/all") {
    return route.fulfill({ json: { ret: 0, data: { activities: [], total: 0 } } });
  }
  if (request.resourceType() === "script") {
    return route.fulfill({ contentType: "application/javascript", body: "" });
  }
  return route.fulfill({ json: { ret: 0, data: { orders: [], total: 0 } } });
}

async function openMobile(t) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  t.after(() => context.close());
  await context.route("**/*", routeApi);
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.text().startsWith("[Vue warn]")) errors.push(message.text());
  });
  return { page, errors };
}

test("移动端图片存储表格单行省略并支持横向滑动", { timeout: 60000 }, async t => {
  const { page, errors } = await openMobile(t);
  await page.goto(`${origin}/admin/storage`);
  await page.locator(".table-wrap").waitFor();
  await page.locator(".file-key").waitFor();

  const metrics = await page.evaluate(() => {
    const wrap = document.querySelector(".table-wrap");
    const key = document.querySelector(".file-key");
    const row = key.closest("tr");
    return {
      fileKeyHeight: key.getBoundingClientRect().height,
      fileKeyScrollWidth: key.scrollWidth,
      fileKeyClientWidth: key.clientWidth,
      rowHeight: row.getBoundingClientRect().height,
      wrapScrollWidth: wrap.scrollWidth,
      wrapClientWidth: wrap.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    };
  });

  assert.ok(metrics.fileKeyHeight <= 24, `文件名应单行，实际高度 ${metrics.fileKeyHeight}`);
  assert.ok(metrics.rowHeight < 160, `行高应被压缩，实际 ${metrics.rowHeight}`);
  assert.ok(metrics.wrapScrollWidth > metrics.wrapClientWidth, "表格容器应可横向滚动");
  assert.ok(
    metrics.docScrollWidth <= metrics.innerWidth,
    `页面不应出现横向溢出：${metrics.docScrollWidth} > ${metrics.innerWidth}`
  );
  assert.deepEqual(errors, []);
});

test("移动端加载态骨架屏与用户菜单一起居中", { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  t.after(() => context.close());
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/auth/me") {
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
    return routeApi(route);
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.text().startsWith("[Vue warn]")) errors.push(message.text());
  });

  await page.goto(`${origin}/admin/storage`);
  await page.locator(".navbar-toggler").click();
  await page.locator(".user-skeleton").waitFor({ state: "visible" });

  const metrics = await page.evaluate(() => {
    const menu = document.querySelector(".user-menu").getBoundingClientRect();
    const dot = document.querySelector(".user-skeleton .skeleton-dot").getBoundingClientRect();
    return { menuCenter: menu.left + menu.width / 2, dotCenter: dot.left + dot.width / 2 };
  });
  assert.ok(Math.abs(metrics.dotCenter - metrics.menuCenter) <= 60, `骨架屏应居中：${metrics.dotCenter} vs ${metrics.menuCenter}`);
  assert.deepEqual(errors, []);
});

test("移动端已登录用户菜单与其它导航项一样居中", { timeout: 60000 }, async t => {
  const { page, errors } = await openMobile(t);
  await page.goto(`${origin}/admin/storage`);
  await page.locator(".navbar-toggler").click();
  await page.locator(".user-menu .nav-item").waitFor({ state: "visible" });

  const metrics = await page.evaluate(() => {
    const rect = selector => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      return { left: box.left, width: box.width, center: box.left + box.width / 2 };
    };
    return {
      menu: rect(".user-menu"),
      navLink: rect(".navbar-nav .nav-link"),
      avatar: rect(".user-avatar"),
      dropdown: rect(".user-dropdown")
    };
  });

  assert.ok(metrics.menu && metrics.avatar && metrics.dropdown);
  const itemCenter = metrics.dropdown.center;
  assert.ok(Math.abs(itemCenter - metrics.menu.center) <= 3, `用户项应居中：${itemCenter} vs ${metrics.menu.center}`);
  assert.ok(
    Math.abs(metrics.dropdown.center - metrics.navLink.center) <= 3,
    `用户项应与其它导航项对齐：${metrics.dropdown.center} vs ${metrics.navLink.center}`
  );
  assert.ok(metrics.avatar.left > metrics.menu.left + 40, "头像不应贴在左侧");
  assert.deepEqual(errors, []);
});
