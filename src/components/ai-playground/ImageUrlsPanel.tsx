import { useEffect, useRef, useState } from 'react'
import { FileImage, Image, Plus, X } from 'lucide-react'
import { validImageUrl } from '../../lib/api/aiPlayground'

interface Props {
  enabled: boolean
  images: string[]
  onToggle: () => void
  onChange: (images: string[]) => void
}

interface ImageRow {
  key: string
  value: string
}

let rowSeq = 0
function makeRow(value = ''): ImageRow {
  rowSeq += 1
  return { key: 'img-row-' + rowSeq, value }
}

function collectValues(rows: ImageRow[]): string[] {
  const values: string[] = []
  rows.forEach(row => {
    const value = String(row.value || '').trim()
    if (value && values.indexOf(value) === -1) values.push(value)
  })
  return values
}

export default function ImageUrlsPanel({ enabled, images, onToggle, onChange }: Props) {
  const [rows, setRows] = useState<ImageRow[]>(() => [makeRow()])
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setRows(prev => {
      const external = (images || []).map(item => String(item || ''))
      if (external.join('\u0000') === prev.map(row => row.value).join('\u0000')) return prev
      const next = external.map(value => makeRow(value))
      if (!external.length || external[external.length - 1] !== '') next.push(makeRow())
      return next
    })
  }, [images])

  function notify(nextRows: ImageRow[]) {
    onChange(collectValues(nextRows))
  }

  function updateRow(key: string, value: string) {
    setRows(prev => prev.map(row => (row.key === key ? { ...row, value } : row)))
  }

  function addItem() {
    if (!enabled) return
    setRows(prev => [...prev, makeRow()])
    requestAnimationFrame(() => {
      const inputs = listRef.current?.querySelectorAll('input')
      const last = inputs && inputs[inputs.length - 1]
      if (last) last.focus()
    })
  }

  function removeItem(index: number) {
    if (!enabled) return
    const next = rows.filter((_, i) => i !== index)
    const result = next.length ? next : [makeRow()]
    setRows(result)
    notify(result)
  }

  function isValid(value: string) {
    const text = String(value || '').trim()
    return !text || validImageUrl(text)
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
          <Image size={13} aria-hidden="true" />
          图片地址
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="启用图片多模态输入"
            title={enabled ? '点击关闭' : '点击开启'}
            className={`pg-switch ${enabled ? 'on' : ''}`}
            onClick={onToggle}
          >
            <span className="pg-switch-dot" />
          </button>
          <button
            type="button"
            aria-label="新增图片地址"
            title="新增图片地址"
            className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-brand)] text-white transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={!enabled}
            onClick={addItem}
          >
            <Plus size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className={`mt-1 text-[11px] leading-relaxed text-[var(--color-ink-muted)] ${enabled ? '' : 'opacity-60'}`}>
        启用后可添加图片 URL 进行多模态对话；在对话输入框直接粘贴图片会自动开启并转为 Base64
      </p>
      <div ref={listRef} className={`mt-2 flex max-h-36 flex-col gap-1.5 overflow-y-auto ${enabled ? '' : 'opacity-60'}`}>
        {rows.map((row, index) => {
          const valid = isValid(row.value)
          return (
            <div key={row.key} className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <FileImage
                  size={12}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]"
                />
                <input
                  type="text"
                  value={row.value}
                  className="pg-field pg-mono w-full py-1.5 pl-7 pr-2 text-[11px]"
                  placeholder={`https://example.com/image${index + 1}.jpg 或 data:image/…;base64,…`}
                  title={valid ? '' : '地址需为 http(s) 链接或 data:image Base64'}
                  aria-label={`图片地址 ${index + 1}`}
                  aria-invalid={!valid}
                  disabled={!enabled}
                  onChange={e => updateRow(row.key, e.target.value)}
                  onBlur={() => notify(rows)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      notify(rows)
                    }
                  }}
                />
              </div>
              <button
                type="button"
                aria-label={`删除第${index + 1}条图片地址`}
                title={`删除第${index + 1}条图片地址`}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-40"
                disabled={!enabled}
                onClick={() => removeItem(index)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
