// 电竞部荣誉与媒体报道：来源为公开新闻（原 src/data/esportsHonors.js）
export interface Achievement { year: string; event: string; game: string; award: string; detail: string; source: string; link: string }
export interface MediaCoverage { year: string; source: string; title: string; summary: string; tag: string; link: string }

export const achievements: Achievement[] = [
  {
    "year": "2018",
    "event": "中国大学生电子竞技联赛（UCL）",
    "game": "穿越火线：枪战王者",
    "award": "东部赛区冠军",
    "detail": "东部赛区决赛以 2:0 击败东南大学，晋级全国总决赛。队员们通过校内电竞社得知赛事后自发组队，磨合一年有余；颁奖现场照片被收录进澎湃新闻《1978-2018 上海市民生活记忆·口述｜“电竞之都”》专题。",
    "source": "荔枝网",
    "link": "https://news.jstv.com/a/20180422/1524395852876.shtml"
  },
  {
    "year": "2023.12",
    "event": "上海高校电竞挑战赛（第三届）",
    "game": "DOTA2",
    "award": "总决赛冠军",
    "detail": "由本科生、硕士、博士生混编的华东理工大学战队，决赛以 2:0 击败全员硕博组成的复旦大学“dodo”战队，被媒体称为“学霸之战”。",
    "source": "中国新闻网",
    "link": "https://www.toutiao.com/article/7311585206417654323/"
  },
  {
    "year": "2024",
    "event": "iQOO 杯上海市赛",
    "game": "王者荣耀",
    "award": "冠军",
    "detail": "HLT0 系战队夺得 2024 iQOO 杯上海市赛王者荣耀项目冠军。",
    "source": "今日头条",
    "link": "https://m.toutiao.com/article/7589935283127304742/"
  },
  {
    "year": "2024",
    "event": "IEF 国际数字体育娱乐节",
    "game": "王者荣耀",
    "award": "全国四强",
    "detail": "华理王者荣耀战队在 IEF 国际数字体育娱乐节中晋级全国四强。",
    "source": "今日头条",
    "link": "https://m.toutiao.com/article/7589935283127304742/"
  },
  {
    "year": "2024.6",
    "event": "杨浦区运动会高校联盟系列赛（“电竞风云”）",
    "game": "DOTA2",
    "award": "项目冠军",
    "detail": "决赛对阵同济大学，双方打满 BO3，华理战队在决胜局第 49 分钟攻破同济大学最后一路高地，以 2:1 逆转取胜。亚运冠军路垚（Maybe）担任嘉宾解说。",
    "source": "杨浦区政府网",
    "link": "https://www.shyp.gov.cn/shypq/xwzx-bmdt/20240605/456621.html"
  },
  {
    "year": "2024.12",
    "event": "上海高校电竞挑战赛（第四届）",
    "game": "DOTA2",
    "award": "总决赛冠军（卫冕）",
    "detail": "“沪上OG”战队从全市 31 所高校、160 余支报名战队中突围，决赛历经近三小时鏖战胜上海理工大学“极速风暴”，成为该赛事历史上首个卫冕冠军，队中四人是 2023 年夺冠成员。",
    "source": "文汇报",
    "link": "https://www.whb.cn/commonDetail/962605"
  },
  {
    "year": "2024.12",
    "event": "上海高校电竞挑战赛（第四届）",
    "game": "王者荣耀",
    "award": "亚军",
    "detail": "“HLT0.5”战队一路闯入总决赛，最终 0:2 不敌上海师范大学天华学院“入机”战队，夺得该赛事王者荣耀项目亚军。",
    "source": "文汇报",
    "link": "https://www.whb.cn/commonDetail/962605"
  },
  {
    "year": "2025.7",
    "event": "iQOO 2025 高校春季赛上海总决赛",
    "game": "王者荣耀",
    "award": "上海赛区冠军",
    "detail": "HLT0 战队在上海总决赛中力克强敌加冕春季赛冠军。",
    "source": "iQOO 赛事官方",
    "link": "https://www.honghanda.com/zh/49898.html"
  },
  {
    "year": "2025.12",
    "event": "上海高校电竞挑战赛（第五届）",
    "game": "王者荣耀",
    "award": "总决赛冠军",
    "detail": "HLT0 战队在闵行星环中心的总决赛中，以不到 20 分钟的时间直落两局战胜复旦大学“卿云上”战队。",
    "source": "中国新闻网",
    "link": "https://www.sh.chinanews.com.cn/tiyu/2025-12-14/143321.shtml"
  }
]

export const mediaCoverage: MediaCoverage[] = [
  {
    "year": "2018",
    "source": "上观新闻",
    "title": "上海高校电竞社团调查：职业打游戏，反倒戒网瘾，可能吗？",
    "summary": "报道记录了华理电竞社早期（2016 年前后）的运营状态。时任社长顾思源把沉迷游戏、挂了 20 多个学分的师兄拉去职业俱乐部青训队陪练，师兄仅仅坚持了 4 天每天 12 小时的正常强度训练，便主动回归学业，体现了电竞社理性、健康的社团文化。",
    "tag": "社团文化",
    "link": "https://www.shobserver.com/wx/detail.do?id=118152"
  },
  {
    "year": "2018",
    "source": "澎湃新闻",
    "title": "1978-2018 上海市民生活记忆·口述｜“电竞之都”",
    "summary": "华理电竞社前社长顾思源（1997 年生）受邀口述社团发展：大一下学期当选社长，恰逢国内电竞资本涌入、行业活跃的时期，社团办赛频繁起步顺利。文中配图正是 2018 年中国大学生电子竞技联赛华理电竞代表队全体参赛人员合影。",
    "tag": "口述历史",
    "link": "https://m.thepaper.cn/newsDetail_forward_2593764"
  },
  {
    "year": "2026.10",
    "source": "华东理工大学商学院",
    "title": "产教融合与校友协同育人座谈会召开",
    "summary": "华理多名校友活跃在游戏电竞产业一线：AG电竞集团董事长乐可登（2001 级金融专业校友）、假面科技董事长徐伟凡（2007 级信息管理专业校友）受邀返校参与产教融合与校友协同育人座谈会，与在校师生交流行业前沿动态。",
    "tag": "校友动态",
    "link": "https://bs.ecust.edu.cn/cms/ecust/xyzx/zxdt/517909715681284.html"
  },
  {
    "year": "2026.7",
    "source": "澎湃新闻",
    "title": "在这里，电竞不只为了赢，更是关于成长和未来的破壁实验",
    "summary": "华理电竞社受邀参加 2026 卓威高校电竞文化节（101 所高校电竞社代表与会），负责人彭杰分享办赛经验：针对校内玩家水平参差不齐、纯竞技赛参与度有限的痛点，首创将校内赛事划分为“竞技性、娱乐性和休闲性”三大类，成功扩大社团受众面、提升校园活跃度。",
    "tag": "办赛创新",
    "link": "https://www.thepaper.cn/newsDetail_forward_33766771"
  }
]
