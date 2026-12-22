// 电竞热门游戏介绍
export interface EsportsGame { id: string; name: string; logo: string; banner: string; description: string; category: string; qqGroup: string; url?: string }

export const esportsGames: EsportsGame[] = [
  {
    "id": "mc",
    "name": "我的世界",
    "logo": "/img/games/mc-logo.svg",
    "banner": "/img/games/mc-banner.webp",
    "description": "《我的世界》是一款风靡全球的沙盒建造游戏，由瑞典开发商Mojang Studios开发。玩家可以在一个由方块组成的开放世界中自由探索、采集资源、建造建筑、合成工具，并与生物互动。",
    "category": "平台：PC/主机/手机等 | 特色：像素风、无限创造、多人联机",
    "qqGroup": "https://qm.qq.com/q/jqFxBzF8gU",
    "url": "https://mc.ecustvr.top"
  },
  {
    "id": "lol",
    "name": "英雄联盟",
    "logo": "/img/games/lol-logo.webp",
    "banner": "/img/games/lol-banner.webp",
    "description": "《英雄联盟》（简称“LOL”）是由美国拳头游戏（Riot Games）开发、中国大陆地区腾讯游戏代理运营的英雄对战MOBA竞技网游。",
    "category": "平台：PC/主机/手机等 | 特色：MOBA、竞技、多人联机",
    "qqGroup": "https://qm.qq.com/q/DhxYVixujS"
  }
]
