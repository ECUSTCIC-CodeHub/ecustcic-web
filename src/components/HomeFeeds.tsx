import { useEffect, useState } from 'react'
import { getActivities, type ContentItem } from '../lib/api/edgeActivities'
import type { FeedItem as MergedFeedItem } from '../lib/api/externalFeed'
import { getAiNotices, mergeByDate, type FeedItem } from '../lib/api/externalFeed'
import { getCampusNotices, type CampusNotice } from '../lib/api/campusNotice'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { isExternalLink, safeHref } from '../lib/utils/url'

interface Props {
  initialActivities?: ContentItem[]
  initialNews?: ContentItem[]
  initialCampusNotices?: CampusNotice[]
}

function Loading() {
  return (
    <div className="space-y-1.5" aria-busy="true" aria-label="正在加载">
      {[0, 1, 2].map(i => (
        <div key={i} className="h-11 animate-pulse rounded-xl bg-[var(--color-surface-alt)]" />
      ))}
    </div>
  )
}

function FeedRow({
  date,
  title,
  meta,
  link,
  prefix
}: {
  date: string
  title: string
  meta?: string
  link: string
  prefix?: string
}) {
  const safe = safeHref(link) || link
  const external = isExternalLink(safe)
  const content = (
    <>
      <span className="w-20 shrink-0 text-xs text-[var(--color-ink-muted)] tabular-nums sm:w-24">{date || '—'}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[var(--color-ink)] [overflow-wrap:anywhere]">
          {prefix && <span className="text-[var(--color-brand-dark)]">【{prefix}】</span>}
          {title}
        </span>
        {meta && <span className="mt-0.5 block truncate text-xs text-[var(--color-ink-muted)]">{meta}</span>}
      </span>
      {external ? (
        <ArrowUpRight size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
      ) : (
        <ChevronRight size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
      )}
    </>
  )
  const className =
    'flex items-center gap-3 rounded-xl border border-transparent bg-[var(--color-surface)] px-3 py-2.5 transition-colors hover:border-[var(--color-line)] hover:bg-[var(--color-surface-raised)]'
  return external ? (
    <a className={className} href={safe} target="_blank" rel="noopener noreferrer">
      {content}
    </a>
  ) : (
    <a className={className} href={safe}>
      {content}
    </a>
  )
}

export default function HomeFeeds({
  initialActivities,
  initialNews,
  initialCampusNotices
}: Props) {
  const [activities, setActivities] = useState<ContentItem[] | null>(initialActivities ?? null)
  const [localNews, setLocalNews] = useState<ContentItem[] | null>(initialNews ?? null)
  const [aiNews, setAiNews] = useState<FeedItem[]>([])
  const [campusNotices, setCampusNotices] = useState<CampusNotice[] | null>(initialCampusNotices ?? null)

  useEffect(() => {
    let alive = true
    Promise.all([
      getActivities({ kind: 'activity', limit: 6 }).catch(() => [] as ContentItem[]),
      getActivities({ kind: 'news', limit: 6 }).catch(() => [] as ContentItem[]),
      getAiNotices(),
      getCampusNotices(6)
    ]).then(([acts, news, ai, campus]) => {
      if (!alive) return
      setActivities(acts)
      setLocalNews(news)
      setAiNews(ai)
      setCampusNotices(campus)
    })
    return () => {
      alive = false
    }
  }, [])

  type HomeNews = ContentItem | (MergedFeedItem & { source?: string })
  const news: HomeNews[] | null =
    localNews === null ? null : mergeByDate<HomeNews>([...localNews, ...aiNews], 6)

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section aria-labelledby="home-news" className="min-w-0">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="home-news" className="text-lg font-bold text-[var(--color-ink)]">快讯</h2>
          <a className="text-sm font-semibold text-[var(--color-brand-dark)] hover:underline" href="/news">查看全部 →</a>
        </div>
        {news === null ? (
          <Loading />
        ) : news.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--color-line)] p-6 text-center text-sm text-[var(--color-ink-muted)]">暂无快讯。</p>
        ) : (
          <ul className="space-y-1.5">
            {news.map(item => (
              <li key={item.id}>
                <FeedRow
                  date={item.date}
                  title={item.title}
                  link={item.link || `/news?id=${item.id}`}
                  prefix={'source' in item && item.source === 'ai' ? '大模型网关' : undefined}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="home-activities" className="min-w-0">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="home-activities" className="text-lg font-bold text-[var(--color-ink)]">活动更新</h2>
          <a className="text-sm font-semibold text-[var(--color-brand-dark)] hover:underline" href="/activities">查看全部 →</a>
        </div>
        {activities === null ? (
          <Loading />
        ) : activities.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--color-line)] p-6 text-center text-sm text-[var(--color-ink-muted)]">暂无活动，敬请期待。</p>
        ) : (
          <ul className="space-y-1.5">
            {activities.map(item => (
              <li key={item.id}>
                <FeedRow
                  date={item.date}
                  title={item.title}
                  meta={item.summary}
                  link={item.link || `/activity/${item.id}`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="home-campus" className="min-w-0 lg:col-span-2">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="home-campus" className="text-lg font-bold text-[var(--color-ink)]">校园通知</h2>
          <span className="text-xs text-[var(--color-ink-muted)]">每日 20:30 更新</span>
        </div>
        {campusNotices === null ? (
          <Loading />
        ) : campusNotices.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--color-line)] p-6 text-center text-sm text-[var(--color-ink-muted)]">暂无校园通知。</p>
        ) : (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {campusNotices.map(item => (
              <li key={item.link}>
                <FeedRow date={item.date} title={item.title} meta={item.source} link={item.link} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
