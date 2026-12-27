import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { findPort } from './dev-port.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const astroBin = fileURLToPath(new URL('../node_modules/astro/bin/astro.mjs', import.meta.url))
const host = '127.0.0.1'

function readPort(args, fallback) {
  const index = args.findIndex(arg => arg === '--port' || arg.startsWith('--port='))
  let value
  if (index >= 0) {
    const [option, next] = args.splice(index, args[index] === '--port' ? 2 : 1)
    value = option === '--port' ? next : option.slice('--port='.length)
  } else if (/^\d+$/.test(args[0])) {
    value = args.shift()
  } else {
    return fallback
  }
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error('端口必须是 1 到 65535 之间的整数')
  }
  return Number(value)
}

async function main() {
  const [mode, ...args] = process.argv.slice(2)
  if (!['--main', '--docs', '--all'].includes(mode)) {
    throw new Error('用法：node scripts/dev-local.mjs --main|--docs|--all')
  }
  const startPort = readPort(args, mode === '--docs' ? 8081 : 5173)
  const env = { ...process.env }
  let docs
  if (mode === '--all') {
    const { dev } = await import('astro')
    const preferredPort = await findPort(startPort)
    docs = await dev({
      root: fileURLToPath(new URL('../docs/', import.meta.url)),
      server: { host, port: await findPort(8081, preferredPort) },
      vite: { server: { hmr: { path: '/tech/hmr' } } },
      logLevel: 'warn'
    })
    env.DOCS_DEV_PORT = String(docs.address.port)
  }

  try {
    const port = await findPort(startPort, docs?.address.port)
    const cli = ['dev', '--host', host, '--port', String(port), ...args]
    if (mode === '--docs') cli.push('--root', 'docs')
    const child = spawn(process.execPath, [astroBin, ...cli], {
      cwd: root, env, stdio: docs ? ['ignore', 'inherit', 'inherit'] : 'inherit'
    })
    const stop = () => child.kill()
    process.once('exit', stop)
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const [code, signal] = await once(child, 'exit')
    process.off('exit', stop)
    process.exitCode = code ?? (signal === 'SIGINT' || child.killed ? 0 : 1)
  } finally {
    await docs?.stop()
  }
}

main().catch(error => {
  console.error(error.message)
  process.exit(1)
})
