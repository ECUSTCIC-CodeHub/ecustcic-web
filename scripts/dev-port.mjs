import { once } from 'node:events'
import { createServer } from 'node:net'

export async function findPort(start, reserved) {
  for (let port = start; port <= 65535; port++) {
    if (port === reserved) continue
    const probe = createServer()
    try {
      probe.listen(port, '127.0.0.1')
      await once(probe, 'listening')
      await new Promise(resolve => probe.close(resolve))
      return port
    } catch (error) {
      if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error
    }
  }
  throw new Error(`从 ${start} 开始未找到可用端口，请用 --port 指定其他起始端口`)
}
