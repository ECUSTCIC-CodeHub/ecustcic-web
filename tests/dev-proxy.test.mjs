import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { dev } from 'astro'
import { findPort } from '../scripts/dev-port.mjs'

function request(url, options) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options)
    req.on('response', res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', chunk => { body += chunk })
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('error', reject)
    req.setTimeout(3000, () => req.destroy(new Error('开发代理请求超时')))
    req.end(options.body)
  })
}

test('开发代理保留 HTTP 方法、查询参数、正文和认证', { timeout: 45000 }, async t => {
  const received = []
  const upstream = http.createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"ret":0}')
    })
  })
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => upstream.close(resolve)))

  const server = await dev({
    root: process.cwd(),
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: await findPort(4399) },
    vite: {
      server: {
        proxy: { '/api': { target: `http://127.0.0.1:${upstream.address().port}`, changeOrigin: true } }
      }
    }
  })
  t.after(() => server.stop())

  const base = `http://127.0.0.1:${server.address.port}`
  const body = JSON.stringify({ title: '代理回归', content: '中文正文' })
  const response = await request(`${base}/api/activity/all?kind=news`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer local-test' },
    body
  })
  assert.equal(response.status, 200)
  assert.deepEqual(JSON.parse(response.body), { ret: 0 })
  assert.deepEqual(received[0], {
    method: 'POST',
    url: '/api/activity/all?kind=news',
    authorization: 'Bearer local-test',
    body
  })
})

test('联合预览在端口被抢占后仍转发指南和热更新，主站资源保持独立', { timeout: 45000 }, async t => {
  const port = await findPort(4398)
  const upstream = http.createServer((req, res) => res.end(req.url))
  await new Promise(resolve => upstream.listen(port, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => upstream.close(resolve)))

  const previous = process.env.DOCS_DEV_PORT
  process.env.DOCS_DEV_PORT = String(upstream.address().port)
  t.after(() => {
    if (previous === undefined) delete process.env.DOCS_DEV_PORT
    else process.env.DOCS_DEV_PORT = previous
  })
  const server = await dev({
    root: process.cwd(),
    logLevel: 'silent',
    server: { host: '127.0.0.1', port }
  })
  t.after(() => server.stop())
  assert.ok(server.address.port > port)

  const base = `http://127.0.0.1:${server.address.port}`
  const get = (path, from) => request(base + path, { headers: { Referer: base + from } })
  const page = '/tech/learning/ecust-courseshare/'
  const style = '/src/styles/custom.css'
  assert.equal((await get(page, '/')).body, page)
  assert.equal((await get(style, page)).body, style)
  assert.equal((await get(style + '?t=1', '/@vite/client')).body, style + '?t=1')
  assert.equal((await get('/@vite/client', page)).body, '/@vite/client')
  assert.notEqual((await get('/@vite/client', '/')).body, '/@vite/client')
  assert.notEqual((await get('/technology/', '/')).body, '/technology/')
})
