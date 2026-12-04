<template>
  <section class="codec-panel cic-card cic-card-static">
    <header class="panel-head">
      <div class="panel-id">
        <h2 class="panel-title">{{ title }}</h2>
        <p v-if="desc" class="panel-desc">{{ desc }}</p>
      </div>
      <div class="mode-switch" role="group" aria-label="转换方向">
        <button
          type="button"
          :class="{ on: mode === 'encode' }"
          :aria-pressed="mode === 'encode' ? 'true' : 'false'"
          @click="mode = 'encode'"
        >编码</button>
        <button
          type="button"
          :class="{ on: mode === 'decode' }"
          :aria-pressed="mode === 'decode' ? 'true' : 'false'"
          @click="mode = 'decode'"
        >解码</button>
      </div>
    </header>

    <div class="codec-fields">
      <div class="field">
        <div class="field-head">
          <label :for="inputId">{{ mode === 'encode' ? '原文' : '待解码内容' }}</label>
          <span class="char-count">{{ charCount }} 字符</span>
        </div>
        <textarea
          :id="inputId"
          v-model="input"
          class="codec-area"
          :class="{ mono: mode === 'decode' }"
          rows="7"
          spellcheck="false"
          :placeholder="mode === 'encode' ? '在此输入要编码的文本' : '在此粘贴要解码的内容'"
          :aria-label="mode === 'encode' ? '原文' : '待解码内容'"
        ></textarea>
      </div>

      <div class="field">
        <div class="field-head">
          <label :for="outputId">结果</label>
        </div>
        <textarea
          :id="outputId"
          class="codec-area"
          :class="{ mono: mode === 'encode' }"
          rows="7"
          readonly
          spellcheck="false"
          :value="result.text"
          placeholder="转换结果会实时显示在这里"
          aria-label="转换结果"
        ></textarea>
      </div>
    </div>

    <p v-if="result.error" class="error-text" role="alert">
      <i class="fas fa-circle-exclamation mr-1"></i>{{ result.error }}
    </p>

    <div class="field-actions">
      <button type="button" class="btn btn-cic btn-sm" :disabled="!result.text" @click="copy">
        <i class="fas" :class="copied ? 'fa-check' : 'fa-copy'"></i> {{ copied ? '已复制' : '复制结果' }}
      </button>
      <button type="button" class="ghost-btn" :disabled="!result.text" @click="moveToInput">
        <i class="fas fa-right-left"></i> 结果转输入
      </button>
      <button type="button" class="ghost-btn" :disabled="!input" @click="clear">
        <i class="fas fa-eraser"></i> 清空
      </button>
    </div>

    <p v-if="copyError" class="error-text" role="alert">
      <i class="fas fa-circle-exclamation mr-1"></i>{{ copyError }}
    </p>
  </section>
</template>

<script>
import { copyText } from '@/utils/clipboard.mjs';

let panelSeq = 0;

export default {
  name: 'codec-panel',
  props: {
    title: { type: String, required: true },
    desc: { type: String, default: '' },
    encode: { type: Function, required: true },
    decode: { type: Function, required: true }
  },
  data() {
    panelSeq += 1;
    return {
      seq: panelSeq,
      mode: 'encode',
      input: '',
      copied: false,
      copiedTimer: null,
      copyError: ''
    };
  },
  computed: {
    inputId() {
      return 'codec-input-' + this.seq;
    },
    outputId() {
      return 'codec-output-' + this.seq;
    },
    result() {
      if (!this.input) return { text: '', error: '' };
      const transform = this.mode === 'encode' ? this.encode : this.decode;
      try {
        return { text: String(transform(this.input)), error: '' };
      } catch (e) {
        return { text: '', error: e.message || '转换失败' };
      }
    },
    // 按码点计数，emoji 等增补平面字符只算一个
    charCount() {
      return Array.from(this.input).length;
    }
  },
  beforeUnmount() {
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
  },
  methods: {
    copy() {
      const text = this.result.text;
      if (!text) return;
      copyText(text)
        .then(ok => {
          if (!ok) {
            this.copyError = '复制失败，请手动选中结果复制';
            return;
          }
          this.copyError = '';
          this.copied = true;
          if (this.copiedTimer) clearTimeout(this.copiedTimer);
          this.copiedTimer = setTimeout(() => {
            this.copied = false;
            this.copiedTimer = null;
          }, 1600);
        })
        .catch(() => {
          this.copyError = '复制失败，请手动选中结果复制';
        });
    },
    // 把结果放回输入并翻转方向，方便连续往返验证；取值必须在翻转前完成
    moveToInput() {
      const text = this.result.text;
      if (!text) return;
      this.mode = this.mode === 'encode' ? 'decode' : 'encode';
      this.input = text;
      this.copied = false;
      this.copyError = '';
    },
    clear() {
      this.input = '';
      this.copied = false;
      this.copyError = '';
    }
  }
};
</script>

<style scoped src="../assets/css/codec-panel.css"></style>

<style scoped>
.mode-switch {
  display: inline-flex;
  flex: none;
  padding: 3px;
  border-radius: 999px;
  background: var(--surface-alt);
  border: 1px solid var(--line);
}

.mode-switch button {
  border: 0;
  background: transparent;
  color: var(--ink-muted);
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.3rem 0.95rem;
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease;
}

.mode-switch button.on {
  background: var(--accent);
  color: #fff;
}

.field {
  margin-bottom: 0;
}

/* 桌面端输入与结果并排，避免结果被挤到首屏之外 */
.codec-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1rem;
  margin-bottom: 0.9rem;
}

@media (max-width: 767.98px) {
  .codec-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}

.char-count {
  font-size: 0.72rem;
  color: var(--ink-muted);
}

.codec-area {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
  padding: 0.7rem 0.8rem;
  font-size: 0.86rem;
  line-height: 1.65;
  color: var(--ink);
  resize: vertical;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background 0.18s ease;
}

.codec-area:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--surface);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.codec-area.mono {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 0.82rem;
  word-break: break-all;
}

.codec-area[readonly] {
  background: #fff;
}

.field-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0 0 1rem;
}

.field-actions .btn-cic {
  padding: 0.4rem 1rem;
  font-size: 0.82rem;
}
</style>