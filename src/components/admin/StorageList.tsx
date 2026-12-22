import { useCallback, useEffect, useMemo, useState } from 'react'
import { getAdminToken, clearAdminToken } from '../../lib/api/adminAuth'
import { getActivities, type ContentItem } from '../../lib/api/edgeActivities'
import { listBlobs, deleteBlob, type BlobItem } from '../../lib/api/storage'
import { Search } from 'lucide-react'

const IMAGE_KEY_RE = /[?&]key=([^&"'\s)>#]+)/g

function extractKeys(text: string) {
  const keys: string[] = []
  if (!text) return keys
  IMAGE_KEY_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = IMAGE_KEY_RE.exec(text)) !== null) {
    const raw = match[1]
    if (!raw) continue
    let key = raw
    try {
      key = decodeURIComponent(key)
    } catch {
      // 非法编码就按原样处理
    }
    keys.push(key)
  }
  return keys
}

function formatSize(size: number | null | undefined) {
  if (size === null || size === undefined) return '—'
  if (size < 1024) return size + ' B'
  if (size < 1024 * 1024) return (size / 1024).toFixed(0) + ' KB'
  return (size / 1024 / 1024).toFixed(1) + ' MB'
}

interface Ref {
  id: ContentItem['id']
  title: string
  kind: string
  hidden: boolean
}

export default function StorageList() {
  const [blobs, setBlobs] = useState<BlobItem[]>([])
  const [usage, setUsage] = useState<Record<string, Ref[]>>({})
  const [contentsFetched, setContentsFetched] = useState(false)
  const [usageError, setUsageError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')
  const [onlyUnused, setOnlyUnused] = useState(false)
  const [deletingKey, setDeletingKey] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [batchDeleting, setBatchDeleting] = useState(false)
  const [truncated, setTruncated] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setUsageError('')
    try {
      const token = await getAdminToken()
      const [storage, contents] = await Promise.all([
        listBlobs(token, { withSize: true }),
        getActivities({ includeHidden: true, token }).catch(e => {
          setUsageError((e as Error).message || '未知错误')
          return null
        })
      ])
      const list = (storage && storage.blobs) || []
      setBlobs(list)
      setTruncated(Boolean(storage && storage.truncated))
      if (contents) {
        const nextUsage: Record<string, Ref[]> = {}
        contents.forEach(item => {
          const keys = extractKeys(item.cover).concat(item.imageKeys || [])
          Array.from(new Set(keys)).forEach(key => {
            if (!nextUsage[key]) nextUsage[key] = []
            nextUsage[key].push({ id: item.id, title: item.title, kind: item.kind, hidden: !!item.hidden })
          })
        })
        setUsage(nextUsage)
        setContentsFetched(true)
      } else {
        setUsage({})
        setContentsFetched(false)
      }
      const keys = list.map(item => item.key)
      setSelected(prev => prev.filter(key => keys.includes(key)))
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) {
        clearAdminToken()
        setError('鉴权失败：管理凭证已失效。请重新登录后再试。')
      } else {
        setError(err.message || '加载失败')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const refsOf = (key: string) => usage[key] || []
  const isUsed = (key: string) => refsOf(key).length > 0
  const canDelete = (key: string) => contentsFetched && !isUsed(key)

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    let list = blobs
    if (onlyUnused && contentsFetched) list = list.filter(item => !(usage[item.key] || []).length)
    if (!kw) return list
    return list.filter(item => item.key.toLowerCase().includes(kw))
  }, [blobs, keyword, onlyUnused, contentsFetched, usage])

  const selectableKeys = filtered.filter(item => canDelete(item.key)).map(item => item.key)
  const allSelected = selectableKeys.length > 0 && selectableKeys.every(key => selected.includes(key))
  const someSelected = selected.length > 0 && !allSelected
  const usedCount = blobs.filter(item => isUsed(item.key)).length
  const unusedCount = contentsFetched ? blobs.length - usedCount : 0
  const totalSize = blobs.reduce((sum, item) => sum + (item.size || 0), 0)
  const missingSize = blobs.filter(item => item.size === null || item.size === undefined).length

  const deleteHint = (item: BlobItem) => {
    if (!contentsFetched) return '引用情况未知，暂不允许删除'
    const refs = refsOf(item.key)
    if (refs.length) return '该文件被「' + refs.map(r => r.title).join('」「') + '」引用，不允许删除'
    return '删除后不可恢复'
  }

  async function remove(item: BlobItem) {
    if (!canDelete(item.key)) return
    if (!window.confirm(`确认删除「${item.key.split('/').pop()}」吗？删除后不可恢复。`)) return
    setDeletingKey(item.key)
    try {
      const token = await getAdminToken()
      await deleteBlob(token, item.key)
      setBlobs(prev => prev.filter(b => b.key !== item.key))
      setSelected(prev => prev.filter(key => key !== item.key))
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) clearAdminToken()
      window.alert('删除失败: ' + (err.message || '未知错误'))
    } finally {
      setDeletingKey('')
    }
  }

  async function removeSelected() {
    if (!batchDeleting && selected.length > 0) {
      if (!window.confirm(`确认删除选中的 ${selected.length} 个文件吗？删除后不可恢复。`)) return
      setBatchDeleting(true)
      let token: string
      try {
        token = await getAdminToken()
      } catch (e) {
        setBatchDeleting(false)
        window.alert('删除失败: ' + ((e as Error).message || '未知错误'))
        return
      }
      const failed: string[] = []
      for (const key of selected) {
        try {
          await deleteBlob(token, key)
        } catch (e) {
          const err = e as { status?: number; message?: string }
          if (err.status === 401) clearAdminToken()
          failed.push(key)
        }
      }
      setBlobs(prev => prev.filter(b => !selected.includes(b.key)))
      setSelected(failed)
      setBatchDeleting(false)
      if (failed.length) window.alert(`有 ${failed.length} 个文件删除失败，已保留在选中列表`)
    }
  }

  function toggleAll(event: React.ChangeEvent<HTMLInputElement>) {
    const keys = selectableKeys
    if (event.target.checked) {
      setSelected(prev => Array.from(new Set([...prev, ...keys])))
    } else {
      setSelected(prev => prev.filter(key => !keys.includes(key)))
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-ink)]">图片存储</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
            活动封面与正文图片都存在 Blob 中。被内容引用的文件标注为「使用中」，不允许删除。删除后 CDN 缓存可能仍能访问数小时，但存储中的文件已移除。
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={load} disabled={loading}>
          {loading ? '加载中…' : '刷新'}
        </button>
      </div>

      <div className="mb-4 flex flex-wrap gap-4 text-sm text-[var(--color-ink-soft)]">
        <span>共 <strong>{blobs.length}</strong> 个文件</span>
        <span>合计 <strong>{formatSize(totalSize)}</strong>{missingSize > 0 ? `（另有 ${missingSize} 个未统计）` : ''}</span>
        <span className="text-[var(--color-ok)]"><strong>{contentsFetched ? usedCount : '—'}</strong> 个使用中</span>
        <span className="text-[var(--color-warn)]"><strong>{contentsFetched ? unusedCount : '—'}</strong> 个未引用</span>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative flex-1 sm:max-w-sm">
          <span className="sr-only">搜索文件名</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" aria-hidden="true" />
          <input
            type="search"
            className="field pl-9"
            placeholder="搜索文件名"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-[var(--color-ink-soft)]">
          <input
            type="checkbox"
            checked={onlyUnused}
            disabled={!contentsFetched}
            onChange={e => setOnlyUnused(e.target.checked)}
          />
          只看未引用
        </label>
        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-[var(--color-ink-muted)]">已选 {selected.length} 个</span>
            <button type="button" className="btn btn-secondary px-3 py-1 text-xs" onClick={removeSelected} disabled={batchDeleting}>
              {batchDeleting ? '删除中…' : '批量删除'}
            </button>
            <button type="button" className="btn btn-secondary px-3 py-1 text-xs" onClick={() => setSelected([])} disabled={batchDeleting}>
              取消选择
            </button>
          </div>
        )}
      </div>

      {usageError && (
        <p className="mb-4 rounded-xl bg-[var(--color-warn-soft)] px-4 py-3 text-sm text-[var(--color-warn)]">
          无法读取内容引用情况（{usageError}），为避免误删，删除操作已禁用。请先点「刷新」重试。
        </p>
      )}
      {truncated && (
        <p className="mb-4 rounded-xl bg-[var(--color-warn-soft)] px-4 py-3 text-sm text-[var(--color-warn)]">
          文件数量超过 {blobs.length} 个，列表已截断。
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-3 py-8 text-sm text-[var(--color-ink-muted)]">
          <span className="spinner" aria-hidden="true" /> 正在加载…
        </div>
      ) : error ? (
        <div className="card flex items-center justify-between gap-4 p-5 text-sm">
          <span className="text-[var(--color-danger)]">{error}</span>
          <button type="button" className="btn btn-secondary" onClick={load}>重试</button>
        </div>
      ) : blobs.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">存储里还没有图片，在内容编辑器里上传封面后会出现在这里。</div>
      ) : filtered.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">没有匹配的文件，试试其它关键词或取消「只看未引用」。</div>
      ) : (
        <div className="card table-wrap overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--color-line)] text-xs text-[var(--color-ink-muted)]">
              <tr>
                <th className="px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label="全选当前可删除的文件"
                    checked={allSelected}
                    ref={input => {
                      if (input) input.indeterminate = someSelected
                    }}
                    disabled={selectableKeys.length === 0}
                    onChange={toggleAll}
                  />
                </th>
                <th className="px-3 py-3 font-semibold">预览</th>
                <th className="px-3 py-3 font-semibold">文件</th>
                <th className="px-3 py-3 font-semibold">大小</th>
                <th className="px-3 py-3 font-semibold">使用情况</th>
                <th className="px-3 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {filtered.map(item => {
                const name = String(item.key || '').split('/').pop() || ''
                const refs = refsOf(item.key)
                return (
                  <tr key={item.key} className={selected.includes(item.key) ? 'bg-[var(--color-brand-soft)]' : ''}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selected.includes(item.key)}
                        disabled={!canDelete(item.key)}
                        title={canDelete(item.key) ? '' : deleteHint(item)}
                        onChange={e => {
                          if (e.target.checked) setSelected(prev => [...prev, item.key])
                          else setSelected(prev => prev.filter(key => key !== item.key))
                        }}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <a href={`/api/activity-image?key=${encodeURIComponent(item.key)}`} target="_blank" rel="noopener noreferrer">
                        <img
                          src={`/api/activity-image?key=${encodeURIComponent(item.key)}`}
                          alt={name}
                          className="h-12 w-16 rounded object-cover"
                          loading="lazy"
                        />
                      </a>
                    </td>
                    <td className="px-3 py-2">
                      <div className="file-name whitespace-nowrap text-sm font-medium text-[var(--color-ink)]" title={name}>{name}</div>
                      <div className="file-key max-w-64 truncate font-mono text-xs text-[var(--color-ink-muted)]" title={item.key}>{item.key}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{formatSize(item.size)}</td>
                    <td className="px-3 py-2">
                      {refs.length ? (
                        <div className="flex flex-wrap items-center gap-1 text-xs">
                          <span className="tag bg-[var(--color-ok-soft)] text-[var(--color-ok)]">使用中</span>
                          {refs.slice(0, 2).map(ref => (
                            <span key={String(ref.id)} className="text-[var(--color-ink-muted)]">
                              {ref.kind === 'news' ? '快讯' : '活动'}「{ref.title}」
                            </span>
                          ))}
                          {refs.length > 2 && <span className="text-[var(--color-ink-muted)]">等 {refs.length} 处</span>}
                        </div>
                      ) : contentsFetched ? (
                        <span className="tag bg-[var(--color-warn-soft)] text-[var(--color-warn)]">未被引用</span>
                      ) : (
                        <span className="tag bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">引用未知</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button
                        type="button"
                        className="text-xs font-semibold text-[var(--color-danger)] disabled:opacity-40"
                        disabled={!canDelete(item.key) || deletingKey === item.key || batchDeleting}
                        title={deleteHint(item)}
                        onClick={() => remove(item)}
                      >
                        {deletingKey === item.key ? '删除中…' : '删除'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
