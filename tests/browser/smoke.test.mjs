import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { dev } from 'astro'
import { findPort } from '../../scripts/dev-port.mjs'

let server
let browser
let origin

before(async () => {
  server = await dev({ root: process.cwd(), logLevel: 'silent', server: { host: '127.0.0.1', port: await findPort(4391) } })
  origin = `http://127.0.0.1:${server.address.port}`
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
  })
})

after(async () => {
  await browser?.close()
  await server?.stop()
})

async function open(t, path, activities = []) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  t.after(() => context.close())
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    if (url.pathname === '/api/activity/all') {
      const items = url.searchParams.get('kind') === 'activity' ? activities : []
      return route.fulfill({ json: { ret: 0, data: { activities: items, total: items.length } } })
    }
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${origin}${path}`, { waitUntil: 'networkidle' })
  return { page, errors }
}

test('首页首屏与导航高亮，无运行时错误', { timeout: 60000 }, async t => {
  const { page, errors } = await open(t, '/')
  assert.match(await page.locator('main h1').innerText(), /华东理工大学/)
  await page.goto(`${origin}/about`, { waitUntil: 'networkidle' })
  const active = await page.locator('nav[aria-label="主导航"] a[aria-current], nav[aria-label="主导航"] a').evaluateAll(links =>
    links.filter(link => link.className.includes('bg-[var(--color-brand-soft)]')).map(link => link.textContent)
  )
  assert.deepEqual(active, ['关于'])
  assert.deepEqual(errors, [])
})

test('组宣页在手机和桌面上为荣誉证书保留一致的板块间距', { timeout: 60000 }, async t => {
  const activity = { id: 1, title: '校园开放日活动回顾', date: '2026-09-01' }
  for (const items of [[], [activity]]) {
    const { page, errors } = await open(t, '/publicity', items)
    await page.getByText(items.length ? activity.title : '暂无活动记录。').waitFor()
    const section = name => page.locator('main section').filter({ has: page.getByRole('heading', { name, exact: true }) })
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      const [review, certificate, contact] = await Promise.all(
        ['活动回顾', '荣誉证书', '加入我们'].map(name => section(name).boundingBox())
      )
      assert.equal(certificate.y - (review.y + review.height), 40)
      assert.equal(contact.y - (certificate.y + certificate.height), 40)
    }
    assert.deepEqual(errors, [])
  }
})

test('编解码工具按 URL 参数切换工具', { timeout: 60000 }, async t => {
  const { page, errors } = await open(t, '/service/codec?tool=url')
  const heading = await page.locator('section h2').first().innerText()
  assert.equal(heading, 'URL 编码 / 解码')
  await page.locator('textarea').first().fill('中文 & 空格')
  const result = await page.locator('pre').first().innerText()
  assert.equal(result, encodeURIComponent('中文 & 空格'))
  assert.deepEqual(errors, [])
})

test('报修表单校验与提交', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  t.after(() => context.close())
  const posted = []
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    if (url.pathname === '/api/repair/challenge') {
      return route.fulfill({ json: { ret: 0, data: { token: 'captcha-token', question: '7 + 6 = ?', expiresIn: 300 } } })
    }
    if (url.pathname === '/api/repair/new') {
      posted.push(request.postDataJSON())
      return route.fulfill({ json: { ret: 0, data: { id: 1001, createdAt: '2026-12-07T02:00:00.000Z' } } })
    }
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/repair`, { waitUntil: 'networkidle' })
  await page.locator('button[type=submit]').click()
  await page.getByText('请填写姓名').waitFor()
  await page.getByLabel('姓名').fill('张三')
  await page.getByLabel('学工号').fill('12345678')
  await page.getByLabel('问题描述').fill('电脑无法开机')
  await page.getByLabel('手机号').fill('13812345678')
  await page.locator('button[type=submit]').click()
  await page.getByText('报修已提交').waitFor()
  assert.equal(posted.length, 1)
  assert.equal(posted[0].studentNumber, '12345678')
})
