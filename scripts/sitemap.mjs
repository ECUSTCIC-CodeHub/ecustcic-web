/**
 * 生成 dist/sitemap.xml
 *
 * 可索引页面：主站公开页 + 文档站（/tech/）。后台、用户中心、AI 相关
 * 与荣誉证书页面不收录，与页面里的 noindex 保持一致。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(root, 'dist')
const siteUrl = 'https://www.ecustcic.com'
const EXCLUDE = [
  /^\/admin\//,
  /^\/user\//,
  /^\/service\/(ai-detect|ai-playground|repair|codec)/,
  /^\/publicity\/certificate\//,
  /^\/activity\//,
  /^\/e-sports-detail\//
]

function collectHtml(dir, prefix = '') {
  const routes = []
  if (!fs.existsSync(dir)) return routes
  if (fs.existsSync(path.join(dir, 'index.html'))) {
    const route = prefix === '' ? '/' : prefix + '/'
    if (!EXCLUDE.some(pattern => pattern.test(route))) routes.push(route)
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue
    routes.push(...collectHtml(path.join(dir, entry.name), `${prefix}/${entry.name}`))
  }
  return routes
}

function escapeXml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

if (!fs.existsSync(distDir)) {
  console.error('未找到 dist 目录，请先构建')
  process.exit(1)
}

const routes = Array.from(new Set(collectHtml(distDir))).sort()
const body = routes
  .map(route => `  <url>\n    <loc>${escapeXml(encodeURI(`${siteUrl}${route}`))}</loc>\n  </url>`)
  .join('\n')

fs.writeFileSync(
  path.join(distDir, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`,
  'utf-8'
)
console.log(`sitemap.xml 已生成，共 ${routes.length} 条`)
