const DEFAULT_FEED = 'https://news.bestzyq.cn/news.json'
const TIMEOUT = 4000

function feedUrl(): string {
  return import.meta.env.VUE_APP_CAMPUS_NOTICE_URL || DEFAULT_FEED
}

export interface CampusNotice {
  title: string
  link: string
  date: string
  source: string
}

function normalizeDate(value: unknown): string {
  const text = String(value || '').trim()
  const matched = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
  if (matched) return `${matched[1]}-${matched[2]}-${matched[3]}`
  const date = new Date(text)
  if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10)
  return ''
}

function safeUrl(url: unknown): string {
  const text = String(url || '').trim()
  return /^https?:\/\//i.test(text) ? text : ''
}

function toNotice(raw: { title?: unknown; link?: unknown; url?: unknown; date?: unknown; source?: unknown }): CampusNotice | null {
  if (!raw) return null
  const title = String(raw.title || '').replace(/<[^>]*>/g, '').trim()
  const link = safeUrl(raw.link || raw.url)
  if (!title || !link) return null
  return {
    title,
    link,
    date: normalizeDate(raw.date),
    source: String(raw.source || '').trim()
  }
}

export function getCampusNotices(limit?: number): Promise<CampusNotice[]> {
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
      const raw: unknown[] = Array.isArray(data)
        ? data
        : data && Array.isArray(data.items) ? data.items : []
      const items = raw.map(item => toNotice(item as Record<string, unknown>)).filter(Boolean) as CampusNotice[]
      items.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      return typeof limit === 'number' ? items.slice(0, limit) : items
    })
    .catch(err => {
      console.warn('[校园通知] 加载失败:', err instanceof Error ? err.message : err)
      return []
    })
    .then(list => {
      if (timer) clearTimeout(timer)
      return list
    })
}
