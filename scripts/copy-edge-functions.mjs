// 构建后处理：把 edge-functions/ 与 cloud-functions/ 复制到 dist/
// 仅用于手动 `npm run build` + 部署 ./dist；CI 用 `npm run build:edge`，
// 由 EdgeOne CLI 从仓库根目录打包函数，不经过这里。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

function copyDir(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true })
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name)
    const dest = path.join(destDir, entry.name)
    if (entry.isDirectory()) copyDir(src, dest)
    else fs.copyFileSync(src, dest)
  }
}

let copied = false
for (const dir of ['edge-functions', 'cloud-functions']) {
  const src = path.join(root, dir)
  if (!fs.existsSync(src)) continue
  copyDir(src, path.join(root, 'dist', dir))
  console.log(`Copied ${dir}/ to dist/${dir}/`)
  copied = true
}

if (copied) {
  // 平台按 dist/package.json 安装函数依赖，只会用到 pages-blob 这一个包。
  // 不能把根 package.json 原样带进去，否则平台会尝试执行其中的构建脚本。
  const minimal = {
    dependencies: {
      '@edgeone/pages-blob': pkg.dependencies['@edgeone/pages-blob'] || '^0.0.19'
    }
  }
  fs.writeFileSync(path.join(root, 'dist', 'package.json'), JSON.stringify(minimal, null, 2))
  console.log('Rewrote dist/package.json to minimal dependencies-only form.')
}
