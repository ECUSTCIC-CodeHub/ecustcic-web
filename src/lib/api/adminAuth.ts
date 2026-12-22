import { ApiError } from './http'

let memory: { token: string; exp: number } | null = null
const FALLBACK_TTL = 5 * 60 * 1000
const MAX_TTL = 30 * 60 * 1000

export interface CurrentUser {
  uid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
}

export function clearAdminToken() {
  memory = null
}

export async function getAdminToken(force = false): Promise<string> {
  if (!force && memory && memory.exp > Date.now()) return memory.token

  let res: Response
  try {
    res = await fetch('/api/auth/token', { credentials: 'include' })
  } catch {
    throw new ApiError('网络异常，无法校验管理权限', 0)
  }
  if (res.status === 401) throw new ApiError('未登录或会话已过期，请重新登录', 401)
  if (res.status === 403) throw new ApiError('当前账号不是管理员，无权发布内容', 403)
  if (!res.ok) throw new ApiError('获取管理凭证失败（' + res.status + '）', res.status)

  const data = await res.json().catch(() => null)
  if (!data || data.ret !== 0 || !data.data || !data.data.token) {
    throw new ApiError((data && data.msg) || '获取管理凭证失败', res.status)
  }
  const ttlSeconds = Number(data.data.expiresIn)
  const ttl = Number.isFinite(ttlSeconds) && ttlSeconds > 0
    ? Math.min(ttlSeconds * 1000, MAX_TTL)
    : FALLBACK_TTL
  memory = { token: data.data.token, exp: Date.now() + Math.max(ttl - 60 * 1000, 30 * 1000) }
  return memory.token
}

export async function fetchCurrentUser(): Promise<CurrentUser | null> {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'include' })
    if (!res.ok) return null
    const data = await res.json()
    return data && data.ret === 0 ? (data.data as CurrentUser | null) : null
  } catch {
    return null
  }
}

export function loginUrl(redirect?: string): string {
  const target = typeof redirect === 'string' && redirect
    ? redirect
    : window.location.pathname + window.location.search + window.location.hash
  return `/api/auth/login?redirect=${encodeURIComponent(target)}`
}
