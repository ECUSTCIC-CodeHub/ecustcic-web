<template>
  <div class="codec-page" :style="{ '--codec-nav-top': navOffset + 'px' }">
    <div class="ai-head">
      <div class="container">
        <router-link :to="{ name: 'service' }" class="back-link">
          <i class="fas fa-arrow-left"></i> 返回工具箱
        </router-link>
        <span class="head-tag">CIC · SERVICE</span>
        <h1>编解码工具</h1>
        <p>BASE64、URL、Hex、HTML、Unicode、UTF-8、ASCII 与时间戳互转，全部在浏览器本地完成</p>
      </div>
    </div>

    <div class="container codec-body">
      <div class="codec-layout">
        <nav class="tool-nav" aria-label="选择编解码工具">
          <button
            v-for="tool in tools"
            :key="tool.key"
            type="button"
            class="tool-tab"
            :class="{ active: active === tool.key }"
            :aria-label="tool.name"
            :aria-pressed="active === tool.key ? 'true' : 'false'"
            @click="select(tool.key)"
          >
            <i :class="tool.icon"></i>
            <span>{{ tool.name }}</span>
          </button>
        </nav>

        <div class="codec-main">
          <codec-panel
            v-for="tool in pairTools"
            v-show="active === tool.key"
            :key="tool.key"
            :title="tool.title"
            :desc="tool.desc"
            :encode="tool.encode"
            :decode="tool.decode"
          />
          <timestamp-panel
            v-show="active === 'timestamp'"
            :visible="active === 'timestamp'"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import CodecPanel from '@/components/CodecPanel.vue';
import TimestampPanel from '@/components/TimestampPanel.vue';
import {
  encodeBase64,
  decodeBase64,
  encodeUrl,
  decodeUrl,
  encodeHex,
  decodeHex,
  encodeHtml,
  decodeHtml,
  encodeUnicode,
  decodeUnicode,
  encodeUtf8,
  decodeUtf8,
  encodeAscii,
  decodeAscii
} from '@/utils/codec.mjs';

export default {
  name: 'service-codec',
  components: {
    CodecPanel,
    TimestampPanel
  },
  data() {
    return {
      active: 'base64',
      // 窄屏吸顶标签条要贴在站点头栏下方，运行时量取头栏高度
      navOffset: 61,
      tools: [
        {
          key: 'base64',
          name: 'BASE64',
          icon: 'fas fa-barcode',
          title: 'BASE64 编码 / 解码',
          desc: 'UTF-8 文本与 BASE64 字符互转；解码兼容换行、URL 安全的 -_ 写法与省略的补位。',
          encode: encodeBase64,
          decode: decodeBase64
        },
        {
          key: 'url',
          name: 'URL',
          icon: 'fas fa-link',
          title: 'URL 编码 / 解码',
          desc: '按 encodeURIComponent 规则处理，空格与保留字符都会转成 %XX。',
          encode: encodeUrl,
          decode: decodeUrl
        },
        {
          key: 'hex',
          name: 'Hex',
          icon: 'fas fa-hashtag',
          title: 'Hex 编码 / 解码',
          desc: '文本与 UTF-8 字节的十六进制互转；解码接受空格、逗号以及 0x / % 前缀。',
          encode: encodeHex,
          decode: decodeHex
        },
        {
          key: 'html',
          name: 'HTML',
          icon: 'fas fa-code',
          title: 'HTML 编码 / 解码',
          desc: '转义与还原 HTML 实体（& < > " \'）；解码支持 &#123;、&#x1F600; 与常见命名实体，无法识别的原样保留。',
          encode: encodeHtml,
          decode: decodeHtml
        },
        {
          key: 'unicode',
          name: 'Unicode',
          icon: 'fas fa-language',
          title: 'Unicode 编码 / 解码',
          desc: '文本与 \\uXXXX 转义互转；增补平面字符按 UTF-16 代理对输出，解码也接受 \\u{1F600}。',
          encode: encodeUnicode,
          decode: decodeUnicode
        },
        {
          key: 'utf8',
          name: 'UTF-8',
          icon: 'fas fa-globe',
          title: 'UTF-8 编码 / 解码',
          desc: '文本与百分号形式的 UTF-8 字节互转（如 %E4%B8%AD）；解码也接受纯十六进制字节串。',
          encode: encodeUtf8,
          decode: decodeUtf8
        },
        {
          key: 'ascii',
          name: 'ASCII / Native',
          icon: 'fas fa-keyboard',
          title: 'ASCII / Native 互转',
          desc: '文本与 Unicode 码点（十进制、空格分隔）互转，解码支持 0x 前缀的十六进制码点。',
          encode: encodeAscii,
          decode: decodeAscii
        },
        {
          key: 'timestamp',
          name: '时间戳',
          icon: 'fas fa-clock'
        }
      ]
    };
  },
  computed: {
    pairTools() {
      return this.tools.filter(tool => typeof tool.encode === 'function');
    }
  },
  watch: {
    '$route.query.tool'(value) {
      const key = String(value || '');
      const valid = this.tools.some(tool => tool.key === key);
      this.active = valid ? key : 'base64';
      // 非法或为空的 tool 参数回落到默认工具，同时把地址栏里的无效值去掉
      if (!valid && 'tool' in this.$route.query) this.dropInvalidToolQuery();
      this.revealActiveTab();
    }
  },
  created() {
    const requested = String((this.$route.query && this.$route.query.tool) || '');
    if (requested && this.tools.some(tool => tool.key === requested)) {
      this.active = requested;
    } else if ('tool' in (this.$route.query || {})) {
      this.dropInvalidToolQuery();
    }
  },
  mounted() {
    this.syncNavOffset();
    window.addEventListener('resize', this.syncNavOffset);
    const navbar = document.querySelector('.navbar');
    if (navbar && typeof ResizeObserver === 'function') {
      this.navObserver = new ResizeObserver(() => this.syncNavOffset());
      this.navObserver.observe(navbar);
    }
    this.revealActiveTab();
  },
  beforeUnmount() {
    window.removeEventListener('resize', this.syncNavOffset);
    if (this.navObserver) {
      this.navObserver.disconnect();
      this.navObserver = null;
    }
  },
  methods: {
    syncNavOffset() {
      const navbar = document.querySelector('.navbar');
      if (navbar) this.navOffset = Math.round(navbar.getBoundingClientRect().height);
    },
    // 窄屏标签条横向滚动时，把当前工具滚入可视区
    revealActiveTab() {
      this.$nextTick(() => {
        if (!this.$el || !this.$el.querySelector) return;
        const tab = this.$el.querySelector('.tool-tab.active');
        if (tab) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    },
    dropInvalidToolQuery() {
      const query = Object.assign({}, this.$route.query);
      delete query.tool;
      this.$router.replace({ query, hash: this.$route.hash }).catch(() => {});
    },
    select(key) {
      this.active = key;
      this.revealActiveTab();
      if (String(this.$route.query.tool || '') === key) return;
      // 写回地址栏，方便把当前工具直接分享出去
      this.$router.replace({
        query: Object.assign({}, this.$route.query, { tool: key }),
        hash: this.$route.hash
      }).catch(() => {});
    }
  }
};
</script>

<style scoped>
.ai-head {
  padding: 2.4rem 0 2rem;
  margin-bottom: 2rem;
  background: linear-gradient(135deg, #eef6fc 0%, #e5effa 100%);
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin-bottom: 1.1rem;
  color: var(--accent-dark);
  font-size: 0.85rem;
  text-decoration: none;
}

.back-link:hover {
  color: var(--accent);
  text-decoration: none;
}

.head-tag {
  display: block;
  color: var(--accent-dark);
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  margin-bottom: 0.5rem;
}

.ai-head h1 {
  font-size: 2.1rem;
  font-weight: 700;
  color: #2c3e50;
  margin-bottom: 0.5rem;
}

.ai-head p {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.95rem;
}

@media (min-width: 992px) {
  /* 桌面端导航栏悬浮在顶部，留出高度避免遮住返回链接与标题 */
  .ai-head {
    padding-top: 5.5rem;
  }
}

.codec-body {
  max-width: 1140px;
  padding-bottom: 4rem;
  text-align: left;
}

.codec-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  align-items: start;
}

.codec-main {
  min-width: 0;
}

.tool-nav {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.45rem;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
}

.tool-tab {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-soft, #4b5563);
  font-size: 0.88rem;
  text-align: left;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}

.tool-tab i {
  width: 1.1rem;
  text-align: center;
  font-size: 0.82rem;
  color: var(--ink-muted);
}

.tool-tab:hover {
  background: var(--surface-alt);
}

.tool-tab.active {
  background: var(--accent-soft);
  border-color: rgba(11, 116, 112, 0.35);
  color: var(--accent-dark);
  font-weight: 600;
}

.tool-tab.active i {
  color: var(--accent-dark);
}

@media (min-width: 992px) {
  .codec-layout {
    grid-template-columns: 240px minmax(0, 1fr);
    gap: 1.5rem;
  }

  .tool-nav {
    position: sticky;
    top: 96px;
  }
}

/* 窄屏：工具列表改成吸顶的横向标签条，切换工具时不必先把页面滚回顶部。
   这里改回普通块流，吸顶元素的包含块才是整页内容（grid 下只会被限制在自己那一行） */
@media (max-width: 991.98px) {
  .codec-layout {
    display: block;
  }

  .tool-nav {
    position: sticky;
    /* 取站点头栏实际高度，避免头栏固定后把标签条盖住 */
    top: var(--codec-nav-top, 61px);
    z-index: 30;
    flex-direction: row;
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    margin: 0 -15px 0.9rem;
    padding: 0.45rem 12px;
    border-radius: 0;
    border-left: 0;
    border-right: 0;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .tool-nav::-webkit-scrollbar {
    display: none;
  }

  .tool-tab {
    flex: 0 0 auto;
    justify-content: center;
    padding: 0.45rem 0.7rem;
    font-size: 0.82rem;
  }
}
</style>