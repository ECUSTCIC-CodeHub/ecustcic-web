---
title: 本站维护快速入门指南
---

## 关于本站

本站由主站和技术文档子站两部分组成：

- **主站**：基于 Astro 6（静态输出）+ React 19 + TypeScript + Tailwind CSS 4 构建，页面在 `src/pages/`，交互组件在 `src/components/`，提供协会介绍、活动公告、电竞赛事、交流群与工具箱等内容
- **指南文档**：基于 Starlight（Astro 文档主题）构建，源码在 `docs/src/content/docs/`，配置在 `docs/astro.config.mjs`，构建产物写入 `public/tech/` 并同步到 `dist/tech/`，部署在 `/tech/` 路径下

`src/pages/admin/` 与 `src/components/admin/` 是当前主站 `/admin` 的内容管理界面，使用皮肤站 OAuth 会话与短期管理令牌。早期的 Vue 2 独立旧后台与后续的 Vue 3 版本均已从仓库删除，不要再引入第二套后端。

## 开发环境与安装

根目录要求 Node.js `>=22.12.0`。CI 使用 Node 22 容器，需以 `node -v` 确认实际小版本符合要求。

```sh
npm ci
npm run dev:all
```

主站与文档站共用根目录依赖。运行 `npm run dev:all` 后，在同一个端口访问主站 `/` 和指南 `/tech/`。默认地址为 `http://127.0.0.1:5173/` 和 `http://127.0.0.1:5173/tech/`，指南服务由主站代理。

只改主站时可用 `npm run dev`，默认从 5173 开始选择端口。只改指南时可用 `npm run docs:dev`，默认从 8081 开始选择端口。

### 指定端口与启动排查

可用 `npm run dev:all -- --port 8088` 指定联合预览的起始端口，单独启动时也可传入相同参数。启动脚本会先探测端口，遇到占用或 Windows 权限拒绝时自动尝试后续端口。始终以终端输出为准。

## 技术文档子站结构

技术文档源文件位于 `docs/` 目录：

```
docs/
├── astro.config.mjs          # Starlight 配置（标题、侧边栏、/tech/ 基路径等）
├── public/
│   ├── favicon.ico
│   └── logo-cic.png          # 左上角 logo
└── src/
    ├── content.config.ts     # 文档集合定义
    ├── components/           # 顶部「返回主站」链接
    ├── styles/custom.css     # 与主站一致的主色
    └── content/docs/
        ├── index.md          # 文档首页
        ├── learning/         # 课程攻略、图书数据库、API 网关、NIC、Dev Voyage
        ├── faq/              # 网络信息服务 FAQ
        ├── dev/              # 游戏开发路径指南
        └── maintenance/      # 本指南
```

目录名与文件名统一小写，地址沿用目录式路径：`learning/ecust-courseshare/` → `/tech/learning/ecust-courseshare/`。

## 修改文档内容

1. 编辑 `docs/src/content/docs/` 下对应的 Markdown 文件
2. 预览：`npm run docs:dev`，访问终端输出的 `/tech/` 地址
3. 构建：`npm run docs:build`，产物同步到 `public/tech/`
4. 同时验证主站和文档站：`npm run dev:all`，访问终端输出的主站地址和 `/tech/` 路径

## 添加新文档页面

1. 在 `docs/src/content/docs/` 对应目录下创建 Markdown 文件，在 frontmatter 中填写 `title`。Starlight 会自动生成一级标题，正文从二级标题开始
2. 在 `docs/astro.config.mjs` 的 `sidebar` 中添加条目
3. 构建并验证

## 修改侧边栏

编辑 `docs/astro.config.mjs` 中的 `sidebar` 配置。

## 构建后处理

`npm run build:edge` 与 `npm run build` 都会运行 `scripts/postbuild.mjs`：

- 为 `/tech/` 下的目录页补一份同名 `.html` 副本，兼容旧的 `/tech/xxx.html` 链接
- 把 `public/tech/` 同步进 `dist/tech/`
- 调用 `scripts/sitemap.mjs` 生成 `dist/sitemap.xml`
- `npm run build` 额外把 `edge-functions/`、`cloud-functions/` 复制进 `dist/` 并写入极简 `package.json`

完整构建按「Astro 主站 → Starlight 文档 → 后处理与 sitemap」顺序运行。构建后可用 `npm run preview` 检查静态产物；它不会启动 EdgeOne 函数。

## 项目仓库

- CNB：[https://cnb.cool/ecustcic/ecustcic-web](https://cnb.cool/ecustcic/ecustcic-web)（主仓库）
- GitHub：[https://github.com/ECUSTCIC-CodeHub/ecustcic-web](https://github.com/ECUSTCIC-CodeHub/ecustcic-web)（镜像）

> 修改请提交至 CNB 或 GitHub 仓库，Gitcode、Gitee 等镜像仓库仅用于自动同步，请勿直接修改。

## 后端函数与内容管理

主站的活动 / 快讯 / 图片存储由 EdgeOne Pages 的函数提供，仓库里对应两个目录：

```
cloud-functions/                # Node.js Cloud Functions
└── api/
    ├── auth/[[action]].js      # Blessing Skin OAuth 登录、会话与短时管理令牌
    ├── activity-image.js       # 图片上传与读取（Blob）
    ├── storage.js              # 图片列表与删除（服务端校验引用）
    └── ai-detect.js            # 登录后调用 AI 文本检测
edge-functions/                 # V8 Edge Functions
└── api/activity/[action].js    # 活动 / 快讯读写（KV）
```

后台入口 `/admin`，需要 ECUSTMC 皮肤站账号且 `permission >= 1`。流程是：皮肤站登录 → 会话 Cookie → `/api/auth/token` 兑换 2 小时管理令牌 → 发布内容、上传图片。

- 前台：`/activities` 活动回顾、`/news` 快讯、`/activity/:id` 详情，首页顶部展示最新条目
- 数据：Edge Function + KV（控制台绑定变量名 `activities_kv`；活动与报修单按「索引 + 单条键」存储，旧版单键由迁移接口或首次写入时自动迁移，读接口不会触发迁移）
- 图片：Cloud Function + Blob 存储（store 名 `activity-covers`，只允许 `covers/` 前缀）

管理令牌有两种：

1. 后台页面通过 `/api/auth/token` 用登录会话兑换的 **2 小时短期令牌**（默认路径，只存在浏览器内存里）
2. 控制台配置的 `MACHINE_TOKEN` 机器凭证（仅供脚本 / CI 直接调用写接口，不下发浏览器）

#### 接口一览

| 方法 | 路径 | 鉴权 |
|---|---|---|
| GET | `/api/activity/all`（`?kind=` `?limit=`） | 公开 |
| GET | `/api/activity/all?includeHidden=1` | 管理令牌（未授权返回 401，不会降级成公开列表） |
| GET | `/api/activity/detail?id=` | 公开（草稿需管理令牌） |
| POST | `/api/activity/all` | 管理令牌 |
| DELETE | `/api/activity/detail?id=` | 管理令牌 |
| GET | `/api/activity-image?key=covers/...` | 公开 |
| POST | `/api/activity-image` | 管理令牌 |
| GET / DELETE | `/api/storage` | 管理令牌 |
| POST | `/api/ai-detect` | 登录会话（未登录返回 401） |
| GET | `/api/auth/login` | 公开入口，设置临时 OAuth state Cookie 并跳转 |
| GET | `/api/auth/callback` | OAuth code、state 与临时 Cookie 校验 |
| GET | `/api/auth/me` | 登录会话 Cookie |
| GET | `/api/auth/token` | 登录会话 Cookie，并回源确认管理员权限 |
| GET | `/api/auth/logout` | 清除登录会话 Cookie 并跳回首页 |

`/api/auth/login` 支持 `?redirect=<站内路径>`：登录成功后 302 跳回该路径（必须是 `/` 开头的站内相对路径，非法或缺省时跳 `/user/info`），用于实现"从哪个页面去登录就回到哪个页面"。

#### 修改电竞热门游戏数据

编辑 `src/lib/data/esportsGames.ts`（电竞荣誉与媒体报道在 `esportsHonors.ts`，交流群清单在 `qqGroups.ts`）。

#### 交流群信息

`/e-sports/detail` 由 `src/components/GroupDirectory.tsx` 渲染，群资料默认在浏览器里直连飞书多维表格读取（`src/lib/api/feishuGroups.ts`），展示群头像、群名称、简介与人数；结果在 `sessionStorage` 缓存 10 分钟。接口不可用时回落到 `src/lib/data/qqGroups.ts` 的离线清单（只有群号、名称与加群链接）。飞书应用凭据默认为仓库内置值，可用构建变量 `VUE_APP_FEISHU_APP_SECRET` 覆盖；该值会进入前端产物，必须在飞书侧限制其可访问的数据表。

添加新群或更新群信息请提交[官方表单](https://ecustcic.feishu.cn/share/base/form/shrcn5SJVIvKbkfDZxQsn0djtng)，审核后写入飞书表格；如需在离线状态下也能展示新群，再同步更新 `qqGroups.ts`。

#### AI 检测助手

服务工具箱中的「AI 检测助手」（`/service/ai-detect`）用于判断文本是否由 AI 生成，**必须登录后使用**。

- 前端：`src/components/AiDetect.tsx`，入口在 `/service` 工具箱
- 后端：`POST /api/ai-detect`，校验 `cic_session` 登录会话后转发到 EdgeOne Makers 内置模型 `@makers/zhuque-text`
- 密钥：在 EdgeOne 控制台 **Makers - Models - API Key** 创建，配置为环境变量 `MAKERS_MODELS_KEY`；密钥只存在服务端，不下发浏览器
- 限制：单次最多 5000 字；模型调用计入 Makers 每月免费额度
- 结果仅供参考：接口返回整体置信度、人工 / 疑似 AI / AI 三档占比，以及（不合并段落时）逐段标签

### 主站开发代理与构建变量

`astro.config.mjs` 的 `vite.server.proxy` 将 `/api` 原路径转发到 `https://www.ecustcic.com`（`changeOrigin: true, ws: true`），不会启动本地 Cloud / Edge Functions。带有效凭证的写请求可能修改线上数据；OAuth 回调仍由服务端 `SITE_URL` 拼接，代理不等于本地 OAuth 已可用。生产部署依赖 Pages 函数路由。

主站用 `import.meta.env` 读取构建变量，`astro.config.mjs` 的 `vite.envPrefix` 同时接受 `VITE_` 和 `VUE_APP_`。目前公告源仍读取旧名称：

| 变量 | 未配置时的地址 |
|---|---|
| `VUE_APP_AI_FEED_URL` | `https://ai.ecustcic.com/api/public/notices` |
| `VUE_APP_CAMPUS_NOTICE_URL` | `https://news.bestzyq.cn/news.json` |

可在根目录 `.env.local` 中覆盖这两个公开地址。修改后重启开发服务，生产环境需重新构建；`VITE_AI_FEED_URL` 等新名称不会自动映射到旧名称。两个内容源均由浏览器直接跨域 GET，不携带 Cookie，不经过本站 `/api` 代理。所有 `VITE_` / `VUE_APP_` 变量都视为公开配置，不得放置 OAuth、机器令牌或模型服务密钥。

### 环境变量（EdgeOne Pages 控制台，函数运行时）

| 变量 | 必填 | 说明 |
|---|---|---|
| `OAUTH_STATE_SECRET` | 是 | 会话与管理令牌的签名密钥，随机长字符串。缺失时 `/api/auth/*` 直接 500；**更换后所有人需重新登录** |
| `SITE_URL` | 是 | 本站对外地址，如 `https://www.ecustcic.com`（必须 https，结尾不带斜杠）。用于拼 OAuth 回调地址、CORS 白名单与删除图片前的回源校验，不配则无法登录 |
| `BS_CLIENT_ID` | 是 | Blessing Skin OAuth 客户端 ID |
| `BS_CLIENT_SECRET` | 是 | Blessing Skin OAuth 客户端 Secret |
| `BS_BASE_URL` | 是 | 皮肤站地址，如 `https://mcskin.ecustvr.top` |
| `BS_OAUTH_SCOPE` | 否 | 默认 `User.Read`；设为空字符串时发送空的 `scope=` |
| `MACHINE_TOKEN` | 否 | 机器凭证，仅供 curl / CI 直接调用写接口，不下发浏览器 |
| `MAKERS_MODELS_KEY` | 否（AI 检测助手必填） | EdgeOne Makers 内置模型 API Key，用于调用朱雀文本检测；未配置时 `/api/ai-detect` 返回 500 |

> 旧的 `ADMIN_TOKEN` 已废弃：它曾由 `/api/auth/token` 明文返回给浏览器，历史值应视为已泄露。升级后请从控制台删除该变量，需要脚本化写入时改用新生成的 `MACHINE_TOKEN`。

控制台一次性配置：

- KV 存储：创建命名空间并绑定为全局变量 `activities_kv`
- Blob 存储：函数内使用 `activity-covers`，无需额外创建

### 维护时的注意事项

- 正文为 Markdown，前台由 `mavon-editor` 渲染，其内置 FilterXSS 负责过滤 HTML。更换渲染方式时必须接入等价的白名单清洗（DOMPurify / FilterXSS），不要直接 `v-html`
- 图片被任意活动/快讯引用时，服务端会拒绝删除；引用校验失败会直接取消删除而不是放行
- 管理员令牌 2 小时过期，后台操作会自动重新兑换；皮肤站 access_token 失效后需要重新登录
- 手动 `edgeone pages deploy ./dist` 前务必重新执行 `npm run build`（含函数副本）；推送 `master` 的 CI 会自动构建，无需手动

## 部署

生产环境由 EdgeOne Pages 托管。推送 `master` 后，`.cnb.yml` 在 Node 22 容器内安装 EdgeOne CLI，再执行 `edgeone pages deploy -n ecustcic`；CLI 读取 `edgeone.json`，自动执行 `npm install` 与 `npm run build:edge`，并从仓库根目录的 `edge-functions/`、`cloud-functions/` 打包两类函数一起部署。

`npm run build:edge`（CI 使用）生成：

```
dist/
├── index.html           # 主站首页
├── <route>/index.html   # 各路由页面（activities、news、service 等）
├── _astro/              # 打包后的脚本、样式与图片
├── tech/                # 指南文档（Starlight 产物）
└── sitemap.xml          # 主站与文档页面索引
```

`build:edge` 不把函数复制进 `dist`；平台从仓库根目录打包函数。需要手动 `edgeone pages deploy ./dist` 时改用 `npm run build`，它会把 `edge-functions/`、`cloud-functions/` 和只含 `@edgeone/pages-blob` 的极简 `package.json` 复制进 `dist`。

注意：

- **CI 使用自动构建**：函数由 CLI 从仓库根目录读取，`dist` 只放静态资源；手动只传 `./dist` 时必须先执行 `npm run build`（含函数副本），否则 `/api/*` 会 404
- **不要删除 `edgeone.json`**：它定义了 `npm run build:edge`、输出目录，以及把 `/activity/*` 改写到 `/activity/index.html`、旧后台 `/admin/<kind>/:id/edit` 改写到对应编辑页、其余未命中路径 `/* → /index.html` 的兜底规则；少了前两条会直接访问活动详情时落到首页；仓库根目录的该配置不会由当前复制脚本带入 `dist`，目录部署需另行确认回退规则；CI 保持读取根目录配置的自动构建模式
- 未注册的 `/api/*` 会被 SPA 回退接管并返回 HTML（平台行为）；排查接口问题时请直接请求具体路径
- 只做纯静态托管（Nginx / GitHub Pages）时页面可正常浏览，但没有 `/api/*`，后台管理与动态内容不可用

### 纯静态托管（可选）

若不使用 EdgeOne Pages，先执行 `npm run build:edge`，再把 `dist/` 的静态产物放进 Web 服务器。不要将 `npm run build` 产生的函数源码副本作为静态文件公开：

- 主站使用 HTML5 History Mode，需把所有非文件请求回退到 `index.html`
- `/tech/` 下是纯静态文件，不需要回退

```nginx
server {
    listen 80;
    server_name your-domain.com;
    root /var/www/ecustcic-web;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /tech/ {
        try_files $uri $uri/ =404;
    }
}
```

主站由 Astro（底层 Vite 7）构建，排查 OpenSSL / 依赖问题时以当前的 `astro.config.mjs` 与 `package.json` 为准，不要沿用旧 Vue CLI 的兼容参数。

本页按仓库中的脚本与函数实现整理，不代表本轮安装、lint、构建或线上接口已验证通过。接口字段、响应与认证的详细约定见仓库根目录 `API.md`。
