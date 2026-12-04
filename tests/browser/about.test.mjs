import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import config from '../../vite.config.mjs';

let server;
let browser;
let origin;

before(async () => {
  server = await createServer({
    ...config,
    configFile: false,
    envFile: false,
    logLevel: 'silent',
    server: { ...config.server, host: '127.0.0.1', port: 0, proxy: {}, hmr: false }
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
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } });
    if (url.pathname === '/api/activity/all') return route.fulfill({ json: { ret: 0, data: { activities: [] } } });
    if (request.resourceType() === 'script') return route.fulfill({ contentType: 'application/javascript', body: '' });
    return route.fulfill({ json: { items: [] } });
  });
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.text().startsWith('[Vue warn]')) errors.push(message.text());
  });
  return { page, errors };
}

async function waitForParticles(page) {
  await page.waitForFunction(() => {
    const vm = document.querySelector('.particle-background')?.__vueParentComponent?.proxy;
    return vm?.particleContainer?.particles.count > 0;
  });
}

async function particleState(page) {
  return page.evaluate(() => {
    const container = document.querySelector('.particle-background').__vueParentComponent.proxy.particleContainer;
    return {
      fill: container.particles.get(0).getFillColor(),
      linksColor: container.actualOptions.particles.links.color.value,
      count: container.particles.count,
      size: container.canvas.size,
      dpr: container.retina.pixelRatio,
      opacity: container.particles.get(0).opacity.value,
      display: getComputedStyle(container.canvas.domElement).display
    };
  });
}

async function stableHeights(page) {
  const samples = await page.evaluate(async () => {
    const values = [];
    for (let index = 0; index < 5; index++) {
      await new Promise(resolve => setTimeout(resolve, 700));
      values.push({
        hero: document.querySelector('#hero').getBoundingClientRect().height,
        canvas: document.querySelector('#hero canvas').getBoundingClientRect().height,
        document: document.documentElement.scrollHeight
      });
    }
    return values;
  });
  for (const sample of samples) assert.deepEqual(sample, samples[0], '画布动画不能持续撑高页面');
  assert.equal(samples[0].canvas, samples[0].hero, '画布应贴合首屏，不能额外产生行内基线空隙');
  return samples[0];
}

for (const deviceScaleFactor of [1, 2]) {
  test(`关于页在 ${deviceScaleFactor} 倍像素密度下保持蓝色球棍、原粒子密度和稳定高度`, { timeout: 30000 }, async t => {
    const { page, errors } = await createPage(t, { viewport: { width: 1365, height: 768 }, deviceScaleFactor });
    await page.goto(`${origin}/about`);
    await waitForParticles(page);
    const state = await particleState(page);
    assert.equal(state.linksColor, '#7fafec');
    assert.ok(Math.abs(state.fill.h - 213.57798) < 0.001, '实际粒子填色应为 #7fafec，而非引擎默认白色');
    assert.ok(Math.abs(state.fill.s - 74.14966) < 0.001);
    assert.ok(Math.abs(state.fill.l - 71.17647) < 0.001);
    assert.equal(state.opacity, 0.7);
    assert.equal(state.display, 'block');
    assert.equal(state.count, Math.round(80 * state.size.width * state.size.height / (800000 * state.dpr ** 2)));
    assert.equal((await stableHeights(page)).hero, 768);
    await page.getByRole('button', { name: /了解我们/ }).click();
    await page.waitForFunction(() => Math.abs(window.scrollY - document.querySelector('#history').offsetTop) < 2);
    await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/activities'));
    await page.waitForURL('**/activities');
    assert.equal(await page.locator('.fp-section').count(), 0);
    assert.equal(await page.locator('.footer').isVisible(), true);
    await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/about'));
    await waitForParticles(page);
    assert.equal(await page.locator('#hero canvas').count(), 1);
    assert.equal((await stableHeights(page)).hero, 768);
    assert.deepEqual(errors, []);
  });
}

test('关于页在移动视口和窗口调整后不再持续扩高', { timeout: 30000 }, async t => {
  const { page, errors } = await createPage(t, { viewport: { width: 390, height: 844 } });
  await page.goto(`${origin}/about`);
  await waitForParticles(page);
  await stableHeights(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(() => document.querySelector('#hero').getBoundingClientRect().height === 720);
  assert.equal((await stableHeights(page)).hero, 720);
  assert.deepEqual(errors, []);
});
