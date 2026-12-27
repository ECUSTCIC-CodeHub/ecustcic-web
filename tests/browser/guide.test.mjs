import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { dev } from 'astro'
import { findPort } from '../../scripts/dev-port.mjs'

test('指南目录能进入课程攻略，标题、徽章和提示块在宽屏和窄屏下均正常', { timeout: 60000 }, async t => {
  const server = await dev({ root: 'docs', logLevel: 'silent', server: { host: '127.0.0.1', port: await findPort(4392) } })
  t.after(() => server.stop())
  const origin = `http://127.0.0.1:${server.address.port}`
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    if (url.hostname === 'img.shields.io') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="20"/>' })
    }
    return route.abort()
  })

  await page.goto(origin + '/tech/')
  const logo = page.getByRole('link', { name: /返回 ECUST-CIC 主站首页/ })
  assert.equal(await logo.getAttribute('href'), '/')
  assert.equal(await page.title(), 'CIC 指南')
  assert.deepEqual(await page.locator('main h1').allTextContents(), ['CIC 指南'])
  assert.ok((await page.locator('.site-title span').boundingBox()).width <= 1)
  await page.locator('.sl-markdown-content').getByText('学习资源', { exact: true }).click()
  await page.locator('.sl-markdown-content').getByText('查看课程攻略 →').click()
  await page.waitForURL(origin + '/tech/learning/ecust-courseshare/')
  assert.equal(await logo.getAttribute('href'), '/')
  assert.deepEqual(await page.locator('main h1').allTextContents(), ['华东理工大学课程攻略共享计划'])
  await page.getByAltText('ECUST-CourseShare').evaluate(img => img.decode())
  assert.deepEqual(await page.locator('.markdown-alert-title').allInnerTexts(), ['Note', 'Note', 'Important'])
  assert.equal(await page.locator('.pagination-links .link-title').first().evaluate(el => getComputedStyle(el).fontSize), '16px')

  await page.locator('.project-badges img').last().waitFor({ state: 'visible' })
  assert.equal(await page.locator('.project-badges span').count(), 0)
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const titleSize = await page.locator('main h1').evaluate(el => getComputedStyle(el).fontSize)
    assert.equal(titleSize, width === 1440 ? '32px' : '24px')
    const tops = await page.locator('.project-badges img').evaluateAll(images => images.map(img => img.getBoundingClientRect().top))
    assert.equal(tops.length, 3)
    assert.equal(new Set(tops).size, 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }

  await page.route('https://img.shields.io/**', route => route.abort())
  await page.reload()
  const badges = page.locator('.project-badges a')
  assert.deepEqual(await badges.allInnerTexts(), ['星标', '贡献者', '仓库大小'])
  assert.equal(await page.locator('.project-badges img:visible').count(), 0)
  assert.equal(new Set(await badges.evaluateAll(links => links.map(link => link.offsetTop))).size, 1)
})
