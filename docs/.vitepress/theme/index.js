import DefaultTheme from 'vitepress/theme'
import './style.css'

const base = import.meta.env.BASE_URL

// 顶部 logo 与"返回主站"要回到主站根目录，而 VitePress 会把以 / 开头的站内链接统一补上 base。
// scripts/docs-postbuild.js 已改写构建产物，浏览器接管后 Vue 会按原始配置重新渲染覆盖，这里再还原一次；
// 同时补 target="_self"：VitePress 的路由只接管不带 target 的链接，否则点击会被 SPA 路由留在文档站内。
function restoreMainSiteLinks () {
  document.querySelectorAll('a.title, a.VPNavBarMenuLink').forEach(el => {
    if (el.getAttribute('href') === base) el.setAttribute('href', '/')
    if (!el.hasAttribute('target')) el.setAttribute('target', '_self')
  })
}

export default {
  extends: DefaultTheme,
  enhanceApp () {
    if (typeof window === 'undefined') return
    restoreMainSiteLinks()
    new MutationObserver(restoreMainSiteLinks).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['href']
    })
  }
}
