import { useEffect, useState } from 'react'
import { getActivityDetail, type ContentItem } from '../lib/api/edgeActivities'
import { renderMarkdown } from '../lib/utils/markdown'
import { isExternalLink, safeHref } from '../lib/utils/url'
import { ArrowUpRight } from 'lucide-react'

function idFromLocation(): string {
  const parts = window.location.pathname.split('/').filter(Boolean)
  const index = parts.indexOf('activity')
  return index >= 0 ? decodeURIComponent(parts[index + 1] || '') : ''
}

interface PreviewPayload {
  form?: Partial<ContentItem>
}

function readPreview(): ContentItem | null {
  try {
    const raw = localStorage.getItem('cic_preview_payload')
    if (!raw) return null
    const payload = JSON.parse(raw) as PreviewPayload
    if (!payload || !payload.form) return null
    return payload.form as ContentItem
  } catch {
    return null
  }
}

export default function ActivityDetail() {
  const [activity, setActivity] = useState<ContentItem | null>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)

  useEffect(() => {
    const isPreview = new URLSearchParams(window.location.search).get('preview') === '1'
    const id = idFromLocation()
    setPreview(isPreview)
    if (isPreview) {
      const draft = readPreview()
      if (draft) {
        setActivity(draft)
      } else {
        setError('没有找到可预览的草稿，请回到编辑器重新点击「前台预览」。')
      }
      return
    }
    getActivityDetail(id)
      .then(setActivity)
      .catch(e => {
        const err = e as { status?: number; message?: string }
        setError(err.status === 404 ? '活动不存在或已被删除。' : err.message || '加载失败')
      })
  }, [])

  if (error) {
    return (
      <div className="card p-8 text-center">
        <p className="text-[var(--color-danger)]">{error}</p>
        <a className="btn btn-secondary mt-4" href="/activities">返回活动列表</a>
      </div>
    )
  }

  if (!activity) {
    return (
      <div className="flex items-center gap-3 py-10 text-sm text-[var(--color-ink-muted)]">
        <span className="spinner" aria-hidden="true" /> 正在加载活动…
      </div>
    )
  }

  const cover = safeHref(activity.cover)
  const link = safeHref(activity.link)

  return (
    <article>
      {preview && (
        <p className="mb-6 rounded-xl border border-[var(--color-brand-tint)] bg-[var(--color-brand-soft)] px-4 py-3 text-sm text-[var(--color-brand-dark)]">
          预览模式：这是编辑器中尚未保存的草稿，仅当前浏览器可见。
        </p>
      )}

      <header>
        <h1 className="text-3xl font-bold tracking-tight text-[var(--color-ink)] sm:text-4xl">{activity.title || '活动'}</h1>
        <p className="mt-3 text-sm text-[var(--color-ink-muted)]">
          {[activity.date, activity.author || 'CIC'].filter(Boolean).join(' · ')}
        </p>
      </header>

      {cover && (
        <img
          src={cover}
          alt=""
          className="mt-6 w-full rounded-[var(--radius-card)] border border-[var(--color-line)]"
          loading="lazy"
        />
      )}

      {activity.summary && !activity.content && (
        <p className="mt-6 text-base text-[var(--color-ink-soft)]">{activity.summary}</p>
      )}

      <div className="mt-8">
        {activity.content ? (
          <div className="prose-cic" dangerouslySetInnerHTML={{ __html: renderMarkdown(activity.content) }} />
        ) : (
          <p className="text-sm text-[var(--color-ink-muted)]">这条活动还没有正文内容。</p>
        )}
      </div>

      <footer className="mt-10 flex flex-wrap items-center gap-3 border-t border-[var(--color-line)] pt-6 text-sm">
        {link && (
          <a
            className="btn btn-primary"
            href={link}
            {...(isExternalLink(link) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            前往活动页面 <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        )}
        <a className="btn btn-secondary" href="/activities">查看全部活动</a>
      </footer>
    </article>
  )
}
