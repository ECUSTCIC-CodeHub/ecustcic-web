import { useEffect, useMemo, useState } from 'react'
import { detectText, type DetectResult } from '../lib/api/aiDetect'
import { fetchCurrentUser, loginUrl, type CurrentUser } from '../lib/api/adminAuth'
import { LogIn } from 'lucide-react'

const MAX_TEXT = 5000

function percent(value: number) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0%'
  const p = Math.min(Math.max(n, 0), 1) * 100
  return (p >= 10 ? p.toFixed(1) : p.toFixed(2)) + '%'
}

function ratio(value: number) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0%'
  return Math.min(Math.max(n, 0), 1) * 100 + '%'
}

function labelText(label: number) {
  if (label === 1) return 'AI 生成'
  if (label === 2) return '疑似 AI'
  return '人工'
}

function verdictOf(result: DetectResult) {
  const c = Number(result.softmaxConfidence) || 0
  if (c >= 0.8) return { title: '高度疑似 AI 生成', tone: 'danger' as const }
  if (c >= 0.5) return { title: '疑似 AI 生成', tone: 'warn' as const }
  if (c >= 0.2) return { title: '存在 AI 生成可能', tone: 'warn' as const }
  return { title: '更像人工创作', tone: 'ok' as const }
}

const TONE_CLASS = {
  danger: 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]',
  warn: 'bg-[var(--color-warn-soft)] text-[var(--color-warn)]',
  ok: 'bg-[var(--color-ok-soft)] text-[var(--color-ok)]'
}

const RATIO_BAR = {
  danger: 'bg-[var(--color-danger)]',
  warn: 'bg-[var(--color-warn)]',
  ok: 'bg-[var(--color-ok)]'
}

const SEG_CLASS: Record<number, string> = {
  0: 'bg-[var(--color-ok-soft)] text-[var(--color-ok)]',
  1: 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]',
  2: 'bg-[var(--color-warn-soft)] text-[var(--color-warn)]'
}

export default function AiDetect() {
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [text, setText] = useState('')
  const [isMerge, setIsMerge] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<DetectResult | null>(null)
  const [resultIsMerge, setResultIsMerge] = useState(true)

  useEffect(() => {
    let alive = true
    fetchCurrentUser().then(current => {
      if (!alive) return
      setUser(current)
      setAuthLoading(false)
    })
    return () => {
      alive = false
    }
  }, [])

  const textLength = text.trim().length
  const verdict = useMemo(() => (result ? verdictOf(result) : null), [result])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const content = text.trim()
    if (!content) {
      setError('请输入需要检测的文本')
      return
    }
    if (content.length > MAX_TEXT) {
      setError(`文本不能超过 ${MAX_TEXT} 字`)
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const data = await detectText(content, isMerge)
      setResult(data)
      setResultIsMerge(isMerge)
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) setUser(null)
      else setError(err.message || '检测失败，请稍后再试')
    } finally {
      setLoading(false)
    }
  }

  if (authLoading) {
    return (
      <div className="flex items-center gap-3 py-10 text-sm text-[var(--color-ink-muted)]">
        <span className="spinner" aria-hidden="true" /> 正在确认登录状态…
      </div>
    )
  }

  if (!user) {
    return (
      <div className="card p-8 text-center">
        <h2 className="text-lg font-bold text-[var(--color-ink)]">登录后使用 AI 检测助手</h2>
        <p className="mt-2 text-sm text-[var(--color-ink-soft)]">使用 ECUSTMC 用户中心账号登录本站即可使用。</p>
        <a className="btn btn-primary mt-5" href={loginUrl()}>
          <LogIn size={15} aria-hidden="true" /> 使用 ECUSTMC 登录
        </a>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="card p-6">
        <label htmlFor="detect-text" className="mb-1 block text-sm font-medium text-[var(--color-ink)]">待检测文本</label>
        <textarea
          id="detect-text"
          className="field min-h-48 resize-y"
          placeholder="粘贴需要检测的文本…"
          value={text}
          onChange={e => setText(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-ink-muted)]">
          <span className={textLength > MAX_TEXT ? 'text-[var(--color-danger)]' : ''}>{textLength} / {MAX_TEXT}</span>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={isMerge} onChange={e => setIsMerge(e.target.checked)} />
            合并段落检测
          </label>
        </div>

        {error && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{error}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={loading || !textLength || textLength > MAX_TEXT}>
            {loading ? '检测中…' : '开始检测'}
          </button>
          <p className="text-xs text-[var(--color-ink-muted)]">建议输入 100 字以上，结果更准确</p>
        </div>
      </form>

      {result && verdict && (
        <section className="card p-6">
          <div className="flex flex-wrap items-center gap-4">
            <div className={`flex h-20 w-28 flex-none flex-col items-center justify-center rounded-2xl ${TONE_CLASS[verdict.tone]}`}>
              <span className="text-2xl font-bold leading-none">{percent(result.softmaxConfidence)}</span>
              <span className="mt-1 text-[11px] opacity-80">整体风险置信度</span>
            </div>
            <div className="min-w-0">
              <span className={`tag ${TONE_CLASS[verdict.tone]}`}>{verdict.title}</span>
              <p className="mt-2 text-xs text-[var(--color-ink-muted)]">数值越高越可能由 AI 生成；检测模式：{resultIsMerge ? '合并段落' : '逐段检测'}</p>
            </div>
          </div>

          <div className="mt-6">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--color-surface-alt)]" role="img" aria-label="人工、疑似 AI 与 AI 生成占比">
              <span className={`h-full ${RATIO_BAR.ok}`} style={{ width: ratio(result.labelsRatio.human) }} />
              <span className={`h-full ${RATIO_BAR.warn}`} style={{ width: ratio(result.labelsRatio.suspect) }} />
              <span className={`h-full ${RATIO_BAR.danger}`} style={{ width: ratio(result.labelsRatio.ai) }} />
            </div>
            <dl className="mt-3 grid gap-2 text-xs text-[var(--color-ink-soft)] sm:grid-cols-3">
              <div className="flex items-center gap-2">
                <span className={`inline-block h-2 w-2 rounded-full ${RATIO_BAR.ok}`} aria-hidden="true" />
                人工创作 {percent(result.labelsRatio.human)}
              </div>
              <div className="flex items-center gap-2">
                <span className={`inline-block h-2 w-2 rounded-full ${RATIO_BAR.warn}`} aria-hidden="true" />
                疑似 AI {percent(result.labelsRatio.suspect)}
              </div>
              <div className="flex items-center gap-2">
                <span className={`inline-block h-2 w-2 rounded-full ${RATIO_BAR.danger}`} aria-hidden="true" />
                AI 生成 {percent(result.labelsRatio.ai)}
              </div>
            </dl>
          </div>

          <dl className="mt-6 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--color-line)] p-3">
              <dt className="text-xs text-[var(--color-ink-muted)]">AI 概率</dt>
              <dd className="mt-1 text-xl font-bold text-[var(--color-ink)]">{percent(result.softmaxConfidence)}</dd>
            </div>
            <div className="rounded-xl border border-[var(--color-line)] p-3">
              <dt className="text-xs text-[var(--color-ink-muted)]">段落占比置信</dt>
              <dd className="mt-1 text-xl font-bold text-[var(--color-ink)]">{percent(result.ratioConfidence)}</dd>
            </div>
            <div className="rounded-xl border border-[var(--color-line)] p-3">
              <dt className="text-xs text-[var(--color-ink-muted)]">用量</dt>
              <dd className="mt-1 text-sm text-[var(--color-ink-soft)]">
                {result.usage?.totalTokens ?? 0} tokens
              </dd>
            </div>
          </dl>

          {!resultIsMerge && result.segments.length > 0 && (
            <div className="mt-6">
              <h3 className="text-sm font-bold text-[var(--color-ink)]">逐段结果</h3>
              <ul className="mt-3 space-y-2">
                {result.segments.map(seg => (
                  <li key={seg.order} className="rounded-xl border border-[var(--color-line)] p-3">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className={`tag ${SEG_CLASS[seg.label] || SEG_CLASS[0]}`}>{labelText(seg.label)}</span>
                      <span className="text-[var(--color-ink-muted)]">置信 {percent(seg.conf)}</span>
                    </div>
                    <p className="mt-2 text-sm text-[var(--color-ink-soft)]">{seg.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mt-6 text-xs leading-relaxed text-[var(--color-ink-muted)]">
            检测结果由模型统计特征给出，仅供参考，不能作为抄袭或学术不端的判定依据。文本仅用于本次检测，本站不保存内容。
          </p>
        </section>
      )}

      <p className="text-xs text-[var(--color-ink-muted)]">
        需要检测图片？可前往
        {' '}
        <a className="text-[var(--color-brand-dark)] hover:underline" href="https://matrix.tencent.com/ai-detect/" target="_blank" rel="noopener noreferrer">
          腾讯朱雀 AI 检测
        </a>
        （在新窗口打开）。本工具的文本检测 API 由腾讯朱雀提供支持。
      </p>
    </div>
  )
}
