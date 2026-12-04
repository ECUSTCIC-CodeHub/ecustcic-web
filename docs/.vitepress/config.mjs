import { createRequire } from 'node:module'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitepress'

const require = createRequire(import.meta.url)
const { siteUrl, base } = require('../../scripts/site-config.js')

const outDir = fileURLToPath(new URL('../../dist/tech', import.meta.url))

// 目录式页面沿用 /dir/ 地址，其余页面保留 .html 后缀，与 VuePress 1 时期的历史链接一致
function resolvePageUrl (relativePath) {
  if (/(^|\/)404\.md$/.test(relativePath)) return null
  const suffix = relativePath
    .replace(/(^|\/)index\.md$/, '$1')
    .replace(/\.md$/, '.html')
  return `${siteUrl}${base}${suffix}`
}

export default defineConfig({
  lang: 'zh-CN',
  title: 'CIC 指南',
  description: '华理计算机信息交流协会资料库',
  base,
  outDir,
  cleanUrls: false,
  lastUpdated: true,
  // 主站与文档站共用 scripts/gen-sitemap.js 生成的 dist/sitemap.xml
  sitemap: false,
  head: [['link', { rel: 'icon', href: `${base}favicon.ico` }]],
  markdown: {
    lineNumbers: true
  },

  themeConfig: {
    logo: '/logo-cic.png',
    siteTitle: false,
    nav: [
      { text: '返回主站', link: '/', target: '_self' }
    ],

    sidebar: [
      {
        text: '学习资源',
        link: '/learning/',
        collapsed: false,
        items: [
          { text: '华东理工大学课程攻略共享计划', link: '/learning/ecust-CourseShare/' },
          { text: '图书数据库的使用', link: '/learning/library/' },
          { text: '免费大模型 API 网关', link: '/learning/ai/' },
          { text: 'NIC 域名分发系统', link: '/learning/nic/' },
          { text: 'Dev Voyage 开发技能教程', link: '/learning/dev-voyage/' }
        ]
      },
      {
        text: '网络信息服务FAQ',
        link: '/faq/',
        collapsed: false,
        items: [
          { text: '搬迁徐汇校区网络问题', link: '/faq/xuhuinetwork' },
          { text: '校园网连接问题解决方案', link: '/faq/campus_network_connection' }
        ]
      },
      {
        text: '开发教程',
        link: '/dev/',
        collapsed: false,
        items: [
          { text: '游戏开发路径指南', link: '/dev/EcustMakerTurtorial/' }
        ]
      },
      {
        text: '站点维护指南',
        link: '/maintenance/',
        collapsed: false,
        items: [
          { text: '本站维护快速入门指南', link: '/maintenance/quickstart/' }
        ]
      }
    ],

    outline: { label: '本页目录', level: [2, 3] },
    docFooter: { prev: '上一篇', next: '下一篇' },
    lastUpdated: { text: '最后更新' },
    returnToTopLabel: '回到顶部',
    sidebarMenuLabel: '目录',
    darkModeSwitchLabel: '主题',
    langMenuLabel: '语言',

    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
          modal: {
            noResultsText: '未找到相关结果',
            resetButtonTitle: '清除查询条件',
            footer: {
              selectText: '选择',
              navigateText: '切换',
              closeText: '关闭'
            }
          }
        }
      }
    }
  },

  // 文档站与主站同域，逐页补 canonical，主域名统一为 www.ecustcic.com。
  // 写进 frontmatter.head 而不是 transformHead：后者只在构建时生效，客户端切换路由后 canonical 会停留在旧页面
  transformPageData (pageData) {
    const href = resolvePageUrl(pageData.relativePath)
    if (!href) return
    const head = pageData.frontmatter.head ?? []
    if (!head.some(entry => entry[0] === 'link' && entry[1]?.rel === 'canonical')) {
      head.push(['link', { rel: 'canonical', href }])
    }
    pageData.frontmatter.head = head
  },

  // 与主站一致绑定回环地址，默认端口避开主站开发的 5173
  vite: {
    server: { host: '127.0.0.1', port: 8081 }
  }
})