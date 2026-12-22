import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'

const PRESETS = ['优秀群友', '优秀群主', '优秀管理员', '优秀机器人', '优秀复读机', '优秀志愿者']

const TEMPLATES = {
  horizontal: 'ep-KmswvuJyDYRF',
  vertical: 'ep-Qq0aaRBjgQVS'
} as const

interface FormData {
  name: string
  descriptionTitle: string
  descriptionPrefix: string
  descriptionSuffix: string
}

const DEFAULT_FORM: FormData = {
  name: '',
  descriptionTitle: '',
  descriptionPrefix: '在二零二四到二零二五学年表现优秀，在活跃社团群聊气氛方面发挥了先锋模范作用，被评为我社',
  descriptionSuffix: '，特发此证，以资鼓励'
}

function todayText() {
  const today = new Date()
  return `${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日`
}

export default function CertificateForm() {
  const [form, setForm] = useState<FormData>(DEFAULT_FORM)
  const [selectedTitle, setSelectedTitle] = useState('')
  const [orientation, setOrientation] = useState<'horizontal' | 'vertical'>('horizontal')
  const [url, setUrl] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const requestRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const urlRef = useRef<string | null>(null)

  useEffect(() => {
    urlRef.current = url
  }, [url])

  useEffect(() => {
    return () => {
      requestRef.current += 1
      abortRef.current?.abort()
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    }
  }, [])

  function update<K extends keyof FormData>(key: K, value: FormData[K]) {
    setForm(prev => ({ ...prev, [key]: value }))
  }

  function onTitleChange(value: string) {
    setSelectedTitle(value)
    if (value && value !== 'custom') update('descriptionTitle', value)
    else if (value === 'custom') update('descriptionTitle', '')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (submitting) return
    if (!form.name || !form.descriptionTitle || !form.descriptionPrefix || !form.descriptionSuffix) {
      setError('请填写所有必填字段并选择证书方向')
      return
    }
    const version = ++requestRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setSubmitting(true)
    setError('')
    if (url) {
      URL.revokeObjectURL(url)
      setUrl(null)
    }

    try {
      const res = await fetch('https://ciczs.bestzyq.cn/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'OE-TEMPLATE-ID': TEMPLATES[orientation]
        },
        body: JSON.stringify({
          title: '荣誉证书',
          subtitle: 'CERTIFICATE OF HONOR',
          text: '',
          name: form.name,
          descriptionPrefix: form.descriptionPrefix,
          descriptionSuffix: form.descriptionSuffix,
          descriptionTitle: form.descriptionTitle,
          signatureName1: todayText(),
          signatureTitle1: '日期',
          signatureName2: 'CIC计算机信息交流协会',
          signatureTitle2: '发证单位'
        }),
        signal: controller.signal
      })
      if (!res.ok) throw new Error('证书生成失败，请稍后重试')
      const blob = await res.blob()
      if (version !== requestRef.current) return
      setUrl(URL.createObjectURL(new Blob([blob], { type: 'image/png' })))
    } catch (e) {
      if ((e as Error).name === 'AbortError' || version !== requestRef.current) return
      setError('证书生成失败，请稍后重试')
    } finally {
      if (version === requestRef.current) setSubmitting(false)
    }
  }

  function download() {
    if (!url) return
    const link = document.createElement('a')
    link.href = url
    link.download = `${form.name}-荣誉证书.png`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  function reset() {
    requestRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    setSubmitting(false)
    if (url) URL.revokeObjectURL(url)
    setUrl(null)
    setForm(DEFAULT_FORM)
    setSelectedTitle('')
    setOrientation('horizontal')
    setError('')
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <form onSubmit={submit} className="card p-6">
        <h2 className="text-lg font-bold text-[var(--color-ink)]">证书信息填写</h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">请填写以下信息，系统将为您生成荣誉证书。</p>

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="cert-name" className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
              姓名/昵称 <span className="text-[var(--color-danger)]">*</span>
            </label>
            <input id="cert-name" required className="field" value={form.name} placeholder="请输入证书获得者姓名/昵称" onChange={e => update('name', e.target.value)} />
          </div>

          <div>
            <label htmlFor="cert-title" className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
              荣誉称号 <span className="text-[var(--color-danger)]">*</span>
            </label>
            <select id="cert-title" className="field" value={selectedTitle} onChange={e => onTitleChange(e.target.value)}>
              <option value="">-- 请选择或自定义 --</option>
              {PRESETS.map(name => (
                <option key={name} value={name}>{name}</option>
              ))}
              <option value="custom">自定义...</option>
            </select>
            {selectedTitle === 'custom' && (
              <input
                required
                className="field mt-2"
                value={form.descriptionTitle}
                placeholder="请输入自定义荣誉称号"
                onChange={e => update('descriptionTitle', e.target.value)}
              />
            )}
          </div>

          <div>
            <label htmlFor="cert-prefix" className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
              描述前缀 <span className="text-[var(--color-danger)]">*</span>
            </label>
            <textarea id="cert-prefix" required rows={3} className="field" value={form.descriptionPrefix} onChange={e => update('descriptionPrefix', e.target.value)} />
          </div>

          <div>
            <label htmlFor="cert-suffix" className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
              描述后缀 <span className="text-[var(--color-danger)]">*</span>
            </label>
            <textarea id="cert-suffix" required rows={2} className="field" value={form.descriptionSuffix} onChange={e => update('descriptionSuffix', e.target.value)} />
          </div>

          <fieldset>
            <legend className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
              证书方向 <span className="text-[var(--color-danger)]">*</span>
            </legend>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="orientation" checked={orientation === 'horizontal'} onChange={() => setOrientation('horizontal')} /> 横版证书
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="orientation" checked={orientation === 'vertical'} onChange={() => setOrientation('vertical')} /> 竖版证书
              </label>
            </div>
          </fieldset>
        </div>

        {error && <p role="alert" className="mt-4 text-sm text-[var(--color-danger)]">{error}</p>}

        <div className="mt-6 flex flex-wrap gap-3">
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? '生成中…' : '生成证书'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={reset}>重置</button>
        </div>

        <p className="mt-4 text-xs text-[var(--color-ink-muted)]">
          使用说明：仅供娱乐，华东理工大学 CIC 计算机信息交流协会不对生成证书内容负责。
        </p>
      </form>

      <section className="card p-6">
        <h2 className="text-lg font-bold text-[var(--color-ink)]">证书预览</h2>
        <div className="mt-4 flex min-h-56 items-center justify-center rounded-xl border border-dashed border-[var(--color-line)] bg-[var(--color-surface-alt)] p-4">
          {url ? (
            <img src={url} alt="荣誉证书预览" className="max-w-full rounded-lg" />
          ) : (
            <p className="max-w-sm text-center text-sm text-[var(--color-ink-muted)]">
              填写左侧表单并点击「生成证书」按钮后，证书将显示在此处。
            </p>
          )}
        </div>
        {url && (
          <button type="button" className="btn btn-primary mt-4" onClick={download}>
            <Download size={15} aria-hidden="true" /> 下载证书
          </button>
        )}
      </section>
    </div>
  )
}
