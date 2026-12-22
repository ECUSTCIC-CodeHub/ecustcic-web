const DEFAULT_FEED = 'https://ai.ecustcic.com/api/public/notices'
const TIMEOUT = 2500

function feedUrl(): string {
  return import.meta.env.VUE_APP_AI_FEED_URL || DEFAULT_FEED
}

export const AI_SOURCE = 'ai'

export interface FeedItem {
  id: string
  source?: string
  title: string
  date: string
  summary?: string
  link: string
  hasContent?: boolean
}

function normalizeDate(value: unknown): string {
  const text = String(value || '').trim()
  const matched = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
  if (matched) return `${matched[1]}-${matched[2]}-${matched[3]}`
  const date = new Date(text)
  if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10)
  return ''
}

function isSafeUrl(url: unknown): boolean {
  return /^https?:\/\//i.test(String(url || ''))
}

export function toNewsItem(notice: { id?: unknown; title?: unknown; date?: unknown; summary?: unknown; url?: unknown }): FeedItem | null {
  if (!notice) return null
  const url = String(notice.url || '').trim()
  const item: FeedItem = {
    id: 'ai-' + String(notice.id === undefined ? notice.url : notice.id),
    source: AI_SOURCE,
    title: String(notice.title || '').trim(),
    date: normalizeDate(notice.date),
    summary: String(notice.summary || '').trim(),
    link: isSafeUrl(url) ? url : ''
  }
  if (!item.title || !item.date || !item.link) return null
  return item
}

export function mergeByDate<T extends { date?: string }>(list: T[], limit?: number): T[] {
  const sorted = list.slice().sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || ''))
  )
  return typeof limit === 'number' ? sorted.slice(0, limit) : sorted
}

export function getAiNotices(limit?: number): Promise<FeedItem[]> {
  if (typeof fetch !== 'function') return Promise.resolve([])
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT) : null

  return fetch(feedUrl(), {
    method: 'GET',
    mode: 'cors',
    credentials: 'omit',
    cache: 'default',
    signal: controller ? controller.signal : undefined
  })
    .then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    .then(data => {
      const raw = data && Array.isArray(data.items) ? data.items : []
      const items = raw.map(toNewsItem).filter(Boolean) as FeedItem[]
      return typeof limit === 'number' ? items.slice(0, limit) : items
    })
    .catch(err => {
      console.warn('[AI Feed] 公告加载失败:', err instanceof Error ? err.message : err)
      return []
    })
    .then(list => {
      if (timer) clearTimeout(timer)
      return list
    })
}
