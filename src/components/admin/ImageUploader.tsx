import { useRef, useState } from 'react'
import { uploadImage } from '../../lib/api/upload'
import { getAdminToken, clearAdminToken } from '../../lib/api/adminAuth'
import { Upload } from 'lucide-react'

interface Props {
  value: string
  onChange: (url: string) => void
}

export default function ImageUploader({ value, onChange }: Props) {
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFile(file: File) {
    setUploading(true)
    setError('')
    try {
      const token = await getAdminToken()
      const url = await uploadImage(file, token)
      onChange(url)
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) clearAdminToken()
      setError(err.message || '上传失败')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div>
      {value ? (
        <div className="relative">
          <img src={value} alt="封面预览" className="h-32 w-full rounded-lg object-cover" />
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn btn-secondary px-3 py-1 text-xs" onClick={() => inputRef.current?.click()} disabled={uploading}>
              {uploading ? '上传中…' : '更换'}
            </button>
            <button type="button" className="btn btn-secondary px-3 py-1 text-xs" onClick={() => onChange('')} disabled={uploading}>
              移除
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="flex h-32 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--color-line)] text-xs text-[var(--color-ink-muted)] hover:border-[var(--color-brand)]"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          <Upload size={18} aria-hidden="true" />
          {uploading ? '上传中…' : '选择封面图（≤ 20MB，自动压缩）'}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0]
          if (file) void handleFile(file)
          e.target.value = ''
        }}
      />
      {error && <p role="alert" className="mt-1 text-xs text-[var(--color-danger)]">{error}</p>}
    </div>
  )
}
