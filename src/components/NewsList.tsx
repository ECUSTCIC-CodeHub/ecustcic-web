import { useEffect, useMemo, useRef, useState } from 'react'
import { getActivities, getActivityDetail, type ContentItem } from '../lib/api/edgeActivities'
import { getAiNotices, mergeByDate, type FeedItem } from '../lib/api/externalFeed'
import { renderMarkdown } from '../lib/utils/markdown'
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react'
import { isExternalLink, safeHref } from '../lib/utils/url'

type NewsEntry = (ContentItem | FeedItem) & { source?: string }

function isAiItem(item: NewsEntry): item is FeedItem {
  return item.source === 'ai'
}

export default function NewsList() {
  const [localNews, setLocalNews] = useState<ContentItem[] | null>(null)
  const [aiNews, setAiNews] = useState<FeedItem[]>([])
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [details, setDetails] = useState<Record<string, string>>({})
  const [detailLoading, setDetailLoading] = useState<string | null>(null)
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({})
  const targetApplied = useRef(false)

  function loadLocal() {
    setError('')
    getActivities({ kind: 'news' })
      .then(setLocalNews)
      .catch(e => {
        setError((e as Error).message || '快讯加载失败')
        setLocalNews([])
      })
  }

  useEffect(() => {
    loadLocal()
    let alive = true
    getAiNotices()
      .then(list => {
        if (alive) setAiNews(list)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const items = useMemo(() => {
    if (localNews === null) return null
    return mergeByDate<NewsEntry>([...localNews, ...aiNews])
  }, [localNews, aiNews])

  async function fetchContent(id: string | number) {
    const key = String(id)
    if (details[key] !== undefined || detailLoading === key) return
    setDetailLoading(key)
    setDetailErrors(prev => ({ ...prev, [key]: '' }))
    try {
      const record = await getActivityDetail(id)
      setDetails(prev => ({ ...prev, [key]: record.content || '' }))
    } catch (e) {
      const err = e as { status?: number; message?: string }
      setDetailErrors(prev => ({
        ...prev,
        [key]: err.status === 404 ? '这条快讯的正文已不存在，请刷新页面' : err.message || '正文加载失败，请稍后重试'
      }))
    } finally {
      setDetailLoading(current => (current === key ? null : current))
    }
  }

  useEffect(() => {
    if (!items || targetApplied.current) return
    const id = new URLSearchParams(window.location.search).get('id')
    if (!id) return
    const hit = items.find(item => String(item.id) === id)
    if (!hit) return
    targetApplied.current = true
    if (itemHasContent(hit)) {
      setExpanded(String(hit.id))
      fetchContent(hit.id)
    }
    requestAnimationFrame(() => {
      document.getElementById('news-' + hit.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  function itemHasContent(item: NewsEntry) {
    return !isAiItem(item) && !!item.hasContent
  }

  function toggle(item: NewsEntry) {
    if (!itemHasContent(item)) return
    const key = String(item.id)
    if (expanded === key) {
      setExpanded(null)
      return
    }
    setExpanded(key)
    fetchContent(item.id)
  }

  if (items === null) {
    return (
      <div className="flex items-center gap-3 py-10 text-sm text-[var(--color-ink-muted)]">
        <span className="spinner" aria-hidden="true" /> 正在加载快讯…
      </div>
    )
  }

  if (error) {
    return (
      <div className="card flex items-center justify-between gap-4 p-5 text-sm">
        <span className="text-[var(--color-danger)]">{error}</span>
        <button type="button" className="btn btn-secondary" onClick={loadLocal}>重试</button>
      </div>
    )
  }

  if (items.length === 0) {
    return <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">暂无快讯，新的通知会第一时间出现在这里。</div>
  }

  return (
    <ul className="card divide-y divide-[var(--color-line)] overflow-hidden">
      {items.map(item => {
        const key = String(item.id)
        const open = expanded === key
        const prefix = item.source === 'ai' ? '【大模型网关】' : ''
        const heading = (
          <>
            <span className="w-24 shrink-0 text-xs text-[var(--color-ink-muted)] tabular-nums">{item.date}</span>
            <span className="min-w-0 flex-1 text-sm font-semibold text-[var(--color-ink)] [overflow-wrap:anywhere]">
              {prefix}
              {item.title}
            </span>
          </>
        )
        const rowClass = 'flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--color-surface-alt)]'

        return (
          <li key={key} id={`news-${key}`}>
            {safeHref(item.link) ? (
              <a
                className={rowClass}
                href={safeHref(item.link)}
                {...(isExternalLink(item.link) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              >
                {heading}
                <ArrowUpRight size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
              </a>
            ) : (
              <>
                <button
                  type="button"
                  className={`${rowClass} ${itemHasContent(item) ? '' : 'cursor-default'}`}
                  onClick={() => toggle(item)}
                  aria-expanded={itemHasContent(item) ? open : undefined}
                  disabled={!itemHasContent(item)}
                >
                  {heading}
                  {itemHasContent(item) &&
                    (open ? (
                      <ChevronUp size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                    ) : (
                      <ChevronDown size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                    ))}
                </button>
                {open && (
                  <div className="border-t border-[var(--color-line)] bg-[var(--color-surface-alt)] px-4 py-5">
                    {detailLoading === key ? (
                      <p className="text-sm text-[var(--color-ink-muted)]">正文加载中…</p>
                    ) : detailErrors[key] ? (
                      <p className="text-sm text-[var(--color-danger)]">{detailErrors[key]}</p>
                    ) : details[key] ? (
                      <div className="prose-cic" dangerouslySetInnerHTML={{ __html: renderMarkdown(details[key]) }} />
                    ) : (
                      <p className="text-sm text-[var(--color-ink-muted)]">这条快讯没有正文。</p>
                    )}
                  </div>
                )}
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}
