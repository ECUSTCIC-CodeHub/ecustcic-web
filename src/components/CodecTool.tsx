import { useEffect, useMemo, useState } from 'react'
import { copyText } from '../lib/utils/clipboard'
import {
  encodeBase64, decodeBase64,
  encodeUrl, decodeUrl,
  encodeHex, decodeHex,
  encodeHtml, decodeHtml,
  encodeUnicode, decodeUnicode,
  encodeUtf8, decodeUtf8,
  encodeAscii, decodeAscii,
  parseTimestamp, timestampInfo, formatLocal
} from '../lib/utils/codec'
import { ArrowDownUp, Check, Copy, Eraser } from 'lucide-react'

interface PairTool {
  key: string
  name: string
  title: string
  desc: string
  encode: (text: string) => string
  decode: (text: string) => string
}

const PAIR_TOOLS: PairTool[] = [
  {
    key: 'base64',
    name: 'BASE64',
    title: 'BASE64 编码 / 解码',
    desc: 'UTF-8 文本与 BASE64 字符互转；解码兼容换行、URL 安全的 -_ 写法与省略的补位。',
    encode: encodeBase64,
    decode: decodeBase64
  },
  {
    key: 'url',
    name: 'URL',
    title: 'URL 编码 / 解码',
    desc: '按 encodeURIComponent 规则处理，空格与保留字符都会转成 %XX。',
    encode: encodeUrl,
    decode: decodeUrl
  },
  {
    key: 'hex',
    name: 'Hex',
    title: 'Hex 编码 / 解码',
    desc: '文本与 UTF-8 字节的十六进制互转；解码接受空格、逗号以及 0x / % 前缀。',
    encode: encodeHex,
    decode: decodeHex
  },
  {
    key: 'html',
    name: 'HTML',
    title: 'HTML 编码 / 解码',
    desc: '转义与还原 HTML 实体（& < > " \'）；解码支持 &#123;、&#x1F600; 与常见命名实体，无法识别的原样保留。',
    encode: encodeHtml,
    decode: decodeHtml
  },
  {
    key: 'unicode',
    name: 'Unicode',
    title: 'Unicode 编码 / 解码',
    desc: '文本与 \\uXXXX 转义互转；增补平面字符按 UTF-16 代理对输出，解码也接受 \\u{1F600}。',
    encode: encodeUnicode,
    decode: decodeUnicode
  },
  {
    key: 'utf8',
    name: 'UTF-8',
    title: 'UTF-8 编码 / 解码',
    desc: '文本与百分号形式的 UTF-8 字节互转（如 %E4%B8%AD）；解码也接受纯十六进制字节串。',
    encode: encodeUtf8,
    decode: decodeUtf8
  },
  {
    key: 'ascii',
    name: 'ASCII / Native',
    title: 'ASCII / Native 互转',
    desc: '文本与 Unicode 码点（十进制、空格分隔）互转，解码支持 0x 前缀的十六进制码点。',
    encode: encodeAscii,
    decode: decodeAscii
  }
]

const TOOL_KEYS = [...PAIR_TOOLS.map(t => t.key), 'timestamp']

function readToolFromUrl(): string {
  if (typeof window === 'undefined') return 'base64'
  const tool = new URLSearchParams(window.location.search).get('tool') || ''
  return TOOL_KEYS.includes(tool) ? tool : 'base64'
}

function CodecPairPanel({ tool }: { tool: PairTool }) {
  const [mode, setMode] = useState<'encode' | 'decode'>('encode')
  const [input, setInput] = useState('')
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  const result = useMemo(() => {
    if (!input) return { text: '', error: '' }
    try {
      return { text: String(mode === 'encode' ? tool.encode(input) : tool.decode(input)), error: '' }
    } catch (e) {
      return { text: '', error: (e as Error).message || '转换失败' }
    }
  }, [input, mode, tool])

  function copy() {
    if (!result.text) return
    copyText(result.text).then(ok => {
      if (!ok) {
        setCopyError('复制失败，请手动选中结果复制')
        return
      }
      setCopyError('')
      setCopied(true)
    })
  }

  function moveToInput() {
    if (!result.text) return
    setMode(mode === 'encode' ? 'decode' : 'encode')
    setInput(result.text)
    setCopied(false)
    setCopyError('')
  }

  return (
    <section className="card p-5 sm:p-6">
      <header>
        <h2 className="text-lg font-bold text-[var(--color-ink)]">{tool.title}</h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">{tool.desc}</p>
      </header>

      <div className="mt-4 flex gap-1 rounded-full border border-[var(--color-line)] bg-[var(--color-surface-alt)] p-1 text-sm font-medium" role="group" aria-label="编码或解码">
        {(['encode', 'decode'] as const).map(value => (
          <button
            key={value}
            type="button"
            className={`flex-1 rounded-full px-3 py-1.5 transition-colors ${
              mode === value
                ? 'bg-[var(--color-surface)] text-[var(--color-brand-dark)] shadow-[var(--shadow-soft)]'
                : 'text-[var(--color-ink-soft)]'
            }`}
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
          >
            {value === 'encode' ? '编码' : '解码'}
          </button>
        ))}
      </div>

      <div className="mt-4">
        <div className="mb-1 flex items-center justify-between text-xs text-[var(--color-ink-muted)]">
          <label htmlFor={`codec-input-${tool.key}`}>输入</label>
          <span>{Array.from(input).length} 字符</span>
        </div>
        <textarea
          id={`codec-input-${tool.key}`}
          className="field-mono field min-h-28 resize-y"
          value={input}
          spellCheck={false}
          placeholder="在此粘贴或输入文本"
          onChange={e => setInput(e.target.value)}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" onClick={moveToInput} disabled={!result.text}>
          <ArrowDownUp size={15} aria-hidden="true" /> 结果转输入并反向
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => { setInput(''); setCopied(false); setCopyError('') }}>
          <Eraser size={15} aria-hidden="true" /> 清空
        </button>
      </div>

      <div className="mt-4">
        <div className="mb-1 flex items-center justify-between text-xs text-[var(--color-ink-muted)]">
          <span>结果</span>
          <button type="button" className="inline-flex items-center gap-1 font-semibold text-[var(--color-brand-dark)] disabled:opacity-50" onClick={copy} disabled={!result.text}>
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? '已复制' : '复制'}
          </button>
        </div>
        <pre
          className="field-mono field min-h-28 overflow-x-auto whitespace-pre-wrap break-all"
          aria-live="polite"
        >{result.error ? `⚠ ${result.error}` : result.text}</pre>
        {copyError && <p className="mt-1 text-xs text-[var(--color-danger)]">{copyError}</p>}
      </div>
    </section>
  )
}

function TimestampPanel() {
  const [input, setInput] = useState(() => String(Math.floor(Date.now() / 1000)))
  const [now, setNow] = useState(() => Date.now())
  const [copiedLabel, setCopiedLabel] = useState('')

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const parsed = useMemo(() => {
    if (!input.trim()) return { ok: false as const, error: '' }
    try {
      return { ok: true as const, ms: parseTimestamp(input) }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message || '时间格式无法识别' }
    }
  }, [input])

  const info = useMemo(() => {
    if (!parsed.ok) return null
    try {
      return timestampInfo(parsed.ms, now)
    } catch {
      return null
    }
  }, [parsed, now])

  const rows = info
    ? [
        { label: '秒级时间戳', value: String(info.seconds) },
        { label: '毫秒级时间戳', value: String(info.millis) },
        { label: '本地时间', value: info.local },
        { label: 'UTC 时间', value: info.utc },
        { label: 'ISO 8601', value: info.iso },
        { label: '相对现在', value: info.relative }
      ]
    : []

  const error = !parsed.ok ? parsed.error : info ? '' : '时间无法格式化，请检查输入'

  return (
    <section className="card p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--color-ink)]">Unix 时间戳</h2>
          <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
            时间戳与日期时间互转：纯数字按量级判断单位，10 位以内视为秒，更长的视为毫秒。
          </p>
        </div>
        <div className="text-right text-xs text-[var(--color-ink-muted)]">
          <div>当前本地时间</div>
          <div className="font-mono text-sm text-[var(--color-ink)]">{formatLocal(now)}</div>
        </div>
      </header>

      <div className="mt-5">
        <label htmlFor="ts-input" className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
          时间戳或日期时间
          <span className="ml-2 text-xs font-normal text-[var(--color-ink-muted)]">例如 1796264000、1796264000123、2026-12-04 23:10:00</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="ts-input"
            className="field-mono field flex-1"
            value={input}
            spellCheck={false}
            placeholder="输入时间戳或日期时间"
            onChange={e => setInput(e.target.value)}
          />
          <button type="button" className="btn btn-primary" onClick={() => setInput(String(Math.floor(Date.now() / 1000)))}>
            使用当前时间
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setInput('')} disabled={!input}>清空</button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{error}</p>}
      </div>

      {info && (
        <dl className="mt-5 grid gap-3 sm:grid-cols-2">
          {rows.map(row => (
            <div key={row.label} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-line)] px-3 py-2">
              <div className="min-w-0">
                <dt className="text-xs text-[var(--color-ink-muted)]">{row.label}</dt>
                <dd className="font-mono text-sm break-all text-[var(--color-ink)]">{row.value}</dd>
              </div>
              <button
                type="button"
                className="shrink-0 rounded-full p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-alt)]"
                aria-label={`复制${row.label}`}
                onClick={() => copyText(row.value).then(ok => ok && setCopiedLabel(row.label))}
              >
                {copiedLabel === row.label ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              </button>
            </div>
          ))}
        </dl>
      )}

      <p className="mt-4 text-xs text-[var(--color-ink-muted)]">
        本地时间按浏览器所在时区显示；日期时间输入按本地时区解析，带 Z 或时区偏移的字符串按字面时区解析。
      </p>
    </section>
  )
}

export default function CodecTool() {
  const [active, setActive] = useState('base64')

  useEffect(() => {
    const tool = readToolFromUrl()
    setActive(tool)
    const onPop = () => setActive(readToolFromUrl())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  function select(key: string) {
    setActive(key)
    const url = new URL(window.location.href)
    url.searchParams.set('tool', key)
    window.history.replaceState({}, '', url)
  }

  const current = PAIR_TOOLS.find(t => t.key === active)

  return (
    <div className="grid gap-6 lg:grid-cols-[13rem_1fr] lg:items-start">
      <nav aria-label="选择编解码工具" className="flex gap-2 overflow-x-auto lg:sticky lg:top-20 lg:flex-col lg:overflow-visible">
        {PAIR_TOOLS.map(tool => (
          <button
            key={tool.key}
            type="button"
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors lg:rounded-lg lg:text-left ${
              active === tool.key
                ? 'bg-[var(--color-brand)] text-white'
                : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-soft)] hover:border-[var(--color-brand)]'
            }`}
            aria-pressed={active === tool.key}
            onClick={() => select(tool.key)}
          >
            {tool.name}
          </button>
        ))}
        <button
          type="button"
          className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors lg:rounded-lg lg:text-left ${
            active === 'timestamp'
              ? 'bg-[var(--color-brand)] text-white'
              : 'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-soft)] hover:border-[var(--color-brand)]'
          }`}
          aria-pressed={active === 'timestamp'}
          onClick={() => select('timestamp')}
        >
          时间戳
        </button>
      </nav>

      <div>
        {current ? <CodecPairPanel key={current.key} tool={current} /> : <TimestampPanel />}
      </div>
    </div>
  )
}
