import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import { createServer } from 'vite';
import config from '../vite.config.mjs';

function request(url, options) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options);
    req.on('response', res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve({ status: res.statusCode });
    });
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('开发代理请求超时')));
    req.end(options.body);
  });
}

test('开发代理保留 HTTP 方法、查询参数、正文和认证，并转发签到 WebSocket 握手', { timeout: 10000 }, async t => {
  const received = [];
  const sockets = new Set();
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ret":0}');
    });
  });
  upstream.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  upstream.on('upgrade', (req, socket) => {
    received.push({ method: req.method, url: req.url, upgrade: req.headers.upgrade });
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    sockets.forEach(socket => socket.destroy());
    await new Promise(resolve => upstream.close(resolve));
  });

  const vite = await createServer({
    ...config,
    configFile: false,
    envFile: false,
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: {
      ...config.server,
      host: '127.0.0.1',
      port: 0,
      proxy: { '/api': { ...config.server.proxy['/api'], target: `http://127.0.0.1:${upstream.address().port}` } }
    }
  });
  t.after(() => vite.close());
  await vite.listen();
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const body = JSON.stringify({ title: '代理回归', content: '中文正文' });
  const httpResponse = await request(`${base}/api/activity/all?kind=news`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer local-test' }, body
  });
  assert.equal(httpResponse.status, 200);
  assert.deepEqual(JSON.parse(httpResponse.body), { ret: 0 });
  assert.deepEqual(received[0], { method: 'POST', url: '/api/activity/all?kind=news', authorization: 'Bearer local-test', body });

  const websocketResponse = await request(`${base}/api/others/sign/websocket`, {
    headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' }
  });
  assert.equal(websocketResponse.status, 101);
  assert.deepEqual(received[1], { method: 'GET', url: '/api/others/sign/websocket', upgrade: 'websocket' });
});
