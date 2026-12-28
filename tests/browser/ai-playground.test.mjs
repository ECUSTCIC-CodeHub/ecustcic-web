import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { dev } from 'astro'
import { findPort } from '../../scripts/dev-port.mjs'

let server
let browser
let origin

before(async () => {
  server = await dev({
    root: process.cwd(),
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: await findPort(4392) }
  })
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

function sseResponse(events) {
  return events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('')
}

test('AI 操练场恢复三栏布局并显示 SSE 事件流', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  let lastRequest = null
  const sse = sseResponse([
    { id: 'chatcmpl-test', choices: [{ index: 0, delta: { role: 'assistant', content: '你好' } }] },
    { id: 'chatcmpl-test', choices: [{ index: 0, delta: { content: '，世界' } }] },
    { id: 'chatcmpl-test', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }
  ]) + 'data: [DONE]\n\n'
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    if (url.pathname === '/api/v1/chat/completions') {
      lastRequest = request.postDataJSON()
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse })
    }
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.locator('#pg-base-url').fill(`${origin}/api/v1`)
  await page.locator('#pg-model').fill('test-model')
  await page.getByRole('button', { name: '调试', exact: true }).click()
  await page.locator('.pg-debug').waitFor()

  const [side, chat, debug] = await Promise.all(['.pg-side', '.pg-chat', '.pg-debug'].map(selector => page.locator(selector).boundingBox()))
  assert.ok(side.x + side.width < chat.x)
  assert.ok(chat.x + chat.width < debug.x)
  assert.ok(Math.abs(side.y - chat.y) < 2)
  assert.ok(Math.abs(chat.y - debug.y) < 2)
  assert.ok(debug.height > 500)

  await page.locator('#pg-chat-input').fill('你好')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.pg-assistant-text').getByText('你好，世界', { exact: true }).waitFor()
  assert.equal(lastRequest.model, 'test-model')
  assert.deepEqual(lastRequest.messages, [{ role: 'user', content: '你好' }])
  assert.equal(lastRequest.stream, true)

  await page.getByRole('tab', { name: /响应/ }).click()
  await page.getByText('SSE 数据流', { exact: true }).waitFor()
  assert.equal(await page.locator('.pg-event').count(), 4)
  await page.getByRole('button', { name: '展开全部', exact: true }).click()
  assert.equal(await page.locator('.pg-event button[aria-expanded="true"]').count(), 4)
  const eventTexts = await page.locator('.pg-event').allInnerTexts()
  assert.ok(eventTexts.some(text => text.includes('[DONE]')))
  assert.ok(eventTexts.some(text => text.includes('你好')))
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('clipboard denied')) }
    })
    Object.defineProperty(Document.prototype, 'execCommand', {
      configurable: true,
      value: () => false
    })
  })
  await page.getByRole('button', { name: '复制全部', exact: true }).click()
  await page.getByRole('button', { name: '复制失败', exact: true }).waitFor()
  await page.getByRole('button', { name: '复制全部', exact: true }).waitFor()

  const userTools = await page.locator('.pg-msg-user').getByRole('button').evaluateAll(els => els.map(el => el.getAttribute('aria-label')))
  const assistantTools = await page.locator('.pg-msg-assistant').getByRole('button').evaluateAll(els => els.map(el => el.getAttribute('aria-label')))
  assert.deepEqual(userTools, ['重试', '复制', '编辑', '删除'])
  assert.deepEqual(assistantTools, ['重试', '复制', '转为 User', '删除'])

  await page.getByRole('button', { name: '放大面板', exact: true }).click()
  await page.getByRole('dialog', { name: '调试信息' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: '调试信息' }).waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
})

test('拉取大量模型时列表保持可读并可滚动选择', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  const modelNames = Array.from({ length: 50 }, (_, index) => 'test-model-' + String(index + 1).padStart(2, '0'))
  const modelRequests = []
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/v1/models') {
      const headers = request.headers()
      modelRequests.push({
        method: request.method(),
        authorization: headers.authorization,
        apiKey: headers['x-api-key']
      })
      return route.fulfill({
        json: {
          object: 'list',
          data: [...modelNames.map(id => ({ id })), { id: ' ' + modelNames[0] + ' ' }]
        }
      })
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.locator('#pg-base-url').fill(`${origin}/api/v1`)
  await page.locator('#pg-api-key').fill('sk-model-list')
  await page.getByRole('button', { name: '拉取模型列表' }).click()
  const firstModel = page.getByRole('button', { name: modelNames[0], exact: true })
  await firstModel.waitFor()
  assert.equal(await page.getByRole('button', { name: /^test-model-\d+$/ }).count(), 50)
  const metrics = await firstModel.evaluate(element => {
    const list = element.parentElement
    return {
      height: element.getBoundingClientRect().height,
      clientHeight: list ? list.clientHeight : 0,
      scrollHeight: list ? list.scrollHeight : 0,
      overflowY: list ? getComputedStyle(list).overflowY : ''
    }
  })
  assert.ok(metrics.height >= 20)
  assert.ok(metrics.scrollHeight > metrics.clientHeight)
  assert.ok(metrics.overflowY === 'auto' || metrics.overflowY === 'scroll')
  assert.equal(await page.getByRole('group', { name: '模型列表' }).count(), 1)
  await page.getByRole('button', { name: modelNames[49], exact: true }).click()
  assert.equal(await page.locator('#pg-model').inputValue(), modelNames[49])
  assert.equal(modelRequests.length, 1)
  assert.equal(modelRequests[0].method, 'GET')
  assert.equal(modelRequests[0].authorization, 'Bearer sk-model-list')
  assert.equal(modelRequests[0].apiKey, 'sk-model-list')
})

test('拉取模型失败在模型区域显示原因并可在重试后恢复', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  let shouldFail = true
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/models') {
      if (shouldFail) {
        return route.fulfill({
          status: 401,
          json: { error: { message: '认证失败', type: 'auth_error', code: '401' } }
        })
      }
      return route.fulfill({ json: { object: 'list', data: [{ id: 'retry-model' }] } })
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.locator('#pg-base-url').fill(`${origin}/api/v1`)
  await page.locator('#pg-api-key').fill('sk-bad')
  await page.getByRole('button', { name: '拉取模型列表' }).click()
  const sideAlert = page.locator('.pg-side').getByRole('alert')
  await sideAlert.waitFor()
  assert.match(await sideAlert.innerText(), /HTTP 401/)
  assert.equal(await page.locator('.pg-chat').getByRole('alert').count(), 0)
  shouldFail = false
  await page.getByRole('button', { name: '拉取模型列表' }).click()
  await page.getByRole('button', { name: 'retry-model', exact: true }).waitFor()
  assert.equal(await sideAlert.count(), 0)
  await page.locator('#pg-base-url').fill('')
  await page.getByRole('button', { name: '拉取模型列表' }).click()
  await sideAlert.waitFor()
  assert.match(await sideAlert.innerText(), /请先填写 API Base URL/)
  assert.equal(await page.getByRole('button', { name: 'retry-model', exact: true }).count(), 0)
})

test('AI 操练场在手机端收起配置并保持单栏无横向溢出', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  t.after(() => context.close())
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  assert.equal(await page.locator('.pg-side-card').count(), 0)
  await page.getByText('尚未配置', { exact: true }).click()
  await page.locator('.pg-side-card').waitFor()
  assert.equal(await page.locator('#pg-base-url').isVisible(), true)
  const [side, chat] = await Promise.all(['.pg-side', '.pg-chat'].map(selector => page.locator(selector).boundingBox()))
  assert.ok(chat.y > side.y + side.height - 2)
  const dimensions = await page.evaluate(() => ({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth }))
  assert.ok(dimensions.scrollWidth <= dimensions.innerWidth)
})

test('AI 操练场逐段显示流式内容且停止后保留已生成部分', { timeout: 60000 }, async t => {
  const api = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.url === '/v1/chat/completions') {
      req.resume()
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        res.write('data: {"id":"stream-test","choices":[{"index":0,"delta":{"role":"assistant"}}]}\n\n')
        setTimeout(() => res.write('data: {"id":"stream-test","choices":[{"index":0,"delta":{"content":"第一段"}}]}\n\n'), 80)
        setTimeout(() => res.write('data: {"id":"stream-test","choices":[{"index":0,"delta":{"content":"第二段"}}]}\n\n'), 1500)
        setTimeout(() => {
          res.write('data: [DONE]\n\n')
          res.end()
        }, 2000)
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => api.close(resolve)))
  const apiOrigin = `http://127.0.0.1:${api.address().port}`
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  t.after(() => context.close())
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.continue()
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.locator('#pg-base-url').fill(`${apiOrigin}/v1`)
  await page.locator('#pg-model').fill('stream-model')
  await page.locator('#pg-chat-input').fill('流式测试')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('button', { name: '停止生成' }).waitFor()
  await page.locator('.pg-assistant-text').getByText('第一段', { exact: true }).waitFor()
  await page.getByRole('button', { name: '停止生成' }).click()
  await page.getByRole('button', { name: '发送', exact: true }).waitFor()
  await page.locator('.pg-assistant-text').getByText('第一段', { exact: true }).waitFor()
  assert.equal(await page.getByText('第二段', { exact: true }).count(), 0)
})

test('URL 导入只覆盖实际提供的字段并忽略空白参数', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  await context.addInitScript(() => {
    if (localStorage.getItem('ecustcic-ai-playground-v1')) return
    localStorage.setItem('ecustcic-ai-playground-v1', JSON.stringify({
      name: '本地配置',
      baseUrl: 'https://custom.example/v1',
      apiKey: 'old-key',
      model: 'local-model',
      useCustom: true,
      customTemplate: '{"model":"local-model","messages":{{messages}}}'
    }))
  })
  const requestPayloads = []
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/v1/chat/completions' && route.request().method() === 'POST') {
      requestPayloads.push(route.request().postDataJSON())
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: sseResponse([
          { id: 'import-check', choices: [{ index: 0, delta: { role: 'assistant', content: '收到' } }] }
        ]) + 'data: [DONE]\n\n'
      })
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground?key=sk-only`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  assert.equal(await page.getByText('API：', { exact: false }).count(), 0)
  await page.getByRole('button', { name: '一键导入', exact: true }).click()
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('ecustcic-ai-playground-v1')
    return raw ? JSON.parse(raw).apiKey === 'sk-only' : false
  })
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ecustcic-ai-playground-v1')))
  assert.equal(saved.baseUrl, 'https://custom.example/v1')
  assert.equal(saved.useCustom, true)
  assert.equal(saved.customTemplate, '{"model":"local-model","messages":{{messages}}}')
  assert.equal(saved.model, 'local-model')
  assert.equal(saved.apiKey, 'sk-only')
  assert.equal(saved.name, '本地配置')
  assert.equal(new URL(page.url()).searchParams.has('key'), false)

  await page.goto(`${origin}/service/ai-playground?api=${encodeURIComponent('https://standard.example/v1')}&key=sk-standard`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.getByRole('button', { name: '一键导入', exact: true }).click()
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('ecustcic-ai-playground-v1')
    return raw ? JSON.parse(raw).apiKey === 'sk-standard' : false
  })
  const standard = await page.evaluate(() => JSON.parse(localStorage.getItem('ecustcic-ai-playground-v1')))
  assert.equal(standard.baseUrl, 'https://standard.example/v1')
  assert.equal(standard.useCustom, false)
  assert.equal(standard.customTemplate, '{"model":"local-model","messages":{{messages}}}')
  assert.equal(standard.model, 'local-model')

  await page.locator('#pg-chat-input').fill('检查常规请求体')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.pg-assistant-text').getByText('收到', { exact: true }).waitFor()
  assert.equal(requestPayloads.length, 1)
  assert.equal(requestPayloads[0].messages.at(-1).content, '检查常规请求体')
  assert.ok(Object.keys(requestPayloads[0]).every(key => !key.includes('{')))

  await page.goto(`${origin}/service/ai-playground?api=%20&endpoint=${encodeURIComponent('https://fallback.example/v1')}&key=%20`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.getByRole('button', { name: '一键导入', exact: true }).click()
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('ecustcic-ai-playground-v1')
    return raw ? JSON.parse(raw).baseUrl === 'https://fallback.example/v1' : false
  })
  const fallback = await page.evaluate(() => JSON.parse(localStorage.getItem('ecustcic-ai-playground-v1')))
  assert.equal(fallback.useCustom, false)
  assert.equal(fallback.apiKey, 'sk-standard')

  await page.goto(`${origin}/service/ai-playground?api=%20&endpoint=%20&key=%20&model=%20`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  assert.equal(await page.getByRole('button', { name: '一键导入', exact: true }).count(), 0)
  const unchanged = await page.evaluate(() => JSON.parse(localStorage.getItem('ecustcic-ai-playground-v1')))
  assert.equal(unchanged.baseUrl, 'https://fallback.example/v1')
  assert.equal(unchanged.apiKey, 'sk-standard')
  assert.equal(unchanged.model, 'local-model')
})

test('聊天 Markdown 不加载远程图片并保留图片替代文本', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  const imageRequests = []
  const content = [
    '示例 ![追踪像素](https://example.invalid/pixel.png) 与 <img src="https://example.invalid/raw.png" alt="原始图片">',
    '<div style="background-image:url(https://example.invalid/bg.png)">样式块</div>',
    '<svg><image href="https://example.invalid/svg.png"></image></svg>',
    '<video poster="https://example.invalid/poster.png"></video>',
    '<audio src="https://example.invalid/audio.mp3"></audio>',
    '<form><input type="text"><button type="submit">提交</button></form>',
    '- [x] 已完成任务\n- [ ] 待办任务',
    '结束'
  ].join('\n\n')
  const sse = sseResponse([
    { id: 'img-test', choices: [{ index: 0, delta: { role: 'assistant', content } }] }
  ]) + 'data: [DONE]\n\n'
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'example.invalid') {
      imageRequests.push(url.href)
      return route.fulfill({ status: 204 })
    }
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    if (url.pathname === '/api/v1/chat/completions') {
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse })
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.locator('#pg-base-url').fill(`${origin}/api/v1`)
  await page.locator('#pg-model').fill('img-model')
  await page.locator('#pg-chat-input').fill('测试图片')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.pg-assistant-text').getByText('追踪像素', { exact: false }).waitFor()
  await page.waitForTimeout(300)
  for (const selector of ['img', 'svg', 'video', 'audio', 'form', 'input', 'button', '[style]']) {
    assert.equal(await page.locator('.pg-assistant-text ' + selector).count(), 0, selector)
  }
  const assistantText = await page.locator('.pg-assistant-text').innerText()
  assert.ok(assistantText.includes('[x] 已完成任务'))
  assert.ok(assistantText.includes('[ ] 待办任务'))
  assert.deepEqual(imageRequests, [])
})

test('采样数值输入保留中间值并在失焦后校正保存', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  t.after(() => context.close())
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  const input = page.locator('#pg-maxTokens')
  await input.fill('0')
  assert.equal(await input.inputValue(), '0')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('ecustcic-ai-playground-v1')
    return raw ? JSON.parse(raw).maxTokens === 1 : false
  })
  assert.equal(await input.inputValue(), '0')
  await input.press('Tab')
  await page.waitForFunction(() => document.getElementById('pg-maxTokens')?.value === '1')
})

test('配置保存失败后保留待保存内容并可重试', { timeout: 60000 }, async t => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  t.after(() => context.close())
  await context.addInitScript(() => {
    window.__allowPlaygroundConfigSave = false
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'ecustcic-ai-playground-v1' && !window.__allowPlaygroundConfigSave) {
        throw new DOMException('quota', 'QuotaExceededError')
      }
      return original.call(this, key, value)
    }
  })
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.fulfill({ json: { ret: 0, data: {} } })
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.locator('#pg-model').fill('重试模型')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await page.getByText(/浏览器本地存储空间不足/).waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('ecustcic-ai-playground-v1')), null)
  await page.evaluate(() => {
    window.__allowPlaygroundConfigSave = true
    window.dispatchEvent(new Event('pagehide'))
  })
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('ecustcic-ai-playground-v1')
    return raw ? JSON.parse(raw).model === '重试模型' : false
  })
  await page.getByText(/浏览器本地存储空间不足/).waitFor({ state: 'detached' })
})

test('生成过程中导入对话会取消旧请求且不回填', { timeout: 60000 }, async t => {
  const timers = new Set()
  const api = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.url === '/v1/chat/completions') {
      req.resume()
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        res.write('data: {"id":"import-test","choices":[{"index":0,"delta":{"role":"assistant"}}]}\n\n')
        const write = body => {
          if (!res.destroyed) res.write(body)
        }
        timers.add(setTimeout(() => write('data: {"id":"import-test","choices":[{"index":0,"delta":{"content":"第一段"}}]}\n\n'), 80))
        timers.add(setTimeout(() => write('data: {"id":"import-test","choices":[{"index":0,"delta":{"content":"第二段"}}]}\n\n'), 1500))
        timers.add(setTimeout(() => {
          write('data: [DONE]\n\n')
          if (!res.destroyed) res.end()
        }, 2000))
        res.on('close', () => {
          timers.forEach(timer => clearTimeout(timer))
          timers.clear()
        })
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => api.close(resolve)))
  const apiOrigin = `http://127.0.0.1:${api.address().port}`
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  t.after(() => context.close())
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { ret: 0, data: null } })
    return route.continue()
  })
  const page = await context.newPage()
  await page.goto(`${origin}/service/ai-playground`, { waitUntil: 'domcontentloaded' })
  await page.locator('.pg-shell').waitFor()
  await page.locator('#pg-base-url').fill(`${apiOrigin}/v1`)
  await page.locator('#pg-model').fill('import-model')
  await page.locator('#pg-chat-input').fill('流式测试')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('button', { name: '停止生成' }).waitFor()
  await page.locator('.pg-assistant-text').getByText('第一段', { exact: true }).waitFor()
  await page.locator('input[type=file]').setInputFiles({
    name: 'import.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ messages: [{ role: 'user', content: '导入后的消息' }] }))
  })
  await page.locator('.pg-msg-user').getByText('导入后的消息', { exact: true }).waitFor()
  await page.getByRole('button', { name: '发送', exact: true }).waitFor()
  await page.waitForTimeout(1800)
  assert.equal(await page.locator('.pg-assistant-text').count(), 0)
  assert.equal(await page.getByText('第一段', { exact: true }).count(), 0)
})
