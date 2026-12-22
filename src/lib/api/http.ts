export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams()
  Object.keys(params).forEach(key => {
    const value = params[key]
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  })
  const query = search.toString()
  return query ? `?${query}` : ''
}

export function authHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, options)
  const data = await res.json().catch(() => ({ ret: 1, msg: '响应解析失败' })) as
    | { ret?: number; msg?: string; code?: string; data?: T }
    | null
  if (!res.ok || !data || data.ret !== 0) {
    throw new ApiError((data && data.msg) || `请求失败 (${res.status})`, res.status, data?.code)
  }
  return data.data as T
}

export function requireAdminToken(token?: string) {
  if (typeof token !== 'string' || !token) throw new Error('管理员凭证无效，请重新登录后再试')
}
