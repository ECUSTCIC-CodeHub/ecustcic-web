import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  site: 'https://www.ecustcic.com',
  output: 'static',
  outDir: './dist',
  publicDir: './public',
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: {
        '/api': { target: 'https://www.ecustcic.com', changeOrigin: true, ws: true }
      }
    }
  }
})
