import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ImageUploader from './ImageUploader'
import { getActivityDetail, saveActivity, deleteActivity, type ContentItem } from '../../lib/api/edgeActivities'
import { getAdminToken, clearAdminToken } from '../../lib/api/adminAuth'
import { uploadImage } from '../../lib/api/upload'
import { renderMarkdown } from '../../lib/utils/markdown'
import { ArrowLeft } from 'lucide-react'

interface Props {
  kind: 'activity' | 'news'
  mode: 'new' | 'edit'
}

interface FormState {
  id: ContentItem['id'] | null
  title: string
  date: string
  author: string
  cover: string
  summary: string
  content: string
  link: string
  hidden: boolean
}

interface StoredDraft {
  form: FormState
  savedAt: number
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function emptyForm(): FormState {
  return {
    id: null,
    title: '',
    date: today(),
    author: '',
    cover: '',
    summary: '',
    content: '',
    link: '',
    hidden: false
  }
}

function idFromQuery(): string {
  const fromQuery = new URLSearchParams(window.location.search).get('id')
  if (fromQuery) return fromQuery
  // 兼容旧后台地址 /admin/<kind>/<id>/edit
  const parts = window.location.pathname.split('/').filter(Boolean)
  const index = parts.indexOf('admin')
  const segment = parts[index + 2] || ''
  return segment && segment !== 'new' && segment !== 'edit' ? decodeURIComponent(segment) : ''
}

export default function ActivityEditor({ kind, mode }: Props) {
  const isNews = kind === 'news'
  const id = mode === 'edit' ? idFromQuery() : ''
  const listPath = `/admin/${kind}`
  const draftKey = `cic_admin_draft_${kind}_${id || 'new'}`

  const [form, setForm] = useState<FormState>(emptyForm)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [uploadingCount, setUploadingCount] = useState(0)
  const [draft, setDraft] = useState<StoredDraft | null>(null)
  const [draftTip, setDraftTip] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  const [error, setError] = useState('')
  const savedRef = useRef(false)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const draftTimerRef = useRef<number | null>(null)

  const update = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm(prev => ({ ...prev, [key]: value }))
    setDirty(true)
    savedRef.current = false
  }, [])

  useEffect(() => {
    let alive = true
    async function load() {
      setLoading(true)
      setLoadError('')
      try {
        await getAdminToken()
      } catch (e) {
        if (!alive) return
        setLoadError((e as Error).message || '无法获取管理凭证')
        setLoading(false)
        return
      }
      let initial = emptyForm()
      if (id) {
        try {
          const token = await getAdminToken()
          const data = await getActivityDetail(id, { token, includeHidden: true })
          if (!alive) return
          initial = {
            ...emptyForm(),
            ...data,
            kind: undefined as never,
            content: data.content || '',
            hidden: !!data.hidden
          } as unknown as FormState
        } catch (e) {
          if (!alive) return
          const err = e as { status?: number; message?: string }
          setLoadError(err.status === 404 ? '内容不存在或已被删除' : err.message || '加载失败')
          setLoading(false)
          return
        }
      }
      if (!alive) return
      setForm(initial)
      try {
        const raw = localStorage.getItem(draftKey)
        if (raw) {
          const stored = JSON.parse(raw) as StoredDraft
          if (stored && stored.form) {
            if (stored.form.title === initial.title && stored.form.content === initial.content) {
              localStorage.removeItem(draftKey)
            } else {
              setDraft(stored)
              setDraftTip(true)
            }
          }
        }
      } catch {
        localStorage.removeItem(draftKey)
      }
      setLoading(false)
    }
    void load()
    return () => {
      alive = false
    }
  }, [draftKey, id])

  useEffect(() => {
    if (!dirty || loading) return
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
    draftTimerRef.current = window.setTimeout(() => {
      draftTimerRef.current = null
      try {
        localStorage.setItem(draftKey, JSON.stringify({ form, savedAt: Date.now() }))
      } catch {
        // 忽略隐私模式或配额失败
      }
    }, 800)
    return () => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
    }
  }, [form, dirty, loading, draftKey])

  useEffect(() => {
    function onKeydown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', onKeydown)
    return () => window.removeEventListener('keydown', onKeydown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, loading, saving])

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (dirty && !savedRef.current && (form.title || form.content)) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty, form.title, form.content])

  const previewHtml = useMemo(() => (form.content ? renderMarkdown(form.content) : ''), [form.content])

  function restoreDraft() {
    if (draft && draft.form) {
      setForm({ ...form, ...draft.form })
      setDirty(true)
    }
    setDraftTip(false)
  }

  function discardDraft() {
    try {
      localStorage.removeItem(draftKey)
    } catch {
      // 忽略
    }
    setDraft(null)
    setDraftTip(false)
  }

  function clearDraft() {
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current)
    try {
      localStorage.removeItem(draftKey)
    } catch {
      // 忽略
    }
    setDraft(null)
    setDraftTip(false)
  }

  function validate() {
    if (!form.title.trim()) {
      window.alert('请填写标题')
      return false
    }
    if (!form.date) {
      window.alert('请选择日期')
      return false
    }
    if (form.link && !/^https?:\/\//i.test(form.link)) {
      window.alert('外链地址需要以 http:// 或 https:// 开头')
      return false
    }
    return true
  }

  async function save() {
    if (loading || saving) return
    if (uploadingCount > 0) {
      window.alert('图片还在上传，请稍候再保存')
      return
    }
    if (!validate()) return
    setSaving(true)
    setError('')
    try {
      const token = await getAdminToken()
      const saved = await saveActivity(
        {
          id: form.id || undefined,
          kind,
          title: form.title,
          date: form.date,
          author: form.author,
          cover: form.cover,
          summary: form.summary,
          content: form.content,
          link: form.link,
          hidden: form.hidden
        },
        token
      )
      savedRef.current = true
      setDirty(false)
      clearDraft()
      setForm(prev => ({ ...prev, id: saved.id }))
      window.location.href = listPath
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) {
        clearAdminToken()
        window.alert('保存失败: 管理凭证已失效，请刷新页面重新登录后再试')
      } else {
        window.alert('保存失败: ' + (err.message || '未知错误'))
      }
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!form.id) return
    if (!window.confirm(`确认删除「${form.title}」吗？删除后不可恢复。`)) return
    setDeleting(true)
    try {
      const token = await getAdminToken()
      await deleteActivity(form.id, token)
      savedRef.current = true
      setDirty(false)
      clearDraft()
      window.location.href = listPath
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) clearAdminToken()
      window.alert('删除失败: ' + (err.message || '未知错误'))
    } finally {
      setDeleting(false)
    }
  }

  function openPreview() {
    if (uploadingCount > 0) {
      window.alert('图片还在上传，请稍候再预览')
      return
    }
    if (!form.title) {
      window.alert('请先填写标题再预览')
      return
    }
    try {
      localStorage.setItem('cic_preview_payload', JSON.stringify({ form, savedAt: Date.now() }))
    } catch {
      window.alert('预览失败：浏览器存储不可用')
      return
    }
    const target = form.id || 'preview'
    window.open(`/activity/${target}?preview=1`, '_blank')
  }

  async function uploadIntoContent(file: File) {
    const editor = contentRef.current
    setUploadingCount(count => count + 1)
    try {
      const token = await getAdminToken()
      const url = await uploadImage(file, token)
      const insert = `![${file.name || '图片'}](${url})`
      setForm(prev => {
        const el = editor
        const start = el ? el.selectionStart : prev.content.length
        const end = el ? el.selectionEnd : prev.content.length
        const nextContent =
          prev.content.slice(0, start) + insert + prev.content.slice(end)
        return { ...prev, content: nextContent }
      })
      setDirty(true)
      savedRef.current = false
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401 || (err.message || '').includes('凭证')) clearAdminToken()
      window.alert('图片上传失败: ' + (err.message || '未知错误'))
    } finally {
      setUploadingCount(count => count - 1)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-8 text-sm text-[var(--color-ink-muted)]">
        <span className="spinner" aria-hidden="true" /> 正在加载内容…
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="card p-6 text-sm">
        <p className="text-[var(--color-danger)]">{loadError}</p>
        <a className="btn btn-secondary mt-4" href={listPath}>返回列表</a>
      </div>
    )
  }

  return (
    <div className="text-left">
      <div className="editor-head mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <a className="text-sm text-[var(--color-ink-muted)] hover:text-[var(--color-brand-dark)]" href={listPath}>
            <ArrowLeft size={14} className="inline" aria-hidden="true" /> 返回{isNews ? '快讯' : '活动'}列表
          </a>
          <h1 className="editor-title mt-1 text-2xl font-bold text-[var(--color-ink)]">
            {id ? '编辑' : '新建'}{isNews ? '快讯' : '活动'}
            {form.hidden && <span className="ml-2 tag bg-[var(--color-warn-soft)] text-[var(--color-warn)]">隐藏</span>}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isNews && (
            <button type="button" className="btn btn-secondary" onClick={openPreview}>前台预览</button>
          )}
          <a className="btn btn-secondary" href={listPath}>取消</a>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>

      {draftTip && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--color-warn-soft)] px-4 py-3 text-sm text-[var(--color-warn)]">
          检测到未保存的本地草稿（{draft ? new Date(draft.savedAt).toLocaleString('zh-CN') : ''}）
          <button type="button" className="btn btn-secondary px-3 py-1 text-xs" onClick={restoreDraft}>恢复草稿</button>
          <button type="button" className="text-xs underline" onClick={discardDraft}>丢弃</button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="card p-5">
          <input
            type="text"
            className="title-input w-full border-b border-[var(--color-line)] pb-2 text-xl font-bold text-[var(--color-ink)] outline-none"
            placeholder="在这里输入标题…"
            maxLength={120}
            value={form.title}
            onChange={e => update('title', e.target.value)}
          />

          <div className="mt-4 flex items-center gap-2 text-sm">
            <button
              type="button"
              className={`rounded-full px-3 py-1 font-medium ${tab === 'write' ? 'bg-[var(--color-brand)] text-white' : 'text-[var(--color-ink-soft)]'}`}
              onClick={() => setTab('write')}
            >编辑</button>
            <button
              type="button"
              className={`rounded-full px-3 py-1 font-medium ${tab === 'preview' ? 'bg-[var(--color-brand)] text-white' : 'text-[var(--color-ink-soft)]'}`}
              onClick={() => setTab('preview')}
            >预览</button>
          </div>

          {tab === 'write' ? (
            <>
              <textarea
                ref={contentRef}
                className="field-mono field mt-2 min-h-[26rem] resize-y"
                placeholder="Markdown 正文，可直接粘贴截图上传"
                value={form.content}
                onChange={e => update('content', e.target.value)}
                onPaste={event => {
                  const items = event.clipboardData?.items
                  if (!items) return
                  for (let i = 0; i < items.length; i++) {
                    const item = items[i]
                    if (item.type && item.type.startsWith('image/')) {
                      const file = item.getAsFile()
                      if (file) {
                        event.preventDefault()
                        void uploadIntoContent(file)
                      }
                    }
                  }
                }}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-muted)]">
                <label className="cursor-pointer text-[var(--color-brand-dark)] hover:underline">
                  上传正文图片
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0]
                      if (file) void uploadIntoContent(file)
                      e.target.value = ''
                    }}
                  />
                </label>
                <span>
                  支持 Markdown；截图可直接 Ctrl+V 粘贴上传；Ctrl+S 保存
                  {uploadingCount > 0 ? ` · ${uploadingCount} 张图片上传中` : ''}
                </span>
              </div>
            </>
          ) : (
            <div className="prose-cic mt-2 min-h-[26rem] rounded-lg border border-[var(--color-line)] p-4">
              {previewHtml ? (
                <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
              ) : (
                <p className="text-sm text-[var(--color-ink-muted)]">暂无正文内容。</p>
              )}
            </div>
          )}

          {error && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{error}</p>}
        </div>

        <aside className="space-y-4">
          <section className="card p-5">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">发布信息</h2>
            <div className="mt-3 space-y-3 text-sm">
              <div>
                <label htmlFor="editor-date" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">
                  日期 <span className="text-[var(--color-danger)]">*</span>
                </label>
                <input id="editor-date" type="date" className="field" value={form.date} onChange={e => update('date', e.target.value)} />
              </div>
              <div>
                <label htmlFor="editor-author" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">作者</label>
                <input
                  id="editor-author"
                  type="text"
                  className="field"
                  placeholder="默认 CIC"
                  value={form.author}
                  onChange={e => update('author', e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="editor-summary" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">
                  列表摘要（留空则取正文开头）
                </label>
                <textarea
                  id="editor-summary"
                  rows={2}
                  maxLength={120}
                  className="field"
                  value={form.summary}
                  onChange={e => update('summary', e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="editor-link" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">外链地址</label>
                <input
                  id="editor-link"
                  type="url"
                  className="field"
                  placeholder="https://…（填写后卡片直接外跳）"
                  value={form.link}
                  onChange={e => update('link', e.target.value)}
                />
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  用于指向外部页面的条目，不填则进入站内详情页。
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm text-[var(--color-ink)]">
                <input type="checkbox" checked={form.hidden} onChange={e => update('hidden', e.target.checked)} />
                隐藏（不在前台展示）
              </label>
            </div>
          </section>

          <section className="card p-5">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">封面图</h2>
            <div className="mt-3">
              <ImageUploader value={form.cover} onChange={url => update('cover', url)} />
            </div>
            <p className="mt-2 text-xs text-[var(--color-ink-muted)]">
              可选。首页列表不使用封面，封面用于详情页与活动回顾卡片。
            </p>
          </section>

          {id && (
            <button
              type="button"
              className="btn btn-secondary w-full text-[var(--color-danger)]"
              disabled={deleting}
              onClick={remove}
            >
              {deleting ? '删除中…' : '删除这条内容'}
            </button>
          )}
        </aside>
      </div>
    </div>
  )
}
