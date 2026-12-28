# 主站 API 与前端调用契约

本文记录 Astro 6 + React 19 前端与当前 EdgeOne 函数之间可核对的接口。不引入新的 API 版本前缀，也不替换现有认证协议。以下示例仅说明请求与响应结构，不是线上调用记录。

## 项目与运行边界

- 主站由 Astro 6 构建，页面在 `src/pages/`，交互组件在 `src/components/`，前端调用封装在 `src/lib/api/`；Node 要求为 `>=22.12.0`。
- `/admin` 的管理界面在 `src/pages/admin/` 与 `src/components/admin/`：活动、快讯、图片存储与报修单。
- 指南文档使用 Starlight，配置在 `docs/astro.config.mjs`，内容在 `docs/src/content/docs/`。构建产物写入 `public/tech/` 并同步到 `dist/tech/`，公开路径为 `/tech/`。指南左上角的 Logo 链接到主站首页 `/`。
- `/api/activity/*`、`/api/repair/*` 由 `edge-functions/api/` 提供；认证、图片、存储管理和检测由 `cloud-functions/api/` 提供。Astro 只构建前端，不执行这些函数。
- 旧页面里的签到（`/others/sign`）、OCR（`/others/ocr`）与自助注册/改密页在本仓库没有对应后端函数，重写时已移除，不要当作可用入口。

## 地址、代理与环境变量

### 开发与部署

开发服务器默认绑定 `127.0.0.1`。`npm run dev`（等同 `npm run serve`）从 5173 开始选择主站端口，`npm run docs:dev` 从 8081 开始选择指南端口。遇到端口占用或系统拒绝监听时，启动脚本会继续尝试后续端口。可用 `npm run dev:all -- --port 8088` 指定起始端口，以终端输出为准。

`npm run dev:all` 同时启动两个站点。浏览器通过主站端口访问 `/` 和 `/tech/`，主站将指南页面、相关开发资源和指南热更新连接转发至本机的 Starlight 服务。此代理只用于联合开发，生产环境仍由静态文件提供指南。

开发配置将 `/api` 原路径代理到 `https://www.ecustcic.com`，设置 `changeOrigin: true`，没有路径重写，并通过 `ws: true` 转发 `/api` 下的 WebSocket 连接。这个代理会访问线上服务，携带有效认证的写请求可能修改线上数据。

OAuth 回调使用服务端 `${SITE_URL}/api/auth/callback`，不因 Vite 代理自动改为本地地址；当前代理也没有 Cookie 域名或重定向地址改写。不能用“本地公开 API 可读取”推断本地 OAuth 登录已可用。需要调试本地函数或 OAuth 时，应单独配置函数运行环境、回调地址和服务端变量。

`npm run preview` 只预览已有静态产物，不启动函数或提供本地函数数据。生产环境依赖 EdgeOne 的函数路由与 `edgeone.json` 的 SPA 回退。两个外部公告源和 AI 操练场默认直连第三方地址，不经过这个 `/api` 开发代理。

### 主站构建变量

| 名称 | 读取位置 | 默认值 / 行为 |
|---|---|---|
| `VUE_APP_AI_FEED_URL` | `src/lib/api/externalFeed.ts` | `https://ai.ecustcic.com/api/public/notices` |
| `VUE_APP_CAMPUS_NOTICE_URL` | `src/lib/api/campusNotice.ts` | `https://news.bestzyq.cn/news.json` |
| `VUE_APP_FEISHU_APP_SECRET` | `src/lib/api/feishuGroups.ts` | 未配置时使用内置网关应用凭据；仅用于前端换取飞书租户令牌 |

`astro.config.mjs` 的 `vite.envPrefix: ['VITE_', 'VUE_APP_']` 保留旧变量名的暴露能力。代码读取方式为 `import.meta.env.VUE_APP_…`，没有浏览器端 `process.env` 兼容层，也没有把 `VITE_AI_FEED_URL` 自动映射为 `VUE_APP_AI_FEED_URL`。两个公告模块与交流群模块只读取表中的旧名称。

可将公开配置放在根目录 `.env.local`；修改后重启开发服务器，生产配置修改后重新构建。`VITE_` 与 `VUE_APP_` 前缀都可能进入客户端产物，不能用于保存服务端密钥。

### 函数运行时变量与绑定

| 名称 | 用途与要求 |
|---|---|
| `OAUTH_STATE_SECRET` | 会话与短期管理令牌的签名密钥；缺失时 `/api/auth/*` 拒绝服务，AI 检测也返回配置错误；更换后旧会话与短期令牌失效 |
| `SITE_URL` | 生产站点 HTTPS 地址，推荐无尾斜杠；用于 OAuth 回调、CORS 来源比对和删除图片前的引用校验回源 |
| `BS_BASE_URL` | Blessing Skin 皮肤站地址 |
| `BS_CLIENT_ID`、`BS_CLIENT_SECRET` | 皮肤站 OAuth 客户端凭据，仅配置在服务端 |
| `BS_OAUTH_SCOPE` | 默认 `User.Read`；显式空字符串时发送空的 `scope=` |
| `MACHINE_TOKEN` | 可选机器凭据，用于脚本访问管理接口；不由 `/api/auth/token` 下发给浏览器 |
| `MAKERS_MODELS_KEY` | AI 检测必需的服务端上游密钥；缺失时检测接口返回 500 |
| `activities_kv` | 平台 KV 命名空间绑定的全局变量：`activities:index`、`activity:<id>`、`repair:index`、`repair:<id>`、`repair:rate`，以及迁移用的短期键 `activities:migrating`、`activities:migrateFailed`、`repair:migrating`、`repair:migrateFailed`；旧键 `activities:list`、`repair:orders` 仅用于迁移；不是前端环境变量。客户端 IP 取 EdgeOne 的 `request.eo.clientIp` |

Blob 函数使用名为 `activity-covers` 的 store，只处理 `covers/` 前缀。服务端变量配置在 EdgeOne 函数环境中，不要加 `VITE_` / `VUE_APP_` 前缀。历史 `ADMIN_TOKEN` 不属于当前管理认证接口。

## 认证、编码与 CORS

| 调用类型 | 前端行为 | 服务端要求 |
|---|---|---|
| 登录会话 | `fetch` 使用 `credentials: 'include'` | `cic_session` Cookie；HttpOnly、SameSite=Lax、Path=/，生产 HTTPS 配置下带 Secure；有效期 7 天 |
| 管理操作 | `Authorization: Bearer <token>` | 短期管理令牌，或服务端配置的 `MACHINE_TOKEN`；会话 Cookie 本身不能代替此请求头 |
| 活动写入、AI 检测 | `Content-Type: application/json` | JSON 请求体 |
| 图片上传 | `FormData`，由浏览器生成 multipart boundary | 文件字段 `file`；也支持 JSON `dataUrl` |
| 两个公告源 | `GET`、`mode: 'cors'`、`credentials: 'omit'` | 无本站认证；上游需要允许浏览器跨域读取 |
| AI Playground | 原生 `fetch`，用户填写 Key 时同时发送 Bearer 和 `x-api-key` | 第三方供应商认证与 CORS；不使用本站管理员令牌 |

前端全部使用原生 `fetch`，没有全局请求拦截器，也没有 axios/表单编码层。`src/lib/api/http.ts` 统一处理 `ret` 与 HTTP 状态、`Authorization` 头与查询串拼接。

活动、报修、图片、存储函数仅在 `Origin` 匹配 `SITE_URL` 时回显 CORS 来源，允许 `Content-Type, Authorization`；各自 `OPTIONS` 返回 204。AI 检测同样只匹配 `SITE_URL`，额外允许凭证，方法为 `POST, OPTIONS`、请求头为 `Content-Type`。认证函数未提供通用跨域 CORS 响应。不要将开发代理解释为放开服务端 CORS。

多数本站 JSON 接口以 `ret: 0` 表示成功，以 `ret: 1`、`msg` 和 HTTP 状态表示失败；调用者应同时检查 HTTP 状态与 `ret`。OAuth 跳转、图片二进制以及部分配置错误不遵循 JSON 包装；上传成功的 `url/key` 位于顶层。

## 登录与短期管理令牌

实现：`src/lib/api/adminAuth.ts`、`cloud-functions/api/auth/[[action]].js`。以下均为 GET，无请求体。

| 路径 | 查询字段与认证 | 响应示例 |
|---|---|---|
| `/api/auth/login` | 可选 `redirect`：站内绝对路径，如 `/admin`；无需预先登录 | `302`，`Location` 指向皮肤站授权地址，设置有效期 600 秒的 `cic_oauth_state` Cookie |
| `/api/auth/callback` | OAuth 返回的 `code`、`state`；必须与临时 Cookie 校验一致 | `302`，设置 `cic_session`；`Location` 见下方回调落地规则 |
| `/api/auth/me` | `cic_session` | `{"ret":0,"data":{"uid":1,"nickname":"示例用户","email":"user@example.com","avatar":"https://skin.example.com/avatar/1","isAdmin":true}}` |
| `/api/auth/token` | `cic_session`；回源皮肤站确认 `permission >= 1` | `{"ret":0,"data":{"token":"adm.<payload>.<signature>","expiresIn":7200}}` |
| `/api/auth/logout` | 不要求有效登录；清除会话 Cookie | `302`，`Location: /`，`cic_session` 的 `Max-Age=0` |

回调落地规则：`redirect` 必须是站内相对路径（以单个 `/` 开头，拒绝 `//`、反斜杠、空白字符和站外 URL，长度不超过 512），非可见 ASCII 字符会被百分号编码。显式合法的 `redirect` 优先回跳；`redirect` 缺省或不合法时落到 `/user/info`；回跳地址就是登录页 `/user/login` 时（导航栏直接点登录），按身份改落到 `/admin`（管理员）或 `/user/info`（普通用户）。`me/token` 未登录或会话过期返回 401，例如 `{"ret":1,"msg":"not_logged_in"}`；非管理员兑换令牌返回 403 和 `forbidden`。`token` 回源权限校验失败时返回 401 和 `session_expired`。

管理令牌由服务端签发，有效期 7200 秒；`adminAuth.ts` 只在内存缓存，缓存上限 30 分钟并提前 60 秒过期，页面刷新后重新兑换。不写入 localStorage / sessionStorage，不返回皮肤站 access_token。

## 活动与快讯

实现：`src/lib/api/edgeActivities.ts`、`edge-functions/api/activity/[action].js`。

| 方法与路径 | 请求字段（无特别说明则为查询参数） | 认证 |
|---|---|---|
| `GET /api/activity/all` | `kind` 可选 `activity` / `news`；`limit` 为正数时向下取整并最多取 200 条；`includeHidden=1` 包含隐藏条目 | 默认公开；请求隐藏条目时必须有管理 Bearer |
| `GET /api/activity/detail` | `id` 指定条目；读取隐藏条目还需 `includeHidden=1` | 普通内容公开；隐藏内容需管理 Bearer 且显式请求隐藏条目 |
| `POST /api/activity/all` | JSON 字段见下表 | 管理 Bearer |
| `DELETE /api/activity/detail` | 必填 `id`，无请求体 | 管理 Bearer |
| `POST /api/activity/migrate` | 无请求体；把旧版单键 `activities:list` 迁移为索引 + 单条键，幂等 | 管理 Bearer |

列表成功示例：

```json
{"ret":0,"data":{"activities":[{"id":1,"kind":"activity","title":"活动示例","date":"2026-12-04","author":"CIC","cover":"","summary":"活动摘要","link":"","hidden":false,"hasContent":true,"excerpt":"活动详情","imageKeys":[],"createdAt":"2026-12-04T00:00:00.000Z","updatedAt":"2026-12-04T00:00:00.000Z"}],"total":1,"hiddenIncluded":false}}
```

列表按日期倒序；`total` 是按类型筛选后、应用 `limit` 前的条数。未传有效正数 `limit` 时返回全部匹配条目。**列表不再返回 `content`**，正文只在 `GET /api/activity/detail` 返回；列表用 `hasContent` 表示是否有正文、`excerpt`（正文纯文本前 120 字符）供后台摘要兜底、`imageKeys`（正文内嵌的 `covers/` 图片 key）供图片引用统计。旧记录缺少 `kind` 时视为 `activity`，缺少 `link/hidden` 时视为空字符串 / false。

| POST 字段 | 要求与行为 |
|---|---|
| `id` | 可选；匹配已有条目则更新，否则新建并由服务端生成 ID |
| `title`、`date` | 必填；标题最长 200 字符；日期按字符串保存、最多 20 字符，调用方应使用 `YYYY-MM-DD` |
| `kind` | `activity` 或 `news`；无有效值时更新保留原类型，新建默认 `activity` |
| `author` | 可选，最多 60 字符，默认 `CIC` |
| `summary`、`content` | 可选，分别最多 2000 / 200000 字符；正文为 Markdown |
| `cover`、`link` | 可选，最多 500 字符；为空、HTTP(S) URL 或 `/` 开头的站内路径，禁止 `//` 协议相对地址及含反斜杠的站内路径 |
| `hidden` | 建议布尔值；服务端也将 `"true"`、`1`、`"1"` 识别为 true |

更新不是局部 PATCH；应发送完整编辑数据，省略的正文、摘要、封面等会被写为空值。`createdAt/updatedAt` 由服务端维护。

请求示例：

```json
{"kind":"news","title":"快讯示例","date":"2026-12-04","author":"CIC","cover":"","summary":"摘要","content":"正文","link":"","hidden":false}
```

POST 与详情 GET 的成功结构均为 `{"ret":0,"data":{…完整条目…}}`，例如：

```json
{"ret":0,"data":{"id":1,"kind":"news","title":"快讯示例","date":"2026-12-04","author":"CIC","cover":"","summary":"摘要","content":"正文","link":"","hidden":false,"createdAt":"2026-12-04T00:00:00.000Z","updatedAt":"2026-12-04T00:00:00.000Z"}}
```

DELETE 成功为 `{"ret":0,"msg":"deleted"}`。无授权访问隐藏列表或管理写入返回 401；普通详情请求不会因仅附带 Bearer 就显示草稿，未匹配可见条目时返回 404。动态 JSON 设置 `Cache-Control: no-store`。

存储拆成索引与单条键：`activities:index` 存列表元数据（含 `hasContent`、`excerpt`、`imageKeys`），`activity:<id>` 存完整记录（含 `content`）。保存时先写单条键再更新索引，索引永不包含正文；删除时先移出索引再删单条键。旧版单键 `activities:list` 的迁移只在写入口或显式 `POST /api/activity/migrate` 时执行：读完旧数组后逐条写 `activity:<id>`、二次确认索引仍不存在再写索引、最后删旧键。读接口绝不写 KV——索引缺失时只在内存里把旧数组转成索引条目返回，因此部署后到迁移完成前列表依旧可读。迁移使用租约键 `activities:migrating`（60 秒过期）与失败冷却键 `activities:migrateFailed`（30 秒），迁移进行中或冷却期内的写入返回 503 `数据正在迁移，请稍后再试`；迁移失败返回 500 `服务暂时不可用`。索引已存在时 `migrate` 返回 `skipped` 并清理残留旧键，可重复调用。

## 报修

实现：`src/lib/api/repair.ts`、`edge-functions/api/repair/[action].js`。旧报修后端已不存在，`/api/repair/*` 由该 Edge Function 提供；未命中的路径仍会由 `edgeone.json` 的 SPA 回退返回 `index.html`。

| 方法与路径 | 认证 | 查询字段与请求字段 |
|---|---|---|
| `GET /api/repair/challenge` | 公开 | 无请求体；返回算术验证码题面与签名 token |
| `POST /api/repair/new` | 公开 | JSON 字段见下表 |
| `GET /api/repair/list` | 管理 Bearer | 查询参数 `status`、`keyword`、`limit`、`offset` |
| `POST /api/repair/update` | 管理 Bearer | JSON：`id`、`status`、可选 `staffNote`；仅接受 `application/json` |
| `DELETE /api/repair/detail` | 管理 Bearer | 必填查询参数 `id`，无请求体 |
| `POST /api/repair/migrate` | 管理 Bearer | 无请求体；把旧版单键 `repair:orders` 迁移为索引 + 单条键，幂等 |
| `POST /api/repair/batch` | 管理 Bearer | JSON：`ids`、`status`；仅接受 `application/json`；一次最多 200 条 |
| `DELETE /api/repair/batch` | 管理 Bearer | 必填查询参数 `ids`（逗号分隔，一次最多 200 条），无请求体 |

`POST /api/repair/new` 与 `POST /api/repair/update` 只接受 `Content-Type: application/json`（允许带 `charset` 参数），其它类型直接返回 415，不读取请求体。

验证码成功示例：

```json
{"ret":0,"data":{"token":"<payload>.<signature>","question":"7 + 6 = ?","expiresIn":300}}
```

`token` 为 `base64url(JSON{a,b,op,exp})` 与用 `OAUTH_STATE_SECRET` 计算的 HmacSHA256 签名，以 `.` 拼接，`op` 为 `+`、`-`、`×`（减法保证结果非负，乘法操作数不超过 9），`exp` 为签发后 300 秒。`OAUTH_STATE_SECRET` 缺失时返回 500 和 `验证码服务未配置`。

提交字段：

| 字段 | 要求 |
|---|---|
| `name` | 必填，去首尾空白后 1 至 20 字符 |
| `studentNumber` | 必填，8 位数字、`Y` + 8 位数字（`Y` 不区分大小写）或 5 位数字；不满足时提示「请填写学工号」 |
| `computer` | 可为空，去首尾空白后最多 20 字符，入库保存去空白后的值 |
| `description` | 必填，去首尾空白后 1 至 200 字符 |
| `mobilephone` | 可为空，非空时必须匹配 `^1[0-9]{10}$` |
| `qqNumber` | 可为空，非空时必须匹配 `^[1-9][0-9]{4,11}$` |
| `mobilephone`、`qqNumber` | 两者至少填写一个 |
| `captchaToken`、`captchaAnswer` | 同一学工号 10 分钟内已有报修单、或同一 IP 10 分钟内已有成功提交时必填（IP 命中白名单除外），取自 `challenge` |
| `website` | 蜜罐字段，前端不展示；非空时返回成功形状但不写入，`data.id` 为空串 |

提交成功示例：

```json
{"ret":0,"data":{"id":1767000000000,"createdAt":"2026-12-07T02:00:00.000Z"}}
```

公开接口只回传 `id` 与 `createdAt`，不含姓名、学号、电脑型号、手机号、QQ 号等服务端记录内容。字段校验规则与 `src/lib/utils/formValidation.ts` 的 `validateRepairForm` 一致，失败返回 400 与中文提示。

| HTTP | `code` | `msg` | 场景 |
|---|---|---|---|
| 400 | 无 | 字段对应的中文提示 | 字段校验失败 |
| 400 | `captcha_required` | 该学工号刚刚提交过报修，无需重复提交；或 该网络刚刚提交过报修，请填写验证码后继续 | 同学工号 / 同 IP 10 分钟内重复提交且未带验证码；前者优先 |
| 400 | `captcha_invalid` | 验证码不正确，请重新填写 | 签名、`exp` 或答案任一不通过 |
| 413 | 无 | 请求体过大 | 请求体超过 8 KiB |
| 415 | 无 | 请求格式错误 | `new` / `update` 的 `Content-Type` 不是 `application/json` |
| 429 | `too_many_requests` | 提交太频繁了，请稍后再试 | 同一 `ipHash` 10 分钟内提交已达 15 次；取不到 IP 时共享 `unknown` 桶达 30 次；白名单 IP 不计数 |
| 500 | 无 | 服务暂时不可用 | KV 读取失败或索引 / 计数键（`repair:index`、`repair:rate`）值形状损坏；单条键 `repair:<id>` 损坏按缺失处理（列表用索引兜底、更新时重建并告警），不返回 500 |
| 503 | 无 | 数据正在迁移，请稍后再试 | 首次写入需要迁移旧键，迁移进行中或失败后的 30 秒冷却期 |
| 503 | 无 | 验证码服务未配置，请联系管理员 | 需要验证码但 `OAUTH_STATE_SECRET` 缺失 |
| 401 | 无 | `unauthorized` | `list`、`update`、`detail` 未通过管理鉴权 |
| 400 | 无 | `status 取值不合法`、`id 参数不合法`、`id 数量不能超过 200`、`缺少 id 参数`、`处理备注不能超过500个字符` | 管理接口参数错误 |
| 400 | 无 | `日期格式不正确`、`起始日期不能晚于结束日期` | `from` / `to` 非法或区间倒置 |
| 404 | 无 | `未找到该报修单`、`接口不存在` | `id` 不存在或 `[action]` 未匹配 |

`GET /api/repair/list` 的 `status` 缺省 `all`，也接受 `pending`、`processing`、`done`；`from`、`to` 为北京时间 `YYYY-MM-DD` 日期（含首尾当天，按创建时间过滤，空串表示不限；格式非法返回 400 `日期格式不正确`，`from > to` 返回 400 `起始日期不能晚于结束日期`）；`keyword` 对 `name`、`studentNumber`、`description` 做忽略大小写的包含匹配；`limit` 缺省 50、最大 200，`offset` 缺省 0；非数字或负数回落到缺省值（`limit` 为 0 也回落 50），小数向下取整。单次列表请求的 KV 读取次数约为 `limit + 1`（索引 1 次 + 当前页每条一次，每批最多 25 个并发）。列表按 `createdAt` 倒序（同时间按 `id` 倒序），`total` 为过滤后、应用分页前的条数，响应中的 `limit`、`offset` 为服务端实际生效的值：

```json
{"ret":0,"data":{"orders":[{"id":1767000000000,"name":"张三","studentNumber":"12345678","computer":"ThinkPad X1","description":"无法开机","mobilephone":"13800138000","qqNumber":"","status":"pending","staffNote":"","createdAt":"2026-12-07T02:00:00.000Z","updatedAt":"2026-12-07T02:00:00.000Z","handledAt":null}],"total":1,"limit":50,"offset":0}}
```

`POST /api/repair/update` 的 `id` 必须是数字或纯数字字符串，其它值（例如 `"undefined"`）返回 400 和 `id 参数不合法`，不参与记录匹配；`status` 只能是三态之一，`staffNote` 最多 500 字符；`status` 变为 `done` 时写入 `handledAt`（重复置为 `done` 不刷新首次时间），回退为其它状态时置 `null`；省略 `staffNote` 时保留原值。成功返回 `{"ret":0,"data":{…完整记录…}}`，同样不含 `ipHash`。`DELETE /api/repair/detail` 的 `id` 同样要求数字或纯数字字符串，缺少时返回 `缺少 id 参数`，格式非法返回 `id 参数不合法`；删除成功返回 `{"ret":0,"msg":"deleted"}`。

批量操作：`POST /api/repair/batch` 的 `ids` 为 1 至 200 个合法 id，`status` 必须是三态之一；只更新存在的记录，返回 `{"ret":0,"data":{"updated":N,"missing":[...]}}`，`missing` 为字符串数组，`handledAt` 语义与单条更新一致。若部分单条键写入失败会返回 500，此时索引可能还没更新，重试即可（单条键写入幂等）。`DELETE /api/repair/batch?ids=1,2,3` 同样最多 200 个 id，返回 `{"ret":0,"data":{"deleted":N,"missing":[...]}}`（`missing` 为字符串数组）；重复 id 只计一次。id 数量超过 200 返回 400 `id 数量不能超过 200`，非数组 / 空数组 / 任一 id 非法返回 400，缺少 `ids` 返回 400 `缺少 id 参数`。响应只含计数与缺失 id，不含任何记录字段。

导出表格由后台页面前端生成 CSV（不在服务端提供下载接口）：列包括提交时间、姓名、学工号、电脑型号、问题描述、手机号、QQ、状态、处理备注、完成时间，UTF-8 BOM 便于 Excel 打开；有选中条目时只导出选中项，否则按当前筛选条件分页拉取全部（最多 2000 条）。

存储复用已绑定到全局变量 `activities_kv` 的 KV 命名空间，不需要新增绑定：

- `repair:index`：JSON 数组，新单在前，只存 `id`、`name`、`studentNumber`、`description`、`status`、`createdAt`、`updatedAt`、`handledAt`，最多 2000 条；超出时丢弃最旧条目并同步删除对应 `repair:<id>`，告警只输出丢弃条数（不含记录内容）。
- `repair:<id>`：单条完整记录（含 `computer`、联系方式、`staffNote`、`ipHash`）。列表只对当前页并行读取单条键（每批最多 25 个请求），单条键缺失时用索引字段兜底。
- 旧版单键 `repair:orders`：迁移只在写入口或显式 `POST /api/repair/migrate` 时执行（写单条键 → 二次确认索引仍不存在再写索引 → 删旧键）；读接口不写 KV，索引缺失时用内存旧数组返回。迁移使用租约键 `repair:migrating`（60 秒过期）与失败冷却（30 秒），迁移进行中或冷却期内的写入返回 503 `数据正在迁移，请稍后再试`；迁移失败返回 500。索引已存在时 `migrate` 返回 `skipped` 并清理残留旧键。
- `repair:rate`：JSON 对象 `{ [ipHash]: [时间戳, ...] }`，每次写入前清理 1 小时前的条目，用于 IP 频控。
- `ipHash` 由客户端 IP 计算：只取 EdgeOne 平台字段 `request.eo.clientIp`（平台注入，客户端无法伪造），不再读请求头；得到 32 位 SHA-256 十六进制前缀，只用于服务端频控，不出现在任何响应里。平台未提供该字段时按共享固定桶 `unknown` 计数，阈值放宽到 30 次，且不启用 IP 冷却（避免把所有用户当成同一个 IP）。
- IP 冷却：非白名单 IP 10 分钟内已有成功提交时，再次提交需要验证码（`captcha_required`，消息为「该网络刚刚提交过报修，请填写验证码后继续」）；同一学工号冷却优先，命中时消息为「该学工号刚刚提交过报修，无需重复提交」。`unknown` 兜底桶不启用 IP 冷却，避免平台 IP 头缺失时把所有用户当成同一个 IP。
- IP 白名单（代码常量 `TRUSTED_CIDRS`，修改需改代码重新部署）：`210.51.42.0/24`、`210.13.73.32/28`、`58.246.50.1/25`、`202.120.96.0/20`、`59.78.88.0/21`、`59.78.96.0/20`、`175.185.0.0/20`、`49.52.32.0/20`、`219.220.218.0/23`、`219.220.220.0/22`、`180.169.49.128/25`、`116.247.126.120/29`、`116.236.209.128/26`、`116.236.209.192/26`、`116.228.3.0/28`、`116.228.241.0/24`、`101.230.76.128/25`、`114.94.170.64/26`、`2408:860c:0:9300::/56`、`2408:860c:91::/48`、`2408:860c:40::/48`、`2001:da8:8007::/48`、`240c:0704::/32`、`240e:0688:0044::/48`、`240e:0688:0043::/48`、`240e:0688:0048::/48`。命中后跳过 IP 频控与 IP 验证码（校园网共享 NAT，不能按单 IP 计），但仍受学工号冷却、字段校验与蜜罐约束。IPv4 网段按前缀归一化（如 `58.246.50.1/25` 等价于 `58.246.50.0/25`），支持压缩写法的 IPv6、zone id 与 IPv4-mapped IPv6。
- 键不存在按空数据处理；键存在但形状不对（`repair:orders` 不是数组、`repair:rate` 不是对象）视为数据损坏，直接返回 500 `服务暂时不可用`，日志只记录简短原因，不记录请求体与个人信息。
- KV 为最终一致（约 60 秒同步）。`activities:index`、`repair:index`、`repair:rate` 仍是整键读改写、不是事务：并发提交或后台同时处理时，索引 / 计数可能互相覆盖；`activity:<id>`、`repair:<id>` 各自独立，不会互相覆盖，极端情况下可能出现索引写失败留下的孤儿单条键（不可见，后续同 id 写入会覆盖）。不提供强一致保证。

`/api/repair/*` 的 CORS 与活动接口一致：仅在 `Origin` 匹配 `SITE_URL` 时回显来源，允许 `Content-Type, Authorization`，`OPTIONS` 返回 204。所有响应设置 `Cache-Control: no-store`。

## 图片与存储管理

实现：`src/lib/api/upload.ts`、`src/lib/api/storage.ts`、`cloud-functions/api/activity-image.js`、`cloud-functions/api/storage.js`。

| 方法与路径 | 认证 | 请求字段 |
|---|---|---|
| `POST /api/activity-image` | 管理 Bearer | multipart 字段 `file`，或 JSON `{"dataUrl":"data:image/png;base64,<图片内容>"}` |
| `GET /api/activity-image` | 公开 | 查询参数 `key`，必须是合法 `covers/…` 键；无请求体 |
| `GET /api/storage` | 管理 Bearer | 可选 `withSize=1`，无请求体 |
| `DELETE /api/storage` | 管理 Bearer | 必填查询参数 `key`，只能删除 `covers/` 文件；无请求体 |

上传只接受真实 JPEG / PNG / WebP / GIF，图片上限为 `500 * 1024` 字节；声明请求体超过 2 MiB 返回 413。前端允许选择最多 20 MiB 原图，并在上传前尝试压缩，GIF 保留原样；20 MiB 不是服务端上传额度。成功响应示例：

```json
{"ret":0,"url":"/api/activity-image?key=covers%2Fexample.jpg","key":"covers/example.jpg"}
```

图片 GET 成功返回二进制，例如 `HTTP 200`、`Content-Type: image/jpeg`，并带 `X-Content-Type-Options: nosniff`、`Cache-Control: public, max-age=31536000, immutable`；非法键返回 400，文件不存在返回 404，错误响应不缓存。

存储 GET 最多列出 500 个条目；`withSize=1` 最多查询前 50 个文件的大小，其余或查询失败时 `size` 为 null。前端 `listBlobs()` 默认请求大小。响应示例：

```json
{"ret":0,"data":{"blobs":[{"key":"covers/example.jpg","size":1024}],"total":1,"truncated":false}}
```

DELETE 成功为 `{"ret":0,"msg":"deleted","data":{"key":"covers/example.jpg"}}`。服务端读取 `activities:index` 的 `cover` 与 `imageKeys` 核对公开内容与草稿的图片引用；被引用时返回 409，例如：

```json
{"ret":1,"msg":"该文件被 1 条内容引用，禁止删除","data":{"refs":[{"id":1,"title":"活动示例"}]}}
```

无法完成引用校验时返回 502 和 `引用校验失败，已取消删除`，不会据此前端状态直接放行。

## AI 检测助手

实现：`src/lib/api/aiDetect.ts`、`cloud-functions/api/ai-detect.js`。

- 方法与路径：`POST /api/ai-detect`。
- 认证：有效 `cic_session`，前端使用 `credentials: 'include'`；不以管理员 Bearer 代替登录。
- JSON 字段：`text` 为必填字符串，去除首尾空白后不能为空且最多 5000 个 JavaScript 字符串长度单位；`isMerge` 可选，仅值为 false 时关闭合并段落，默认 true。请求体最多 64 KiB。

请求示例：

```json
{"text":"这是需要检测的示例文本。","isMerge":false}
```

响应结构示例（数值仅为示意）：

```json
{"ret":0,"data":{"status":"success","softmaxConfidence":0.1,"ratioConfidence":0.1,"labelsRatio":{"human":1,"ai":0,"suspect":0},"segments":[{"text":"这是需要检测的示例文本。","label":0,"conf":0.1,"order":0,"position":[0,14]}],"usage":{"totalTokens":10,"makersTokens":10}}}
```

服务端将上游蛇形字段转为上述驼峰字段，标签 0 / 1 / 2 对应人工 / AI / 疑似 AI。未登录返回 401；参数错误 400；请求体过大 413；上游限流 429；上游故障或响应异常 502；超时 504。配置缺失先返回 500。服务端上游超时 25 秒，前端等待上限 30 秒；上游密钥仅留在服务端。

## 外部公告源

实现：`src/lib/api/externalFeed.ts`、`src/lib/api/campusNotice.ts`。以下均为公开 GET，无请求体、无本站认证，显式不携带 Cookie。示例为前端可解析的数据结构，不是实时数据。

| 默认地址 | 可覆盖的构建变量 | 前端等待上限 |
|---|---|---|
| `https://ai.ecustcic.com/api/public/notices` | `VUE_APP_AI_FEED_URL` | 2500 ms |
| `https://news.bestzyq.cn/news.json` | `VUE_APP_CAMPUS_NOTICE_URL` | 4000 ms |

AI 公告源的响应必须包含 `items` 数组；有效条目需有标题、日期和 HTTP(S) `url`，`id/summary` 可选：

```json
{"items":[{"id":1,"title":"网关维护公告","date":"2026-12-04","summary":"维护说明","url":"https://ai.ecustcic.com/"}]}
```

校园通知兼容数组本体或 `items` 包装；标题与 HTTP(S) `link` 必需，`url` 可作为 `link` 的回退，日期与来源可空：

```json
{"items":[{"title":"校园通知示例","link":"https://www.ecust.edu.cn/","date":"2026-12-04","source":"学校"}]}
```

前端将日期归一化，校园通知按日期倒序，AI 公告交由调用页面合并排序。网络、超时、CORS 或格式解析失败均降级为空列表。替换上游地址时仍需由上游提供可用的 CORS 响应。

## 交流群目录

实现：`src/lib/api/feishuGroups.ts`、`src/components/GroupDirectory.tsx`。`/e-sports/detail` 在浏览器中直连飞书网关读取多维表格，失败时回落到 `src/lib/data/qqGroups.ts` 的离线清单。以下为公开 GET/POST，无本站认证，显式不携带 Cookie；成功结果写入 `sessionStorage`（键 `cic:qq-groups:v1`，10 分钟有效），仅保存已脱敏的群名、群号、简介、类别、加群链接与人数。

| 调用 | 用途 | 前端等待上限 |
|---|---|---|
| `POST https://feishuapi.bestzyq.cn/open-apis/auth/v3/tenant_access_token/internal` | 用应用凭据换取租户令牌 | 8000 ms（合并计） |
| `POST https://feishuapi.bestzyq.cn/open-apis/bitable/v1/apps/{app_token}/tables/{table}/records/search` | 分页读取群记录，`page_size=100`，最多 10 页 | 同上 |

默认应用与表单项：

```text
app_id: cli_a8f1d48265fc500e
app_token: Y9HBbtQoxawALxs3XK8cOY9pn8g
table_id: tblVq51wR2ZPVax4
```

`app_secret` 可通过构建变量覆盖，未配置时使用仓库内置的网关应用凭据；该凭据只存在于前端构建产物，需在飞书侧限制其可访问的数据表范围。请求只取 `是否可信 === true` 且 `QQ群号` 为 5–12 位数字的记录：

| 飞书字段 | 转换后字段 | 说明 |
|---|---|---|
| `QQ群号` | `id` | 字符串群号，同时用作 QQ 群头像地址 |
| `群名称` | `name` | 富文本数组拼接；为空时回退到描述或 `QQ 群 <群号>` |
| `描述` | `description` | 富文本数组拼接；与群名称相同时置空 |
| `类别` | `category` | 映射到 `game` / `study` / `tech` / `social` / `area` / `school`，未知值落到 `social` |
| `加群链接` | `url` | 只接受 HTTP(S) 链接；缺失时只展示复制群号 |
| `群人数` | `memberCount` / `maxMemberCount` | 解析 `现有人数/上限`；任一项无效时展示「信息不完整」 |

返回给组件的结构（人数缺失时为 0）：

```json
{"id":"615374518","name":"CIC计算机信息交流协会①群","description":"CIC计算机信息交流协会①群","category":"study","url":"https://qm.qq.com/q/EgVxJiI9TG","memberCount":1792,"maxMemberCount":2000,"complete":true}
```

令牌、分页、网络或 CORS 任一失败时整批回落到离线清单，页面提示「未能加载最新的群人数与群简介」。离线清单不请求第三方，人数与简介为空；新增群仍需提交官方表单后更新 `qqGroups.ts`。头像来自 `https://p.qlogo.cn/gh/<群号>/<群号>/640`，加载失败时显示按类别区分的占位图标。

## AI 操练场的直连边界

实现：`src/lib/api/aiPlayground.ts`。默认 Base URL 为 `https://ai.ecustcic.com/api/v1`，由用户在页面中配置；配置和用户 API Key 可以保存在该浏览器的 localStorage，不属于 `adminAuth.ts` 的内存令牌缓存。

| 方法与默认路径 | 请求字段 | 认证与响应结构示例 |
|---|---|---|
| `GET https://ai.ecustcic.com/api/v1/models` | 无请求体 | 用户 Key（填写时发送 Bearer 与 `x-api-key`）；支持 `{"data":[{"id":"example-model"}]}`，也兼容 `models` 或数组本体 |
| `POST https://ai.ecustcic.com/api/v1/chat/completions` | JSON：`model`、`messages`，启用流式时追加 `stream: true`，以及用户启用的采样参数 | 同上；非流式可解析 `{"choices":[{"message":{"content":"示例回答"}}]}` |

普通模式请求体示例：

```json
{"model":"example-model","messages":[{"role":"user","content":"你好"}]}
```

流式模式读取 SSE，例如 `data: {"choices":[{"delta":{"content":"示例回答"}}]}`。自定义模式使用用户指定的完整 HTTP(S) URL 与请求体模板，不自动追加 `/chat/completions`；响应文本提取按配置执行。这里记录浏览器调用约定，供应商权限、模型可用性和跨域支持由目标服务决定。

## 内容依据与验证边界

构建与部署说明依据根目录 `package.json`、`astro.config.mjs`、`edgeone.json`、`.cnb.yml`、`docs/astro.config.mjs` 和 `scripts/`；接口说明依据各节列出的实际前端调用封装与函数实现。

命令与接口示例用于说明当前约定；实际验证以执行记录为准。
