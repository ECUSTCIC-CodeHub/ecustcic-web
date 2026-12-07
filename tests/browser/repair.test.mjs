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

const QUESTION = "7 + 6 = ?";

function createRepairRoute(state) {
  return route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { ret: 0, data: null } });
    if (url.pathname === "/api/repair/challenge") {
      state.challenges += 1;
      return route.fulfill({
        json: { ret: 0, data: { token: `token-${state.challenges}`, question: QUESTION, expiresIn: 300 } }
      });
    }
    if (url.pathname === "/api/repair/new") {
      const body = request.postDataJSON();
      state.posts.push(body);
      if (!body.captchaToken) {
        if (state.created === 0) {
          state.created += 1;
          return route.fulfill({ json: { ret: 0, data: { id: 1001 } } });
        }
        return route.fulfill({
          status: 400,
          json: { ret: 1, code: "captcha_required", msg: "该学工号刚刚提交过报修，无需重复提交" }
        });
      }
      if (body.captchaAnswer !== "13") {
        return route.fulfill({
          status: 400,
          json: { ret: 1, code: "captcha_invalid", msg: "验证码不正确，请重新填写" }
        });
      }
      return route.fulfill({ json: { ret: 0, data: { id: 1002 } } });
    }
    if (request.resourceType() === "script") {
      return route.fulfill({ contentType: "application/javascript", body: "" });
    }
    return route.fulfill({ json: { items: [] } });
  };
}

async function createPage(t) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  const state = { challenges: 0, created: 0, posts: [] };
  await context.route("**/*", createRepairRoute(state));
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.text().startsWith("[Vue warn]")) errors.push(message.text());
  });
  return { page, errors, state };
}

async function fillForm(page) {
  await page.locator("#name").fill("张三");
  await page.locator("#studentNumber").fill("12345678");
  await page.locator("#computer").fill("ThinkPad X1");
  await page.locator("#description").fill("电脑无法开机");
  await page.locator("#mobilephone").fill("13812345678");
}

test("报修首次提交成功，二次提交需要算术验证码，答错提示换题后答对成功", { timeout: 60000 }, async t => {
  const { page, errors, state } = await createPage(t);
  await page.goto(`${origin}/service/repair`);
  await page.locator("#name").waitFor();

  async function closeModal(id) {
    await page.locator(`${id} .modal-footer button`).click();
    await page.locator(id).waitFor({ state: "hidden" });
  }

  await fillForm(page);
  await page.getByRole("button", { name: "确认提交" }).click();
  await page.locator("#SuccessModal").waitFor({ state: "visible" });
  assert.equal(await page.locator("#SuccessModal .modal-title").innerText(), "提交成功");
  assert.equal(await page.locator("#SuccessModal .modal-footer button").innerText(), "关闭");
  assert.match(await page.locator("#SuccessModal .modal-body").innerText(), /我们会尽快联系你/);
  await closeModal("#SuccessModal");
  assert.equal(state.posts.length, 1);
  assert.equal(state.posts[0].website, "");
  assert.equal(state.posts[0].name, "张三");
  assert.equal(state.posts[0].studentNumber, "12345678");
  assert.equal(state.posts[0].mobilephone, "13812345678");
  assert.equal(state.posts[0].captchaToken, undefined);
  assert.equal(await page.locator("#name").inputValue(), "");

  await fillForm(page);
  await page.getByRole("button", { name: "确认提交" }).click();
  await page.locator(".captcha-row").waitFor();
  assert.equal(await page.locator(".captcha-question").innerText(), QUESTION);
  assert.match(await page.locator(".captcha-row .form-text").innerText(), /该学工号刚刚提交过报修，无需重复提交/);
  assert.equal(await page.locator(".captcha-row").count(), 1);
  assert.equal(await page.locator("#SuccessModal").isVisible(), false);
  assert.equal(state.challenges, 1);

  await page.locator("#captchaAnswer").fill("1");
  await page.getByRole("button", { name: "确认提交" }).click();
  await page.locator("#ErrorModal").waitFor({ state: "visible" });
  assert.equal(await page.locator("#ErrorModal .modal-title").innerText(), "提交失败");
  assert.match(await page.locator("#ErrorModal .modal-body").innerText(), /验证码不正确/);
  await closeModal("#ErrorModal");
  assert.equal(state.challenges, 2);
  assert.equal(await page.locator("#captchaAnswer").inputValue(), "");
  assert.equal(await page.locator("#SuccessModal").isVisible(), false);

  await page.locator("#captchaAnswer").fill("13");
  await page.getByRole("button", { name: "确认提交" }).click();
  await page.locator("#SuccessModal").waitFor({ state: "visible" });
  assert.match(await page.locator("#SuccessModal .modal-body").innerText(), /我们会尽快联系你/);
  assert.equal(state.posts.at(-1).captchaToken, "token-2");
  assert.equal(state.posts.at(-1).captchaAnswer, "13");
  assert.equal(await page.locator(".captcha-row").count(), 0);
  assert.equal(await page.locator("#captchaAnswer").count(), 0);

  assert.deepEqual(errors, []);
});
