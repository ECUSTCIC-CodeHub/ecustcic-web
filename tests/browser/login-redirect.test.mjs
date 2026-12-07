import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";
import config from "../../vite.config.mjs";

let server;
let browser;
let origin;

const AVATAR = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const ADMIN = {
  uid: 1001,
  nickname: "管理员",
  email: "admin@ecustvr.top",
  avatar: AVATAR,
  isAdmin: true
};

const MEMBER = {
  uid: 1002,
  nickname: "普通用户",
  email: "member@ecustvr.top",
  avatar: AVATAR,
  isAdmin: false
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

async function createPage(t, user) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { ret: 0, data: user } });
    if (url.pathname === "/api/auth/token") {
      return route.fulfill({ json: { ret: 0, data: { token: "test-token", expiresIn: 600 } } });
    }
    if (url.pathname === "/api/activity/all") {
      return route.fulfill({ json: { ret: 0, data: { activities: [], total: 0 } } });
    }
    if (url.pathname === "/api/repair/list") {
      return route.fulfill({ json: { ret: 0, data: { orders: [], total: 0 } } });
    }
    if (request.resourceType() === "script") {
      return route.fulfill({ contentType: "application/javascript", body: "" });
    }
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

test("管理员已登录访问登录页后自动进入后台活动管理", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t, ADMIN);
  await page.goto(`${origin}/user/login`);

  await page.waitForURL("**/admin/activity");
  await page.getByRole("heading", { name: "内容管理" }).waitFor();
  // 只有通过管理员校验才会渲染后台导航；仅出现「内容管理」标题不足以证明角色生效
  await page.locator(".admin-bar").waitFor();
  assert.equal(await page.locator(".admin-tab.active").innerText(), "活动管理");
  assert.equal(await page.getByRole("link", { name: "使用 ECUSTMC 用户中心登录" }).count(), 0);
  assert.equal(await page.getByText("无编辑权限").count(), 0);

  assert.deepEqual(errors, []);
});

test("普通用户已登录访问登录页后进入个人信息页", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t, MEMBER);
  await page.goto(`${origin}/user/login`);

  await page.waitForURL("**/user/info");
  await page.locator(".profile-card").waitFor();
  assert.equal(await page.locator(".profile-nickname").innerText(), "普通用户");
  assert.match(await page.locator(".profile-badge").innerText(), /成员/);
  assert.equal(page.url().includes("/user/login"), false);
  assert.equal(await page.getByRole("link", { name: "使用 ECUSTMC 用户中心登录" }).count(), 0);

  assert.deepEqual(errors, []);
});

test("已登录管理员带 redirect 访问登录页后进入指定站内页面", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t, ADMIN);
  await page.goto(`${origin}/user/login?redirect=/service/codec`);

  await page.waitForURL("**/service/codec");
  await page.getByRole("heading", { name: "BASE64 编码 / 解码" }).waitFor();
  assert.equal(page.url().includes("/admin"), false);
  assert.equal(await page.getByRole("link", { name: "使用 ECUSTMC 用户中心登录" }).count(), 0);

  assert.deepEqual(errors, []);
});

test("未登录访问登录页停留在登录页并展示登录按钮", { timeout: 60000 }, async t => {
  const { page, errors } = await createPage(t, null);
  await page.goto(`${origin}/user/login`);

  const loginLink = page.getByRole("link", { name: "使用 ECUSTMC 用户中心登录" });
  await loginLink.waitFor();
  assert.equal(page.url().endsWith("/user/login"), true);
  assert.equal(await page.locator(".login-checking").count(), 0);
  assert.equal(await page.getByText("正在确认登录状态…").count(), 0);
  assert.match(await loginLink.getAttribute("href"), /^\/api\/auth\/login\?redirect=/);
  assert.equal(await page.locator(".profile-card").count(), 0);

  assert.deepEqual(errors, []);
});
