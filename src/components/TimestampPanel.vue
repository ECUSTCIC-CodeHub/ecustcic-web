<template>
  <section class="codec-panel cic-card cic-card-static">
    <header class="panel-head">
      <div class="panel-id">
        <h2 class="panel-title">Unix 时间戳</h2>
        <p class="panel-desc">时间戳与日期时间互转：纯数字按量级判断单位，10 位以内视为秒，更长的视为毫秒。</p>
      </div>
      <div class="now-box">
        <span class="now-label">当前本地时间</span>
        <span class="now-value">{{ nowLocal }}</span>
      </div>
    </header>

    <div class="field">
      <div class="field-head">
        <label for="ts-input">时间戳或日期时间</label>
        <span class="field-note">例如 1796264000、1796264000123、2026-12-04 23:10:00</span>
      </div>
      <div class="input-row">
        <input
          id="ts-input"
          v-model="input"
          type="text"
          class="ts-input"
          spellcheck="false"
          placeholder="输入时间戳或日期时间"
        />
        <button type="button" class="btn btn-cic btn-sm" @click="useNow">
          <i class="fas fa-clock"></i> 使用当前时间
        </button>
        <button type="button" class="ghost-btn" :disabled="!input" @click="input = ''">
          <i class="fas fa-eraser"></i> 清空
        </button>
      </div>
      <p v-if="error" class="error-text" role="alert">
        <i class="fas fa-circle-exclamation mr-1"></i>{{ error }}
      </p>
    </div>

    <div v-if="info" class="result-grid">
      <div v-for="row in rows" :key="row.label" class="result-item">
        <div class="result-head">
          <span class="result-label">{{ row.label }}</span>
          <button
            type="button"
            class="copy-btn"
            :title="'复制' + row.label"
            :aria-label="'复制' + row.label"
            @click="copyRow(row)"
          ><i class="fas" :class="copiedLabel === row.label ? 'fa-check' : 'fa-copy'"></i></button>
        </div>
        <code class="result-value">{{ row.value }}</code>
      </div>
    </div>

    <p v-if="copyError" class="error-text" role="alert">
      <i class="fas fa-circle-exclamation mr-1"></i>{{ copyError }}
    </p>

    <p class="ts-note">
      <i class="fas fa-circle-info mr-1"></i>
      本地时间按浏览器所在时区显示；日期时间输入按本地时区解析，带 Z 或时区偏移的字符串按字面时区解析。
    </p>
  </section>
</template>

<script>
import { copyText } from '@/utils/clipboard.mjs';
import { parseTimestamp, timestampInfo, formatLocal } from '@/utils/codec.mjs';

export default {
  name: 'timestamp-panel',
  props: {
    // 面板用 v-show 常驻，隐藏时停掉每秒刷新
    visible: { type: Boolean, default: true }
  },
  data() {
    return {
      input: String(Math.floor(Date.now() / 1000)),
      now: Date.now(),
      copiedLabel: '',
      copiedTimer: null,
      copyError: '',
      timer: null
    };
  },
  computed: {
    nowLocal() {
      return formatLocal(this.now);
    },
    parsed() {
      if (!String(this.input).trim()) return { ok: false, error: '' };
      try {
        return { ok: true, ms: parseTimestamp(this.input) };
      } catch (e) {
        return { ok: false, error: e.message || '时间格式无法识别' };
      }
    },
    error() {
      if (!this.parsed.ok) return this.parsed.error;
      // 解析通过但格式化失败（理论上被范围校验挡住）也要给出提示，而不是静默空白
      if (!this.info) return '时间无法格式化，请检查输入';
      return '';
    },
    info() {
      if (!this.parsed.ok) return null;
      try {
        return timestampInfo(this.parsed.ms, this.now);
      } catch (e) {
        return null;
      }
    },
    rows() {
      if (!this.info) return [];
      return [
        { label: '秒级时间戳', value: String(this.info.seconds) },
        { label: '毫秒级时间戳', value: String(this.info.millis) },
        { label: '本地时间', value: this.info.local },
        { label: 'UTC 时间', value: this.info.utc },
        { label: 'ISO 8601', value: this.info.iso },
        { label: '相对现在', value: this.info.relative }
      ];
    }
  },
  watch: {
    visible(on) {
      if (on) {
        this.now = Date.now();
        this.startTimer();
      } else {
        this.stopTimer();
      }
    }
  },
  created() {
    if (this.visible) this.startTimer();
  },
  beforeUnmount() {
    this.stopTimer();
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
  },
  methods: {
    // 每秒刷新，让「当前时间」与「相对现在」保持准确
    startTimer() {
      if (this.timer) return;
      this.timer = setInterval(() => {
        this.now = Date.now();
      }, 1000);
    },
    stopTimer() {
      if (!this.timer) return;
      clearInterval(this.timer);
      this.timer = null;
    },
    useNow() {
      this.input = String(Math.floor(Date.now() / 1000));
    },
    copyRow(row) {
      copyText(row.value)
        .then(ok => {
          if (!ok) {
            this.copyError = '复制失败，请手动选中该行文本复制';
            return;
          }
          this.copyError = '';
          this.copiedLabel = row.label;
          if (this.copiedTimer) clearTimeout(this.copiedTimer);
          this.copiedTimer = setTimeout(() => {
            this.copiedLabel = '';
            this.copiedTimer = null;
          }, 1600);
        })
        .catch(() => {
          this.copyError = '复制失败，请手动选中该行文本复制';
        });
    }
  }
};
</script>

<style scoped src="../assets/css/codec-panel.css"></style>

<style scoped>
.now-box {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.15rem;
  padding: 0.45rem 0.75rem;
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
  border: 1px solid var(--line);
}

.now-label {
  font-size: 0.68rem;
  color: var(--ink-muted);
}

.now-value {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--ink);
}

.field {
  margin-bottom: 1rem;
}

.field-note {
  font-size: 0.72rem;
  color: var(--ink-muted);
}

.input-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.ts-input {
  flex: 1;
  min-width: 220px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
  padding: 0.55rem 0.8rem;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 0.85rem;
  color: var(--ink);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background 0.18s ease;
}

.ts-input:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--surface);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.input-row .btn-cic {
  padding: 0.4rem 1rem;
  font-size: 0.82rem;
}

.result-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 0.7rem;
}

.result-item {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
  padding: 0.6rem 0.75rem;
}

.result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
}

.result-label {
  font-size: 0.74rem;
  color: var(--ink-muted);
}

.copy-btn {
  border: 0;
  background: transparent;
  color: var(--ink-muted);
  font-size: 0.72rem;
  width: 24px;
  height: 24px;
  border-radius: 5px;
  cursor: pointer;
  transition: all 0.18s ease;
}

.copy-btn:hover {
  background: var(--surface);
  color: var(--accent-dark);
}

.result-value {
  display: block;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 0.82rem;
  color: var(--ink);
  word-break: break-all;
  background: transparent;
  padding: 0;
}

.ts-note {
  margin: 1rem 0 0;
  font-size: 0.75rem;
  line-height: 1.6;
  color: var(--ink-muted);
}

@media (max-width: 575.98px) {
  .now-box {
    align-items: flex-start;
  }
}
</style>