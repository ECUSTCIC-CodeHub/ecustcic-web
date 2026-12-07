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
    return route.fulfill({ json: { ret: 0, data: { token: "test-token", expiresIn: 600 } } });
  }
  if (url.pathname === "/api/activity/all") {
    return route.fulfill({
      json: {
        ret: 0,
        data: {
          activities: [
            {
              id: 1,
              kind: "activity",
              title: "震惊，CIC狂发一亿鲸元券",
              date: "2026-12-01",
              author: "CIC",
              cover: "",
              summary: "百团大战迎新活动",
              link: "",
              hidden: false,
              hasContent: true,
              excerpt: "百团大战迎新活动",
              imageKeys: []
            }
          ],
          total: 1
        }
      }
    });
  }
  if (request.resourceType() === "script") {
    return route.fulfill({ contentType: "application/javascript", body: "" });
  }
  return route.fulfill({ json: { ret: 0 } });
}

test("活动编辑器左对齐，mavon 工具栏图标不被 Font Awesome 覆盖", { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  await context.route("**/*", routeApi);
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.text().startsWith("[Vue warn]")) errors.push(message.text());
  });

  await page.goto(`${origin}/admin/activity/new`);
  await page.locator(".editor-page").waitFor();
  await page.locator(".v-note-op").waitFor();

  for (const selector of [".editor-page", ".editor-head", ".editor-title", ".title-input"]) {
    const align = await page.locator(selector).evaluate(el => getComputedStyle(el).textAlign);
    assert.equal(align, "left", selector);
  }

  const icon = await page.locator(".v-note-op .fa-mavon-bold").first().evaluate(el => {
    const style = getComputedStyle(el, "::before");
    return { content: style.content, fontFamily: style.fontFamily };
  });
  assert.notEqual(icon.content, "none");
  assert.notEqual(icon.content, "normal");
  assert.match(icon.fontFamily, /fontello/);

  assert.deepEqual(errors, []);
});

test("活动管理内容列的标题与摘要都左对齐", { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  await context.route("**/*", routeApi);
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.text().startsWith("[Vue warn]")) errors.push(message.text());
  });

  await page.goto(`${origin}/admin/activity`);
  await page.locator(".item-title").waitFor();

  for (const selector of [".meta", ".item-title", ".item-summary"]) {
    const align = await page.locator(selector).evaluate(el => getComputedStyle(el).textAlign);
    assert.equal(align, "left", selector);
  }
  assert.deepEqual(errors, []);
});
