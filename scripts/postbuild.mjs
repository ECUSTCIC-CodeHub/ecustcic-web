/**
 * 完整构建后处理
 *
 * 1. 为文档站的目录页补 .html 别名（旧链接 /tech/xxx.html 仍在使用）
 * 2. 把 public/tech/ 同步进 dist/tech/
 * 3. 生成 dist/sitemap.xml
 * 4. 生成 dist/sitemap.xml
 * 5. `--with-functions` 时把 edge/cloud functions 一起复制进 dist，供手动部署
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicTech = path.join(root, 'public', 'tech')
const distDir = path.join(root, 'dist')
const distTech = path.join(distDir, 'tech')

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyDir(s, d)
    else fs.copyFileSync(s, d)
  }
}

function collectDirs(dir) {
  const dirs = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (entry.name === '_astro' || entry.name === 'pagefind') continue
    const full = path.join(dir, entry.name)
    dirs.push(full)
    dirs.push(...collectDirs(full))
  }
  return dirs
}

if (!fs.existsSync(path.join(publicTech, 'index.html'))) {
  console.error('未找到 public/tech/index.html，请先执行文档构建')
  process.exit(1)
}

let aliases = 0
for (const dir of collectDirs(publicTech)) {
  const index = path.join(dir, 'index.html')
  if (!fs.existsSync(index)) continue
  const alias = path.join(path.dirname(dir), `${path.basename(dir)}.html`)
  if (fs.existsSync(alias)) continue
  fs.writeFileSync(alias, fs.readFileSync(index, 'utf8'))
  aliases += 1
}
console.log(`docs aliases: ${aliases}`)

copyDir(publicTech, distTech)
console.log('Synced public/tech/ into dist/tech/')

await import('./sitemap.mjs')

if (process.argv.includes('--with-functions')) {
  await import('./copy-edge-functions.mjs')
}
