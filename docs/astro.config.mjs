import { defineConfig } from 'astro/config'
import { unified } from '@astrojs/markdown-remark'
import starlight from '@astrojs/starlight'
import { remarkAlert } from 'remark-github-blockquote-alert'

export default defineConfig({
  site: 'https://www.ecustcic.com',
  base: '/tech',
  outDir: '../public/tech',
  trailingSlash: 'always',
  build: { format: 'directory' },
  markdown: { processor: unified({ remarkPlugins: [remarkAlert] }) },
  integrations: [
    starlight({
      title: 'CIC 指南',
      description: '华理计算机信息交流协会资料库',
      favicon: '/favicon.ico',
      logo: { src: './public/logo-cic.png', alt: '返回 ECUST-CIC 主站首页', replacesTitle: true },
      routeMiddleware: './src/starlightRouteData.ts',
      defaultLocale: 'root',
      locales: {
        root: { label: '简体中文', lang: 'zh-CN' }
      },
      social: [],
      components: {
        SocialIcons: './src/components/BackToMain.astro'
      },
      customCss: ['./src/styles/custom.css'],
      sidebar: [
        {
          label: '学习资源',
          items: [
            { label: '课程攻略共享计划', slug: 'learning/ecust-courseshare' },
            { label: '图书数据库的使用', slug: 'learning/library' },
            { label: '免费大模型 API 网关', slug: 'learning/ai' },
            { label: 'NIC 域名分发系统', slug: 'learning/nic' },
            { label: 'Dev Voyage 开发技能教程', slug: 'learning/dev-voyage' }
          ]
        },
        {
          label: '网络信息服务 FAQ',
          items: [
            { label: '搬迁徐汇校区网络问题', slug: 'faq/xuhuinetwork' },
            { label: '校园网连接问题解决方案', slug: 'faq/campus_network_connection' }
          ]
        },
        {
          label: '开发教程',
          items: [{ label: '游戏开发路径指南', slug: 'dev/ecustmakerturtorial' }]
        },
        {
          label: '站点维护指南',
          items: [{ label: '本站维护快速入门指南', slug: 'maintenance/quickstart' }]
        }
      ]
    })
  ]
})
