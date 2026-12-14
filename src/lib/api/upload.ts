const UPLOAD_URL = '/api/activity-image'
const MAX_UPLOAD = 20 * 1024 * 1024
const MAX_BYTES = 500 * 1024
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const EDGE_STEPS = [1920, 1600, 1280, 1024, 800]
const QUALITY_STEPS = [0.82, 0.72, 0.62, 0.55]
const SKIP_BELOW = 300 * 1024

function isAllowedType(type: string) {
  const t = (type || '').toLowerCase()
  return ALLOWED.indexOf(t) >= 0 || t === 'image/jpg' || t === 'image/pjpeg'
}

function checkFile(file: File) {
  if (!isAllowedType(file.type)) throw new Error('仅支持 JPG/PNG/WebP/GIF 图片')
  if (file.size > MAX_UPLOAD) throw new Error('原图不能超过 20MB')
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '')
  if (!match) throw new Error('图片格式错误')
  const mime = match[1]
  const bin = atob(match[2])
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('图片解码失败'))
    }
    img.src = url
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    if (typeof canvas.toBlob !== 'function') return resolve(null)
    canvas.toBlob(resolve, type, quality)
  })
}

function toJpgName(name: string) {
  const base = String(name || 'image').replace(/\.[^./\\]+$/, '')
  return (base || 'image') + '.jpg'
}

async function compressImage(file: Blob, name: string): Promise<{ blob: Blob; name: string }> {
  const type = (file.type || '').toLowerCase()
  if (type === 'image/gif' || typeof document === 'undefined') {
    return { blob: file, name }
  }
  let img: HTMLImageElement
  try {
    img = await loadImage(file)
  } catch {
    return { blob: file, name }
  }
  const width = img.naturalWidth || img.width
  const height = img.naturalHeight || img.height
  if (!width || !height) return { blob: file, name }

  const longest = Math.max(width, height)
  if (longest <= EDGE_STEPS[0] && file.size <= SKIP_BELOW) return { blob: file, name }

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return { blob: file, name }

  let best: { blob: Blob; name: string } | null = null
  let prevW = 0
  let prevH = 0

  for (const step of EDGE_STEPS) {
    const scale = Math.min(1, step / longest)
    const targetW = Math.max(1, Math.round(width * scale))
    const targetH = Math.max(1, Math.round(height * scale))
    if (targetW === prevW && targetH === prevH) continue
    prevW = targetW
    prevH = targetH

    canvas.width = targetW
    canvas.height = targetH
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, targetW, targetH)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, targetW, targetH)

    for (const quality of QUALITY_STEPS) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', quality)
      if (!blob) continue
      if (!best || blob.size < best.blob.size) best = { blob, name: toJpgName(name) }
      if (blob.size <= MAX_BYTES) return { blob, name: toJpgName(name) }
    }
  }

  if (best && best.blob.size < file.size) return best
  return { blob: file, name }
}

export async function uploadImage(source: File | Blob | string, token: string): Promise<string> {
  if (!token) throw new Error('缺少管理凭证')

  let raw: Blob
  let name: string
  if (typeof source === 'string') {
    raw = dataUrlToBlob(source)
    name = 'image.png'
    if (!isAllowedType(raw.type)) throw new Error('仅支持 JPG/PNG/WebP/GIF 图片')
  } else {
    if (source instanceof File) checkFile(source)
    raw = source
    name = (source as File).name || 'image.png'
  }

  const prepared = await compressImage(raw, name)
  if (prepared.blob.size > MAX_BYTES) {
    throw new Error(
      prepared.blob.type === 'image/gif'
        ? 'GIF 动图无法压缩，请改用 JPG/PNG，或先压到 500KB 以内'
        : '图片压缩后仍超过 500KB，请先裁剪后重试'
    )
  }

  const form = new FormData()
  form.append('file', prepared.blob, prepared.name)

  const res = await fetch(UPLOAD_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form
  })

  if (res.status === 401) {
    const err = new Error('管理凭证已失效，请重试') as Error & { status?: number }
    err.status = 401
    throw err
  }

  const data = await res.json().catch(() => ({ ret: 1, msg: '上传响应解析失败' }))
  if (!res.ok || data.ret !== 0 || !data.url) throw new Error(data.msg || '图片上传失败')
  return data.url as string
}
