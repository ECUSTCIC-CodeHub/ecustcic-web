import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  site: 'https://www.ecustcic.com',
  output: 'static',
  outDir: './dist',
  publicDir: './public',
  integrations: [react()],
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
        '/api': { target: 'https://www.ecustcic.com', changeOrigin: true, ws: true }
      }
    }
  }
})
