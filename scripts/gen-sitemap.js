/**
 * 生成 dist/sitemap.xml
 *
 * 主站可索引路由按固定清单维护，增删路由时需与 src/router.js 同步；
 * 后台、签到、OCR、AI 操练场、维修单等工具页不收录。
 * 文档站的路由在构建完成后扫描 dist/tech/ 下的产物得出。
 */

const fs = require('fs')
const path = require('path')
const { siteUrl, base } = require('./site-config')

const distDir = path.resolve(__dirname, '..', 'dist')
const docsDir = path.join(distDir, 'tech')

const mainRoutes = [
  '/',
  '/activities',
  '/news',
  '/about',
  '/service',
  '/service/support',
  '/publicity',
  '/e-sports',
  '/e-sports/detail'
]

function collectDocsRoutes (dir, routePath) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const files = entries.filter(entry => entry.isFile()).map(entry => entry.name)
  const dirs = entries.filter(entry => entry.isDirectory() && entry.name !== 'assets')
  const routes = []

  if (files.includes('index.html')) {
    routes.push(routePath)
  }

  files
    .filter(name => name.endsWith('.html') && name !== 'index.html' && name !== '404.html')
    .forEach(name => {
      const aliasTarget = path.join(dir, name.replace(/\.html$/, ''), 'index.html')
      if (!fs.existsSync(aliasTarget)) {
        routes.push(`${routePath}${name}`)
      }
    })

  dirs.forEach(entry => {
    routes.push(...collectDocsRoutes(path.join(dir, entry.name), `${routePath}${entry.name}/`))
  })

  return routes
}

function escapeXml (value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

if (!fs.existsSync(path.join(docsDir, 'index.html'))) {
  console.error('未找到 dist/tech/index.html，请先完整构建文档站')
  process.exit(1)
}

const docsRoutes = collectDocsRoutes(docsDir, base)
if (docsRoutes.length === 0) {
  console.error('未扫描到任何文档站页面')
  process.exit(1)
}

const routes = [...mainRoutes, ...docsRoutes].sort()
const body = routes
  .map(route => `  <url>\n    <loc>${escapeXml(encodeURI(`${siteUrl}${route}`))}</loc>\n  </url>`)
  .join('\n')
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`

fs.writeFileSync(path.join(distDir, 'sitemap.xml'), xml, 'utf-8')
console.log(`sitemap.xml 已生成，共 ${routes.length} 条`)