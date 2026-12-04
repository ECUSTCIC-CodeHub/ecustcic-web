# ECUSTCIC 官方网站

这是华东理工大学计算机信息交流协会（ECUSTCIC）的官方网站项目，提供协会信息、活动公告、电竞赛事、交流群和在线工具。

**线上地址**：<https://www.ecustcic.com>　**文档子站**：<https://www.ecustcic.com/tech/>

## 技术栈与迁移边界

| 部分 | 当前实现 | 边界 |
|---|---|---|
| 主站 | Vue 3.5、Vue Router 4、Vuex 4、Vite 7 | 根目录安装、开发和构建入口；保留 Bootstrap 4 与现有业务调用契约 |
| 技术文档子站 | VitePress 1.6、Vue 3、Vite | 与主站共用根目录依赖（`vitepress` 在 `devDependencies`），配置在 `docs/.vitepress/`；输出 `dist/tech/`，部署路径为 `/tech/` |
| 主站内容管理页 | `src/views/Admin/`，主站路由 `/admin` | 随主站一起迁移，使用皮肤站 OAuth 会话与短期管理令牌 |
| 旧独立后台 | `src/admin/`，Vue 2 / Vue CLI | 保留原项目及其依赖；不属于根目录安装、构建和 lint 范围，不能与主站 `/admin` 混淆 |
| 后端 | EdgeOne Pages Cloud Functions / Edge Functions | 根目录构建不会把函数改写成 Vite API；继续使用现有 OAuth、KV 和 Blob 接口 |

## 项目结构

```text
├── index.html           # Vite 主站 HTML 入口
├── vite.config.mjs      # Vue 插件、@ 别名、环境变量前缀、开发代理与 /tech/ 目录式地址回退
├── public/              # 主站静态资源；public/tech 为文档构建生成的副本
├── src/
│   ├── api/             # 同源函数与第三方服务的调用封装
│   ├── views/Admin/     # 当前主站内容管理页
│   ├── admin/           # 保留的旧独立后台项目
│   └── data/            # 电竞等静态数据
├── docs/
│   ├── .vitepress/      # VitePress 配置、主题与样式，输出到根目录 dist/tech
│   ├── public/          # 文档站静态资源（favicon、logo）
│   └── */index.md       # 各板块文档源文件
├── cloud-functions/     # Node.js：OAuth、图片、存储管理、AI 检测
├── edge-functions/      # V8：活动与快讯，使用 KV
├── scripts/             # 文档后处理、sitemap、手动部署函数复制
├── edgeone.json         # 平台构建命令、输出目录与 SPA 回退
├── API.md               # 调用契约、认证、代理与环境变量
└── package.json         # 主站脚本与依赖
```

## 开发指南

### 环境与安装

根目录 `package.json` 要求 **Node.js `^20.19.0 || >=22.12.0`**：Node 20 分支至少为 20.19，Node 22 分支至少为 22.12。建议使用 Node 22.12 或更高的 22.x，与 `.cnb.yml` 的 Node 22 容器系列一致；容器的实际小版本仍需通过 `node -v` 检查。npm 随 Node.js 安装。

在仓库根目录执行：

```sh
node -v
npm ci
npm run serve
```

文档站已改用 VitePress，与主站共用根目录依赖：`npm ci` 会一并装上 `vitepress`，不再有独立的 `docs/package.json`，也没有需要单独执行的文档安装命令。

### 常用命令

| 命令（根目录执行） | 说明 |
|---|---|
| `npm ci` | 按根目录锁文件安装主站与文档站依赖 |
| `npm run serve` | 启动 Vite，绑定 `127.0.0.1`，默认端口为 5173；实际地址以终端输出为准 |
| `npm run docs:dev` | 启动 VitePress 文档开发服务器，默认 `127.0.0.1:8081` |
| `npm run docs:dev -- --port 8082` | 文档默认 8081，与主站 5173 并存；需要换端口时覆盖默认值 |
| `npm run docs:build` | 构建文档到 `dist/tech`，执行链接后处理、同步 `public/tech` 并生成 `dist/sitemap.xml` |
| `npm run build:edge` | 先构建 Vite 主站，再构建文档；供平台从仓库根目录打包函数使用 |
| `npm run build` | 在 `build:edge` 对应的主站、文档流程后，将函数及极简依赖清单复制到 `dist`，用于手动部署目录 |
| `npm run preview` | 预览已有 `dist`；不执行构建，也不启动 EdgeOne 函数 |
| `npm test` | 运行表单字段与提交边界、开发代理 HTTP/WebSocket 回归测试 |
| `npm run test:browser` | 独立浏览器回归；需要浏览器，可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定本机 Chromium |
| `npm run lint` | 检查主站、脚本和 Vite / ESLint 配置；不检查旧后台与文档站配置 |

直接执行 `vitepress build docs` 只运行 VitePress，不执行根目录的后处理与 sitemap 生成。需要完整站点产物时使用 `npm run build:edge` 或 `npm run build`；单独执行 `vite build` 会重建 `dist`，不能替代完整构建。

修改文档后可用 `npm run docs:dev` 实时预览；需要从主站开发地址访问文档时，先运行 `npm run docs:build` 生成 `public/tech/`，再访问 `http://127.0.0.1:5173/tech/`。Vite 的 HTML 回退只按项目根目录查找文件，`vite.config.mjs` 中的 `docs-html-fallback` 插件会在回退前把 `/tech/...` 的目录式地址补成 `public/tech/` 下的实际文件，因此主站开发服务器也能直接打开文档页。检查最终静态产物则先执行完整构建，再执行 `npm run preview`。

首次运行浏览器回归时，可先执行 `npx playwright install chromium` 安装测试浏览器，再运行 `npm run test:browser`；已有本机 Chromium 时，也可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定其可执行文件。

### 开发端口与 PowerShell 参数

默认访问地址为 `http://127.0.0.1:5173/`，实际地址以 Vite 终端输出为准。普通端口占用（`EADDRINUSE`）时，Vite 会自动尝试下一个端口；传入 `--strictPort` 可改为直接退出。权限拒绝（`EACCES`）会直接报错，不会递增端口；Windows 上的独占监听或系统保留端口都可能造成此错误，需另选可用端口。

向 npm 脚本传参需要 `--` 分隔符。在 Windows PowerShell / PowerShell 中推荐显式调用 `npm.cmd`，避免 `npm` 解析成 `npm.ps1` 后消耗未加引号的分隔符：

```powershell
npm.cmd run serve -- --port 8088
```

也可以使用 `npm run serve "--" --port 8088`，用引号保留传给 npm 的分隔符。其他终端可使用 `npm run serve -- --port 8088`。上述 8088 只是示例，仍需选用本机可绑定的端口。需要固定端口时，使用 `npm.cmd run serve -- --port 8088 --strictPort`。

不要省略分隔符写成 `npm run serve --port 8088`：npm 会消费 `--port`，可能只把裸参数 `8088` 传给 Vite。Vite 把它当作项目根目录，因而从 `8088/` 下查找配置和入口，使用默认端口 5173 并可能返回 404。检查 npm 打印的实际命令，应为 `vite --host 127.0.0.1 --port 8088`，而不是以裸 `8088` 结尾。

排查 Windows 端口时，可在 PowerShell 只读检查监听进程与排除范围：

```powershell
Get-NetTCPConnection -State Listen -LocalPort 8080 -ErrorAction SilentlyContinue
netsh interface ipv4 show excludedportrange protocol=tcp
netsh interface ipv6 show excludedportrange protocol=tcp
```

文档子站需要指定端口时，在 PowerShell 同样使用 `npm.cmd --prefix docs run dev -- --port 8081`。

### 粒子背景与浏览器回归

主站粒子组件将画布设为 `display: block`，避免行内画布的基线间隙触发容器反复增高；粒子颜色使用新引擎的 `paint.color` 字段，原密度参数映射到 `density.width` / `density.height`。这些布局与渲染问题需通过实际浏览器回归验证。

`npm run test:browser` 独立运行浏览器回归，需要可用浏览器；可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定本机 Chromium 可执行文件。`npm test` 仍运行 Node 测试，两者覆盖的运行环境不同。

### API 代理与环境变量

`vite.config.mjs` 将开发服务器的 `/api` 原路径代理到 `https://www.ecustcic.com`，并设置 `changeOrigin: true`。它不会启动本地函数；开发页的写入请求也可能作用于线上数据。OAuth 的回调域名由服务端 `SITE_URL` 决定，不能仅凭此代理假定本地登录已经连通。

公告源通过浏览器直接跨域请求，继续兼容 `VUE_APP_AI_FEED_URL`、`VUE_APP_CAMPUS_NOTICE_URL`。主站使用 `import.meta.env` 读取，Vite 配置同时暴露 `VITE_` 和 `VUE_APP_` 前缀；没有自动将旧变量重命名为 `VITE_*`。这些前缀的变量会进入客户端构建，不能存放服务端密钥。完整默认值、认证与 CORS 约定见 [API.md](API.md)。

## 内容维护与部署

完整指南见 [本站维护快速入门](docs/maintenance/quickstart/index.md)，线上路径为 `/tech/maintenance/quickstart/`。

- 当前内容管理入口为 `/admin`，需 ECUSTMC 皮肤站账号且具备管理员权限。
- 交流群信息通过飞书多维表格维护，更新入口见 `/e-sports/detail` 页面。
- 推送 `master` 后，CNB 流水线读取 `edgeone.json`，执行 `npm install` 与 `npm run build:edge`，从仓库根目录打包两类函数。
- 手动部署 `dist` 前使用 `npm run build`；含函数副本的 `dist` 不应直接作为普通静态资源目录公开。纯静态托管使用 `build:edge` 产物，动态 API 需另行提供。
- 主站使用 History 路由，部署需保留 SPA 回退；`/tech/` 为独立静态文档目录。


## 代码仓库与贡献

中心仓库为 [CNB](https://cnb.cool/ecustcic/ecustcic-web)，[GitHub](https://github.com/ECUSTCIC-CodeHub/ecustcic-web/) 为镜像（双向同步）。请通过 Pull Request 贡献修改，并遵循 [AGENTS.md](AGENTS.md) 的开发与提交约定。

## 许可证

[MIT](LICENSE) © ECUSTCIC
