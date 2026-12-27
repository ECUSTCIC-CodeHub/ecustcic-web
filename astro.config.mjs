import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'

const docsDevPort = Number(process.env.DOCS_DEV_PORT)

const docsPreview = {
  name: 'docs-preview',
  hooks: {
    'astro:server:start'({ address, logger }) {
      logger.info(`指南预览 http://127.0.0.1:${address.port}/tech/`)
    }
  }
}

function docsProxy(port) {
  const target = `http://127.0.0.1:${port}`
  const docsModules = new Set()
  return {
    '^/tech(?:/|\\?|$)': { target, changeOrigin: true, ws: true },
    // Astro 的开发模块从根路径加载，热更新请求则来自 Vite 客户端。
    '^/(?:@vite/|@fs/|@id/astro:scripts/|@id/.*virtual:starlight/|src/)': {
      target,
      changeOrigin: true,
      bypass(req) {
        const from = URL.parse(req.headers.referer)?.pathname
        const path = req.url.split('?')[0]
        if (path.includes('/@astrojs/starlight/') || path.includes('virtual:starlight/')) return
        if (from?.startsWith('/tech/')) {
          if (path.startsWith('/src/')) docsModules.add(path)
          return
        }
        if (from === '/@vite/client' && docsModules.has(path)) return
        return req.url
      }
    }
  }
}

export default defineConfig({
  site: 'https://www.ecustcic.com',
  output: 'static',
  outDir: './dist',
  publicDir: './public',
  integrations: [react(), docsDevPort ? docsPreview : undefined],
  redirects: {
    '/e-sports-detail': '/e-sports/detail/'
  },
  vite: {
    plugins: [tailwindcss()],
    // 保留历史 VUE_APP_ 变量名与 Vite 的 VITE_ 前缀，两者都会进入客户端产物
    envPrefix: ['VITE_', 'VUE_APP_'],
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: {
        '/api': { target: 'https://www.ecustcic.com', changeOrigin: true, ws: true },
        ...(docsDevPort ? docsProxy(docsDevPort) : {})
      }
    }
  }
})
