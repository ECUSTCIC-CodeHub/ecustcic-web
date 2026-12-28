import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ChevronRight, Clock, Copy, Eye, Maximize2, Minimize2, Send, X, Zap } from 'lucide-react'
import type { StreamEvent } from '../../lib/api/aiPlayground'
import { copyText } from '../../lib/utils/clipboard'
import CodeBlock from './CodeBlock'

interface Props {
  previewPayload: Record<string, unknown> | null
  actualPayload: Record<string, unknown> | null
  events: StreamEvent[]
  lastRequestAt: string
  streamEpoch: number
  maximized: boolean
  onMaximizeChange: (maximized: boolean) => void
}

type DebugTab = 'preview' | 'actual' | 'response'

const TABS: Array<{ key: DebugTab; label: string; icon: typeof Eye }> = [
  { key: 'preview', label: '预览请求体', icon: Eye },
  { key: 'actual', label: '仅当前消息', icon: Send },
  { key: 'response', label: '响应', icon: Zap }
]

const TYPE_LABELS: Record<string, string> = {
  role: 'role',
  reasoning: 'reasoning_content',
  content: 'content',
  empty: '空',
  other: '其他',
  done: '[DONE]',
  error: '中断'
}

function pretty(value: unknown) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function typeLabel(type: string) {
  return TYPE_LABELS[type] || type
}

function eventBody(event: StreamEvent) {
  if (event.type === 'done') return '[DONE]'
  return event.raw || pretty(event.parsed)
}

export default function DebugPanel({
  previewPayload,
  actualPayload,
  events,
  lastRequestAt,
  streamEpoch,
  maximized,
  onMaximizeChange
}: Props) {
  const [activeTab, setActiveTab] = useState<DebugTab>('preview')
  const [expanded, setExpanded] = useState<Record<number, boolean>>({})
  const [copyStatus, setCopyStatus] = useState<'idle' | 'ok' | 'fail'>('idle')
  const rootRef = useRef<HTMLDivElement>(null)
  const toggleBtnRef = useRef<HTMLButtonElement>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tabRefs = useRef<Record<DebugTab, HTMLButtonElement | null>>({ preview: null, actual: null, response: null })
  const wasMaximizedRef = useRef(false)
  const maximizeChangeRef = useRef(onMaximizeChange)

  useEffect(() => {
    maximizeChangeRef.current = onMaximizeChange
  }, [onMaximizeChange])

  useEffect(() => {
    setExpanded({})
  }, [streamEpoch])

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  useEffect(() => {
    if (!maximized) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        maximizeChangeRef.current(false)
        return
      }
      if (event.key !== 'Tab') return
      const root = rootRef.current
      if (!root) return
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')
      ).filter(element => (
        element.tabIndex >= 0 &&
        !element.hasAttribute('disabled') &&
        element.getClientRects().length > 0
      ))
      if (!focusable.length) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || active === root || !root.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !root.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeydown)
    requestAnimationFrame(() => rootRef.current?.focus())
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeydown)
    }
  }, [maximized])

  useEffect(() => {
    if (!maximized && wasMaximizedRef.current) toggleBtnRef.current?.focus()
    wasMaximizedRef.current = maximized
  }, [maximized])

  const prettyPreview = useMemo(() => (previewPayload ? pretty(previewPayload) : ''), [previewPayload])
  const prettyActual = useMemo(() => (actualPayload ? pretty(actualPayload) : ''), [actualPayload])
  const allExpanded = events.length > 0 && events.every(event => expanded[event.seq])

  function toggleAll() {
    if (allExpanded) {
      setExpanded({})
      return
    }
    const next: Record<number, boolean> = {}
    events.forEach(event => {
      next[event.seq] = true
    })
    setExpanded(next)
  }

  async function copyAll() {
    if (!events.length) return
    const text = events.map(event => `#${event.seq} [${typeLabel(event.type)}] ${eventBody(event)}`).join('\n\n')
    const ok = await copyText(text)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    setCopyStatus(ok ? 'ok' : 'fail')
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null
      setCopyStatus('idle')
    }, 1500)
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const keys: DebugTab[] = ['preview', 'actual', 'response']
    let nextIndex = index
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % keys.length
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + keys.length) % keys.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = keys.length - 1
    else return
    event.preventDefault()
    const next = keys[nextIndex]
    setActiveTab(next)
    tabRefs.current[next]?.focus()
  }

  const panel = (
    <div
      ref={rootRef}
      className={`pg-debug-panel flex min-h-0 flex-1 flex-col overflow-hidden ${maximized ? 'is-maximized' : ''}`}
      tabIndex={-1}
      role={maximized ? 'dialog' : undefined}
      aria-label={maximized ? '调试信息' : undefined}
      aria-modal={maximized ? true : undefined}
    >
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-3">
        <div className="flex min-w-0 flex-1 gap-0.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-alt)] p-0.5" role="tablist" aria-label="调试视图">
          {TABS.map((tab, index) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.key}
                ref={element => {
                  tabRefs.current[tab.key] = element
                }}
                id={'pg-debug-tab-' + tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                aria-controls={'pg-debug-panel-' + tab.key}
                tabIndex={activeTab === tab.key ? 0 : -1}
                className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 py-1.5 text-[11px] font-semibold transition-colors ${
                  activeTab === tab.key
                    ? 'bg-[var(--color-surface)] text-[var(--color-brand-dark)] shadow-sm'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
                onClick={() => setActiveTab(tab.key)}
                onKeyDown={event => handleTabKeyDown(event, index)}
              >
                <Icon size={11} aria-hidden="true" />
                {tab.label}
                {tab.key === 'response' && events.length > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-brand)] px-1 text-[10px] font-bold leading-none text-white">
                    {events.length}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <button
          ref={toggleBtnRef}
          type="button"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] transition-colors hover:border-[var(--color-brand)] hover:bg-[var(--color-brand-soft)] hover:text-[var(--color-brand-dark)]"
          title={maximized ? '退出放大' : '放大面板'}
          aria-label={maximized ? '退出放大' : '放大面板'}
          aria-pressed={maximized}
          onClick={() => onMaximizeChange(!maximized)}
        >
          {maximized ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div
          id="pg-debug-panel-preview"
          role="tabpanel"
          aria-labelledby="pg-debug-tab-preview"
          tabIndex={0}
          hidden={activeTab !== 'preview'}
          className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2.5"
        >
            {!previewPayload ? (
              <p className="my-4 text-center text-xs text-[var(--color-ink-muted)]">暂无对话内容，发送消息后可预览下一轮请求体</p>
            ) : (
              <CodeBlock code={prettyPreview} />
            )}
        </div>

        <div
          id="pg-debug-panel-actual"
          role="tabpanel"
          aria-labelledby="pg-debug-tab-actual"
          tabIndex={0}
          hidden={activeTab !== 'actual'}
          className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2.5"
        >
            {!actualPayload ? (
              <p className="my-4 text-center text-xs text-[var(--color-ink-muted)]">发送消息后可查看仅含当前问题的请求体</p>
            ) : (
              <CodeBlock code={prettyActual} />
            )}
        </div>

        <div
          id="pg-debug-panel-response"
          role="tabpanel"
          aria-labelledby="pg-debug-tab-response"
          tabIndex={0}
          hidden={activeTab !== 'response'}
          className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden px-3 py-2.5"
        >
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="text-xs font-bold text-[var(--color-ink)]">SSE 数据流</span>
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-brand-soft)] px-1 text-[10px] font-bold text-[var(--color-brand-dark)]">
                {events.length}
              </span>
              <span className="flex-1" />
              <button
                type="button"
                className="pg-mini-btn"
                disabled={!events.length}
                title={copyStatus === 'fail' ? '复制失败，请手动选择文本复制' : undefined}
                onClick={copyAll}
              >
                {copyStatus === 'ok' ? (
                  <Check size={11} aria-hidden="true" />
                ) : copyStatus === 'fail' ? (
                  <X size={11} aria-hidden="true" />
                ) : (
                  <Copy size={11} aria-hidden="true" />
                )}
                <span aria-live="polite">
                  {copyStatus === 'ok' ? '已复制' : copyStatus === 'fail' ? '复制失败' : '复制全部'}
                </span>
              </button>
              <button
                type="button"
                className="pg-mini-btn"
                disabled={!events.length}
                onClick={toggleAll}
              >
                {allExpanded ? '收起全部' : '展开全部'}
              </button>
            </div>

            {!events.length ? (
              <p className="my-4 text-center text-xs text-[var(--color-ink-muted)]">暂无响应数据，开启流式输出后发送消息即可查看事件流</p>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto scrollbar-gutter-stable pr-1">
                {events.map(event => {
                  const open = Boolean(expanded[event.seq])
                  return (
                    <div key={event.seq} className={`pg-event ${open ? 'open' : ''}`}>
                      <button
                        type="button"
                        className="pg-event-head"
                        aria-expanded={open}
                        onClick={() => setExpanded(prev => ({ ...prev, [event.seq]: !prev[event.seq] }))}
                      >
                        <span className="font-bold tabular-nums text-[var(--color-ink-soft)]">#{event.seq}</span>
                        {event.id && (
                          <span className="truncate font-mono text-[11px] text-[var(--color-ink-muted)]">{event.id}</span>
                        )}
                        <span className={`pg-tag pg-tag-${event.type}`}>{typeLabel(event.type)}</span>
                        {open ? (
                          <ChevronDown size={11} className="ml-auto shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                        ) : (
                          <ChevronRight size={11} className="ml-auto shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                        )}
                      </button>
                      {open && (
                        <div className="mx-2 mb-2">
                          <CodeBlock code={eventBody(event)} />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-t border-[var(--color-line)] px-3 py-2 text-[11px] text-[var(--color-ink-muted)]">
        <Clock size={12} aria-hidden="true" />
        <span>最后请求：{lastRequestAt || '暂无'}</span>
      </div>
    </div>
  )

  if (maximized && typeof document !== 'undefined') return createPortal(panel, document.body)
  return panel
}
