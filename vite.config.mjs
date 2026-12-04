import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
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
