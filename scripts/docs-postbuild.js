/**
 * VitePress 构建后处理脚本
 *
 * VitePress 的目录式页面只生成 /foo/index.html，历史链接 /foo.html 会 404。
 *
 * 此脚本：
 * 1. 为每个 subdir/index.html 创建对应的 subdir.html 副本
 * 2. 把顶部 logo 与"返回主站"的 href 从文档站根改回主站根，并加 target 让 SPA 路由不接管点击
 * 3. 将构建产物同步到 public/tech/
 */

const fs = require('fs');
const path = require('path');
const { base } = require('./site-config');

const distDir = path.resolve(__dirname, '..', 'dist', 'tech');
const publicDir = path.resolve(__dirname, '..', 'public', 'tech');

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// VitePress 会给以 / 开头的站内链接补上 base，只有这两个入口需要回到主站根
const logoPattern = new RegExp(`(<a class="title" href=")${escapeRegExp(base)}"`, 'g');
const navPattern = new RegExp(
  `(<a class="VPLink link VPNavBarMenuLink)( active)?" href="${escapeRegExp(base)}"`,
  'g'
);

// Step 1: 为目录式 index.html 创建 .html 副本
function createHtmlAliases(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const subDir = path.join(dir, entry.name);
      const indexPath = path.join(subDir, 'index.html');
      const aliasPath = path.join(dir, `${entry.name}.html`);

      if (fs.existsSync(indexPath) && !fs.existsSync(aliasPath)) {
        fs.copyFileSync(indexPath, aliasPath);
        console.log(`Created: ${path.relative(distDir, aliasPath)}`);
      }

      // 递归处理子目录
      createHtmlAliases(subDir);
    }
  }
}

// Step 2: 修复指向主站的链接
function fixHomeLinks(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      fixHomeLinks(fullPath);
    } else if (entry.name.endsWith('.html')) {
      const content = fs.readFileSync(fullPath, 'utf-8');

      // 首页上"返回主站"还会带上 active 类，一并去掉，避免被当成当前页高亮
      const output = content
        .replace(logoPattern, '$1/" target="_self"')
        .replace(navPattern, '$1" href="/"');

      if (output !== content) {
        fs.writeFileSync(fullPath, output, 'utf-8');
        console.log(`Fixed home link: ${path.relative(distDir, fullPath)}`);
      }
    }
  }
}

// Step 3: 同步到 public/tech/
function syncToPublic() {
  if (fs.existsSync(publicDir)) {
    fs.rmSync(publicDir, { recursive: true, force: true });
  }
  copyDir(distDir, publicDir);
  console.log(`Synced to public/tech/`);
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// 执行
console.log('=== VitePress docs post-build ===');
createHtmlAliases(distDir);
fixHomeLinks(distDir);
syncToPublic();
console.log('=== Done ===');