import { useCallback, useEffect, useMemo, useState } from 'react'
import { getActivities, deleteActivity, type ContentItem } from '../../lib/api/edgeActivities'
import { getAdminToken, clearAdminToken } from '../../lib/api/adminAuth'
import { ArrowUpRight, Search } from 'lucide-react'

interface Props {
  kind: 'activity' | 'news'
}

export default function ActivityList({ kind }: Props) {
  const [items, setItems] = useState<ContentItem[] | null>(null)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')
  const [deletingId, setDeletingId] = useState<string | number | null>(null)

  const isNews = kind === 'news'

  const load = useCallback(() => {
    setItems(null)
    setError('')
    getAdminToken()
      .then(token => getActivities({ kind, includeHidden: true, token }))
      .then(list => setItems(list))
      .catch(e => {
        const err = e as { status?: number; message?: string }
        if (err.status === 401) {
          clearAdminToken()
          setError('鉴权失败：管理凭证已失效。请重新登录后再试。')
        } else {
          setError(err.message || '加载失败')
        }
        setItems([])
      })
  }, [kind])

  useEffect(load, [load])

  const filtered = useMemo(() => {
    const list = items || []
    const kw = keyword.trim().toLowerCase()
    if (!kw) return list
    return list.filter(item =>
      [item.title, item.author, item.date].filter(Boolean).some(text => String(text).toLowerCase().includes(kw))
    )
  }, [items, keyword])

  async function remove(item: ContentItem) {
    if (!window.confirm(`确认删除「${item.title}」吗？删除后不可恢复。`)) return
    setDeletingId(item.id)
    try {
      const token = await getAdminToken()
      await deleteActivity(item.id, token)
      setItems(prev => (prev || []).filter(a => String(a.id) !== String(item.id)))
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) clearAdminToken()
      window.alert('删除失败: ' + (err.message || '未知错误'))
    } finally {
      setDeletingId(null)
    }
  }

  const editPath = (item: ContentItem) => `/admin/${kind}/edit?id=${encodeURIComponent(String(item.id))}`
  const summaryOf = (item: ContentItem) => item.summary || item.excerpt || '暂无摘要'

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-ink)]">{isNews ? '快讯' : '活动'}管理</h1>
          <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
            {isNews ? '快讯以文字列表形式出现在首页与组宣页，可附外链。' : '活动支持 Markdown 正文、封面上传与外链跳转。'}
          </p>
        </div>
        <a className="btn btn-primary" href={`/admin/${kind}/new`}>
          新建{isNews ? '快讯' : '活动'}
        </a>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative flex-1 sm:max-w-sm">
          <span className="sr-only">搜索</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" aria-hidden="true" />
          <input
            type="search"
            className="field pl-9"
            placeholder="搜索标题 / 作者 / 日期"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
          />
        </label>
        <span className="ml-auto text-sm text-[var(--color-ink-muted)]">共 {(items || []).length} 条</span>
      </div>

      {items === null ? (
        <div className="flex items-center gap-3 py-8 text-sm text-[var(--color-ink-muted)]">
          <span className="spinner" aria-hidden="true" /> 正在加载…
        </div>
      ) : error ? (
        <div className="card flex items-center justify-between gap-4 p-5 text-sm">
          <span className="text-[var(--color-danger)]">{error}</span>
          <button type="button" className="btn btn-secondary" onClick={load}>重试</button>
        </div>
      ) : items.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">
          <p>还没有内容。</p>
          <a className="btn btn-secondary mt-4" href={`/admin/${kind}/new`}>立即创建</a>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">没有匹配的内容，试试其它关键词。</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--color-line)] text-xs text-[var(--color-ink-muted)]">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">内容</th>
                <th className="px-4 py-3 text-left font-semibold">日期</th>
                <th className="px-4 py-3 text-left font-semibold">作者</th>
                <th className="px-4 py-3 text-left font-semibold">状态</th>
                <th className="px-4 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {filtered.map(item => (
                <tr key={item.id}>
                  <td className="px-4 py-3 align-middle">
                    <div className="flex items-center gap-3">
                      {item.cover ? (
                        <img src={item.cover} alt="" className="h-10 w-14 rounded object-cover" />
                      ) : (
                        <span className="flex h-10 w-14 items-center justify-center rounded bg-[var(--color-surface-alt)] text-xs text-[var(--color-ink-muted)]">无图</span>
                      )}
                      <div className="min-w-0 text-left">
                        <a className="block text-sm font-semibold text-[var(--color-ink)] hover:text-[var(--color-brand-dark)]" href={editPath(item)}>
                          {item.title}
                        </a>
                        <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">{summaryOf(item)}</p>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 align-middle">{item.date}</td>
                  <td className="whitespace-nowrap px-4 py-3 align-middle">{item.author}</td>
                  <td className="px-4 py-3 align-middle">
                    <div className="flex flex-wrap gap-1">
                      {item.hidden ? (
                        <span className="tag bg-[var(--color-warn-soft)] text-[var(--color-warn)]">已隐藏</span>
                      ) : (
                        <span className="tag bg-[var(--color-ok-soft)] text-[var(--color-ok)]">已发布</span>
                      )}
                      {item.link && <span className="tag bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">外链</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right align-middle">
                    {item.link ? (
                      <a className="btn btn-secondary px-3 py-1 text-xs" href={item.link} target="_blank" rel="noopener noreferrer">预览</a>
                    ) : !isNews ? (
                      <a className="btn btn-secondary px-3 py-1 text-xs" href={`/activity/${item.id}`} target="_blank" rel="noopener noreferrer">预览</a>
                    ) : null}
                    <a className="ml-2 btn btn-secondary px-3 py-1 text-xs" href={editPath(item)}>编辑</a>
                    <button
                      type="button"
                      className="ml-2 text-xs font-semibold text-[var(--color-danger)] disabled:opacity-50"
                      disabled={deletingId === item.id}
                      onClick={() => remove(item)}
                    >
                      {deletingId === item.id ? '删除中…' : '删除'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
