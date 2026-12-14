import { useEffect, useState } from 'react'
import { getActivities, type ContentItem } from '../lib/api/edgeActivities'
import { getAiNotices, mergeByDate, type FeedItem } from '../lib/api/externalFeed'
import { ArrowUpRight } from 'lucide-react'
import { isExternalLink, safeHref } from '../lib/utils/url'

const FALLBACK_NEWS: FeedItem[] = [
  { id: 'fallback-news-0', title: '荣誉证书领取', date: '2025-07-10', link: '/publicity/certificate' }
]

export default function PublicityFeeds() {
  const [localNews, setLocalNews] = useState<ContentItem[] | null>(null)
  const [aiNews, setAiNews] = useState<FeedItem[]>([])
  const [activities, setActivities] = useState<ContentItem[] | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([
      getActivities({ kind: 'news', limit: 5 }).catch(() => [] as ContentItem[]),
      getActivities({ kind: 'activity', limit: 9 }).catch(() => [] as ContentItem[]),
      getAiNotices()
    ]).then(([news, acts, ai]) => {
      if (!alive) return
      setLocalNews(news)
      setActivities(acts)
      setAiNews(ai)
    })
    return () => {
      alive = false
    }
  }, [])

  const news: FeedItem[] | null =
    localNews === null
      ? null
      : mergeByDate<FeedItem>(
          [
            ...(localNews.length
              ? localNews.map(item => ({
                  id: String(item.id),
                  title: item.title,
                  date: item.date,
                  link: item.link || `/news?id=${item.id}`
                }))
              : FALLBACK_NEWS),
            ...aiNews
          ],
          5
        )

  return (
    <div className="space-y-10">
      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-[var(--color-ink)]">快讯</h2>
          <a className="text-sm font-semibold text-[var(--color-brand-dark)] hover:underline" href="/news">查看全部 →</a>
        </div>
        {news === null ? (
          <p className="text-sm text-[var(--color-ink-muted)]">正在加载…</p>
        ) : (
          <ul className="card divide-y divide-[var(--color-line)]">
            {news.map(item => (
              <li key={item.id}>
                <a
                  className="flex items-center gap-3 px-4 py-3 hover:bg-[var(--color-surface-alt)]"
                  href={safeHref(item.link) || `/news?id=${item.id}`}
                  {...(isExternalLink(item.link) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                >
                  <span className="w-24 text-xs text-[var(--color-ink-muted)]">{item.date}</span>
                  <span className="flex-1 text-sm font-medium text-[var(--color-ink)]">
                    {item.source === 'ai' && <span className="text-[var(--color-brand-dark)]">【大模型网关】</span>}
                    {item.title}
                  </span>
                  <ArrowUpRight size={14} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-[var(--color-ink)]">活动回顾</h2>
          <a className="text-sm font-semibold text-[var(--color-brand-dark)] hover:underline" href="/activities">查看全部 →</a>
        </div>
        {activities === null ? (
          <p className="text-sm text-[var(--color-ink-muted)]">正在加载…</p>
        ) : activities.length === 0 ? (
          <p className="text-sm text-[var(--color-ink-muted)]">暂无活动记录。</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activities.map(item => (
              <a
                key={item.id}
                className="card overflow-hidden hover:shadow-[var(--shadow-lift)]"
                href={safeHref(item.link) || `/activity/${item.id}`}
                {...(isExternalLink(item.link) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              >
                {safeHref(item.cover) ? (
                  <img src={safeHref(item.cover)} alt="" className="aspect-[16/9] w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex aspect-[16/9] items-center justify-center bg-[var(--color-brand-soft)] text-2xl font-bold text-[var(--color-brand-dark)]">
                    {(item.title || '活').slice(0, 1)}
                  </div>
                )}
                <div className="p-4">
                  <p className="text-sm font-semibold text-[var(--color-ink)]">{item.title}</p>
                  <p className="mt-1 text-xs text-[var(--color-ink-muted)]">{item.date}</p>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
