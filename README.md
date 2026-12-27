# ECUSTCIC 官方网站

华东理工大学计算机信息交流协会（ECUSTCIC）的官方网站，提供协会介绍、活动公告、电竞赛事、交流群和在线工具。

**线上地址**：<https://www.ecustcic.com>　**指南文档**：<https://www.ecustcic.com/tech/>

## 技术栈

| 部分 | 实现 |
|---|---|
| 站点框架 | Astro 6（静态输出） |
| 交互组件 | React 19 + TypeScript |
| 样式 | Tailwind CSS 4 + 一套 CSS 变量（`src/styles/global.css`） |
| 指南文档 | Starlight（内容集合在 `docs/src/content/docs/`，输出到 `/tech/`） |
| 图标 | lucide-react；内容正文用 marked + DOMPurify 渲染 |
| 后端 | EdgeOne Pages Functions（`cloud-functions/` 与 `edge-functions/`），未做改动 |

## 目录结构

```text
├── astro.config.mjs          # 主站 Astro 配置（React、Tailwind、开发代理）
├── src/
│   ├── layouts/Base.astro    # 全站 HTML 外壳
│   ├── components/           # React 交互组件与 Astro 展示组件
│   ├── pages/                # 路由，一个文件对应一个地址
│   ├── lib/api/              # 内容、报修、存储、AI 等前端调用封装
│   ├── lib/utils/            # 编解码、表单校验、剪贴板、Markdown
│   ├── lib/data/             # 电竞、交流群等静态数据
│   └── styles/global.css     # 设计变量与基础样式
├── docs/
│   ├── astro.config.mjs      # Starlight 配置（/tech/ 基路径）
│   └── src/content/docs/     # 指南文档源文件
├── scripts/                  # 构建后处理（别名页面、sitemap、函数拷贝）
├── cloud-functions/          # Node.js：OAuth、图片、存储管理、AI 检测
├── edge-functions/           # V8：活动与快讯、报修（KV）
├── public/                   # 静态资源
├── edgeone.json              # 平台构建命令、输出目录与 SPA 回退
└── API.md                    # 调用契约、认证、代理与环境变量
```

## 开发

要求 Node.js `>=22.12.0`。在仓库根目录执行：

```sh
npm ci
npm run dev:all  # 同时预览主站和指南
```

默认访问 [主站](http://127.0.0.1:5173/) 和 [指南](http://127.0.0.1:5173/tech/)。遇到端口占用或系统拒绝监听时会自动换端口，以终端输出为准。运行 `npm run dev:all -- --port 8088` 可指定起始端口。

`/api` 请求由开发服务器代理到 `https://www.ecustcic.com`，联调写操作会打到线上，注意。

## 常用命令

| 命令 | 说明 |
|---|---|
| `npm run dev` | 单独启动主站，从 5173 开始选择端口 |
| `npm run docs:dev` | 单独启动指南，从 8081 开始选择端口 |
| `npm run dev:all` | 同时启动主站和指南文档，通过主站 `/tech/` 访问指南 |
| `npm run build:edge` | 主站 + 文档构建，供平台部署使用 |
| `npm run build` | 在上者基础上把函数复制进 `dist/`，用于手动部署 |
| `npm run preview` | 预览构建产物 |
| `npm run lint` | ESLint 检查 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm test` | 单元测试（编解码、表单校验、函数接口回归、开发代理） |

## 构建后处理

`npm run build:edge` 与 `npm run build` 都会执行 `scripts/postbuild.mjs`：

1. 为 `/tech/` 目录页补一份同名 `.html` 副本，兼容旧的 `/tech/xxx.html` 链接
2. 把 `public/tech/` 同步进 `dist/tech/`
3. 生成 `dist/sitemap.xml`（`scripts/sitemap.mjs`，排除后台、用户中心与工具页）
4. `npm run build` 额外把 `edge-functions/`、`cloud-functions/` 复制进 `dist/` 并写入极简 `package.json`

## 文档站约定

- 文档源文件在 `docs/src/content/docs/`，目录名与文件名全小写
- 用 frontmatter 的 `title` 设置页面标题，正文从二级标题开始。提示块支持 GitHub 的 `> [!NOTE]`、`> [!IMPORTANT]` 等语法
- 二级路径示例：`learning/ecust-courseshare/` → `/tech/learning/ecust-courseshare/`
- 新增文档后记得在 `docs/astro.config.mjs` 的 `sidebar` 里补条目
- 图片放同目录，Markdown 里用相对路径引用

## 部署

- `.cnb.yml`：`master` 推送时自动同步到 Gitee / GitHub，并由 EdgeOne CLI 执行 `npm run build:edge` 部署
- `edgeone.json`：平台据此决定构建命令（`npm run build:edge`）、输出目录（`dist`）与三类改写：动态路由 `/activity/*` 落到 `/activity/index.html`，旧后台地址 `/admin/<kind>/:id/edit` 落到对应编辑页，其余未命中路径走 `/*` → `/index.html` 回退
- 函数仍在 `cloud-functions/` 与 `edge-functions/`，接口契约见 `API.md`

## 后端函数说明

```text
cloud-functions/                # Node.js Cloud Functions
└── api/
    ├── auth/[[action]].js      # Blessing Skin OAuth 登录、会话与短时管理令牌
    ├── activity-image.js       # 图片上传与读取（Blob）
    ├── storage.js              # 图片列表与删除（服务端校验引用）
    └── ai-detect.js            # 登录后调用 AI 文本检测
edge-functions/                 # V8 Edge Functions
└── api/
    ├── activity/[action].js    # 活动 / 快讯读写（KV）
    └── repair/[action].js      # 报修单提交与管理（KV）
```
