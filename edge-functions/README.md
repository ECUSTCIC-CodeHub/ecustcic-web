// EdgeOne Pages KV 存储使用说明
// ============================================================
//
// 本项目计划使用 EdgeOne Pages 的 KV Storage 复活活动后端，
// 用于首页"活动更新"模块和 /activity/:id 详情页。
//
// ## 控制台一次性配置（必须先完成，代码才能工作）
//
// 1. 登录 https://console.cloud.tencent.com/edgeone/pages
// 2. 进入「KV 存储」页面 → 点击「立即开通」（免费版含 1 GB 存储）
// 3. 创建命名空间，名称建议：ecustcic_activities
//    （命名空间名仅支持字母、数字、下划线，不支持连字符）
// 4. 将命名空间绑定到本项目（ecustcic-web），
//    变量名必须填：activities_kv（与 edge-functions 中代码引用一致）
//    同一个命名空间同时存放活动（activities:index + activity:<id>）与报修
//    数据（repair:index + repair:<id> + repair:rate），不需要新增绑定；
//    旧版单键 activities:list / repair:orders 只用于迁移，迁移后会被删除
// 5. 在项目的「环境变量」中添加：
//    OAUTH_STATE_SECRET = <随机长字符串，必填>
//    （会话与管理令牌的签名密钥；未配置时 /api/auth/* 直接返回 500）
//    SITE_URL = https://www.ecustcic.com （必填，用于拼 redirect_uri 与 CORS 白名单）
//    MACHINE_TOKEN = <自定义一串随机字符串，可选>
//    （仅供运维脚本/CI 使用的机器凭证，不再下发给浏览器；
//      旧的 ADMIN_TOKEN 变量已废弃，历史上外泄过，必须轮换）
//    （后台的管理令牌由 GET /api/auth/token 用登录会话签发，2 小时过期）
//
// ## 本项目使用的接口
//
//   GET  /api/activity/all                    内容列表（默认只返回未隐藏条目，按日期倒序）
//        ?kind=activity|news                  按类型过滤（缺省 activity 兼容老数据）
//        ?limit=9                             限制条数
//        ?includeHidden=1                     含隐藏条目（需 Authorization: Bearer <管理令牌>）
//   GET  /api/activity/detail?id=xxx          单条详情（隐藏条目同样需要 token）
//   POST /api/activity/all                    新增/更新（需 Authorization: Bearer <管理令牌>）
//   DELETE /api/activity/detail?id=xxx        删除（同样需鉴权）
//   POST   /api/activity/migrate              旧版单键迁移为索引 + 单条键（需鉴权，幂等）
//
// 存储：activities:index 存列表元数据（含 hasContent / excerpt / imageKeys），
//       activity:<id> 存完整记录（含 content）。列表接口不返回正文，详情才返回；
//       迁移短期键：activities:migrating（租约，60 秒）、activities:migrateFailed（失败冷却，30 秒）
//       旧键 activities:list 只在写入口或 POST /api/activity/migrate 时迁移；
//       读接口只做内存转换、不写 KV。迁移用租约键 activities:migrating（60 秒）
//       与失败冷却键 activities:migrateFailed（30 秒），迁移期间写入返回 503。
// 数据字段：
//   id / kind / title / date / author
//   cover    封面 URL，可空（首页列表不使用封面，详情页与活动回顾卡片使用）
//   summary  列表摘要，可空（后台列表另用服务端生成的 excerpt 兜底）
//   content  Markdown 正文
//   link     非空即外链型条目，前台卡片直接跳转该地址（如「MC服务器上线」）
//   hidden   是否在前台隐藏（草稿/下架）
//
// 所有接口返回 { ret: 0, data: ... } 或 { ret: 1, msg: '...' }，
// 与原后端 /api/activity/* 的响应结构保持兼容。
//
// ## 报修接口（/api/repair/*）
//
// 实现：edge-functions/api/repair/[action].js
//
//   GET    /api/repair/challenge              算术验证码（公开，token 有效期 5 分钟）
//   POST   /api/repair/new                    提交报修单（公开）
//   GET    /api/repair/list                   列表（?status=pending|processing|done|all
//                                             &keyword=&from=&to=&limit=&offset=，需管理令牌；
//                                             from/to 为北京时间 YYYY-MM-DD（含首尾），
//                                             limit 缺省 50、最大 200，offset 缺省 0）
//   POST   /api/repair/update                 更新状态 / 处理备注（需管理令牌，仅接受 JSON）
//   DELETE /api/repair/detail?id=xxx          删除（需管理令牌）
//   POST   /api/repair/batch                  批量改状态（JSON { ids, status }，≤200 条，需管理令牌）
//   DELETE /api/repair/batch?ids=1,2          批量删除（≤200 条，需管理令牌）
//   POST   /api/repair/migrate                旧版单键迁移为索引 + 单条键（需管理令牌，幂等）
//
// KV 键（与活动共用 activities_kv 命名空间）：
//   repair:index   列表元数据，新单在前，最多保留 2000 条，超出丢弃最旧记录并同步删单条键
//   repair:<id>    单条完整记录；列表只对当前页并发读取（每批最多 25 个请求）
//   repair:rate    { [ipHash]: [时间戳, ...] }，写入前清理 1 小时前的条目
//   迁移短期键：repair:migrating（租约，60 秒）、repair:migrateFailed（失败冷却，30 秒）
//   旧键 repair:orders 只在写入口或 POST /api/repair/migrate 时迁移；读接口只做内存转换、
//   不写 KV。迁移用租约键 repair:migrating 与 30 秒失败冷却，迁移期间写入返回 503
//
// 限制：同一学工号 10 分钟内再次提交需要验证码（提示「该学工号刚刚提交过报修，
// 无需重复提交」）；非白名单 IP 10 分钟内已有成功提交时再次提交也要验证码
// （提示「该网络刚刚提交过报修，请填写验证码后继续」）；同一 ipHash 10 分钟内
// 最多提交 15 次（校园网 NAT 共享出口 IP，阈值不宜再收紧）。校园网出口网段
// 白名单（TRUSTED_CIDRS）跳过 IP 频控与 IP 验证码，但不能绕过学工号冷却、
// 字段校验与蜜罐。取不到客户端 IP 时回落到共享桶 unknown，阈值放宽到 30 次，
// 且不启用 IP 验证码（避免把所有用户当成同一个 IP）。website 蜜罐字段非空时
// 返回成功形状（id 为空串）但不落库。ipHash 取 eo-connecting-ip、x-real-ip、
// x-forwarded-for 最后一段中的第一个可用值，是客户端 IP 的 SHA-256 前 32 位，
// 只用于服务端频控，绝不出现在任何响应里。
//
// 健壮性：POST /api/repair/new 与 /update 只接受 application/json（允许 charset），
// 否则 415 请求格式错误；键存在但值形状损坏（orders 不是数组、rate 不是对象）
// 视为数据损坏，直接 500 服务暂时不可用，不静默当成空数据；日志只打简短原因，
// 不打印请求体与个人信息。
//
// ## 写入示例（ curl ）
//
//   curl -X POST https://www.ecustcic.com/api/activity/all \
//     -H "Content-Type: application/json" \
//     -H "Authorization: Bearer <MACHINE_TOKEN 或 /api/auth/token 签发的管理令牌>" \
//     -d '{
//       "kind": "activity",
//       "title": "2026年迎新义诊活动",
//       "date": "2026-09-15",
//       "author": "服务部",
//       "cover": "",
//       "summary": "面向新生的免费义诊",
//       "content": "# 活动详情\n...",
//       "link": "",
//       "hidden": false
//     }'
//
// ## 注意事项
//
// - KV 为最终一致（≤ 60 秒全球同步），更新后极短时间内可能读到旧值
// - activities:index、repair:index、repair:rate 都是整键读改写，不是事务：
//   并发提交或后台同时处理时，后写入的一方会覆盖前一次的结果；activity:<id>、
//   repair:<id> 各自独立不会互相覆盖，极端情况下可能留下索引写失败导致的孤儿单条键
// - 报修与活动两个函数里的 isAdmin / corsHeaders / HMAC 工具同构，
//   修改鉴权或 CORS 时必须同步（两套运行时，暂不抽公共模块）
// - 客户端 IP 依次取 eo-connecting-ip、x-real-ip、x-forwarded-for 最后一段；
//   三者都缺失时回落到共享频控桶。首次请求会打一条 info 日志记录实际命中的头名
//   （不含 IP），上线后据此确认平台注入了哪个头
// - 写入频率：首页每 5-10 分钟轮询一次足够，避免高频读（KV 无需担心，
//   但 edge function 有 CPU 200ms 限制，本用例足够）
// - 本地开发：edgeone pages link 绑定项目后，edgeone pages dev 即可本地测试
// - 旧数据迁移：部署后建议先调用 POST /api/activity/migrate 与 POST /api/repair/migrate
//   （带管理令牌）完成迁移，再放开写入；迁移进行中或失败冷却期内写入返回 503，
//   读接口不受影响（索引缺失时按旧数组内存返回）
//