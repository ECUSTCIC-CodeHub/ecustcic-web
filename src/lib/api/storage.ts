import { ApiError } from './http'

const BASE = '/api/storage'

export interface BlobItem {
  key: string
  size: number | null
}

export interface StorageList {
  blobs: BlobItem[]
  total: number
  truncated?: boolean
}

async function request<T>(url: string, options: RequestInit, token: string): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` }
  })
  const data = await res.json().catch(() => ({ ret: 1, msg: '响应解析失败' }))
  if (!res.ok || data.ret !== 0) {
    throw new ApiError(data.msg || `请求失败 (${res.status})`, res.status, data.code)
  }
  return data.data as T
}

export function listBlobs(token: string, options: { withSize?: boolean } = {}): Promise<StorageList> {
  const withSize = options.withSize === false ? '0' : '1'
  return request<StorageList>(`${BASE}?withSize=${withSize}`, {}, token)
}

export function deleteBlob(token: string, key: string): Promise<unknown> {
  return request(`${BASE}?key=${encodeURIComponent(key)}`, { method: 'DELETE' }, token)
}
