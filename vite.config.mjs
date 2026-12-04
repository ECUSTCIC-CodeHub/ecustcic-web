import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const docsDir = fileURLToPath(new URL('./public/tech', import.meta.url))

/**
 * 文档站产物在 public/tech/，而 Vite 的 HTML 回退只按项目根目录查找文件，
 * 于是 /tech/ 与 /tech/<板块>/ 这类目录式地址会落到主站入口 index.html。
 * 这里在回退之前把它们补成真实文件名，让主站开发服务器也能直接看文档。
 */
function docsHtmlFallback () {
  return {
    name: 'docs-html-fallback',
    apply: 'serve',
    configureServer (server) {
      server.middlewares.use((req, _res, next) => {
        const [pathname, search] = (req.url ?? '').split('?')
        // 只处理 /tech/ 下的页面地址，带扩展名的静态资源交给 public 目录
        if (!pathname.startsWith('/tech/') || pathname.endsWith('.html')) return next()
        if (/\.[^/]+$/.test(pathname)) return next()

        const candidates = pathname.endsWith('/')
          ? [`${pathname}index.html`]
          : [`${pathname}.html`, `${pathname}/index.html`]
        const hit = candidates.find(candidate =>
          fs.existsSync(path.join(docsDir, candidate.slice('/tech'.length)))
        )

        if (hit) req.url = search ? `${hit}?${search}` : hit
        next()
      })
    }
  }
}

export default defineConfig({
  plugins: [vue(), docsHtmlFallback()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  envPrefix: ['VITE_', 'VUE_APP_'],
  define: {
    __BUILD_TIME__: JSON.stringify(new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric'
    }).format(new Date()))
  },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'https://www.ecustcic.com', changeOrigin: true, ws: true } }
  },
  build: { sourcemap: false, target: 'es2020' }
})