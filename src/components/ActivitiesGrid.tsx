import { useEffect, useMemo, useState } from 'react'
import { getActivities, type ContentItem } from '../lib/api/edgeActivities'
import { ArrowUpRight, Search } from 'lucide-react'
import { isExternalLink, safeHref } from '../lib/utils/url'

function coverFallback(item: ContentItem) {
  return (item.title || '活').slice(0, 1)
}

export default function ActivitiesGrid() {
  const [items, setItems] = useState<ContentItem[] | null>(null)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')

  function load() {
    setItems(null)
    setError('')
    getActivities({ kind: 'activity' })
      .then(setItems)
      .catch(e => {
        setError((e as Error).message || '活动加载失败')
        setItems([])
      })
  }

  useEffect(load, [])

  const filtered = useMemo(() => {
    const list = items || []
    const kw = keyword.trim().toLowerCase()
    if (!kw) return list
    return list.filter(item =>
      [item.title, item.author, item.date, item.summary]
        .filter(Boolean)
        .some(text => String(text).toLowerCase().includes(kw))
    )
  }, [items, keyword])

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative flex-1 sm:max-w-sm">
          <span className="sr-only">搜索活动</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" aria-hidden="true" />
          <input
            type="search"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            placeholder="搜索活动标题 / 作者 / 年份"
            className="field pl-9"
          />
        </label>
        <span className="text-sm text-[var(--color-ink-muted)]">共 {(items || []).length} 个活动</span>
      </div>

      {items === null ? (
        <div className="flex items-center gap-3 py-10 text-sm text-[var(--color-ink-muted)]">
          <span className="spinner" aria-hidden="true" /> 正在加载活动…
        </div>
      ) : error ? (
        <div className="card flex items-center justify-between gap-4 p-5 text-sm">
          <span className="text-[var(--color-danger)]">{error}</span>
          <button type="button" className="btn btn-secondary" onClick={load}>重试</button>
        </div>
      ) : items.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">还没有活动记录，活动发布后会出现在这里。</div>
      ) : filtered.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">没有匹配的活动，试试其它关键词。</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(item => {
            const safeLink = safeHref(item.link)
            const external = isExternalLink(safeLink)
            const href = safeLink || `/activity/${item.id}`
            return (
              <a
                key={item.id}
                href={href}
                className="card flex flex-col overflow-hidden transition-shadow hover:shadow-[var(--shadow-lift)]"
                {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              >
                <div className="relative aspect-[16/9] bg-[var(--color-brand-soft)]">
                  {item.cover ? (
                    <img src={item.cover} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-3xl font-bold text-[var(--color-brand-dark)]">
                      {coverFallback(item)}
                    </span>
                  )}
                  {external && (
                    <span className="absolute right-2 top-2 rounded-full bg-[var(--color-surface)] p-1.5 shadow">
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <h2 className="text-base font-bold text-[var(--color-ink)]">{item.title}</h2>
                  <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                    {item.date}
                    {item.author ? ` · ${item.author}` : ''}
                  </p>
                  {item.summary && <p className="mt-2 line-clamp-3 text-sm text-[var(--color-ink-soft)]">{item.summary}</p>}
                </div>
              </a>
            )
          })}
        </div>
      )}
    </div>
  )
}
