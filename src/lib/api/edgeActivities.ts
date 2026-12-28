import { ApiError, authHeaders, buildQuery, requestJson } from './http'

const BASE = '/api/activity'

export interface ContentItem {
  id: number | string
  kind: string
  title: string
  date: string
  author: string
  cover: string
  summary: string
  link: string
  hidden: boolean
  hasContent: boolean
  excerpt: string
  imageKeys: string[]
  createdAt?: string
  updatedAt?: string
  content?: string
}

export interface ContentListResponse {
  activities: ContentItem[]
  total: number
  hiddenIncluded?: boolean
}

export interface ActivityQuery {
  kind?: string
  limit?: number
  includeHidden?: boolean
  token?: string
}

export function getActivities(options: ActivityQuery | number = {}): Promise<ContentItem[]> {
  const opts = typeof options === 'number' ? { limit: options } : options
  const query = buildQuery({
    kind: opts.kind,
    limit: opts.limit,
    includeHidden: opts.includeHidden ? '1' : ''
  })
  return requestJson<ContentListResponse>(`${BASE}/all${query}`, { headers: authHeaders(opts.token) })
    .then(res => (Array.isArray(res?.activities) ? res.activities : []))
}

export function getActivityDetail(
  id: string | number,
  options: { token?: string; includeHidden?: boolean } = {}
): Promise<ContentItem> {
  const query = buildQuery({ id, includeHidden: options.includeHidden ? '1' : '' })
  return requestJson<ContentItem>(`${BASE}/detail${query}`, { headers: authHeaders(options.token) })
}

export interface SaveContentPayload {
  id?: number | string | null
  kind?: string
  title: string
  date: string
  author?: string
  cover?: string
  summary?: string
  content?: string
  link?: string
  hidden?: boolean
}

export async function saveActivity(payload: SaveContentPayload, adminToken: string): Promise<ContentItem> {
  if (typeof adminToken !== 'string' || !adminToken) throw new Error('管理员凭证无效，请重新登录后再试')
  return requestJson<ContentItem>(`${BASE}/all`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(adminToken) },
    body: JSON.stringify(payload)
  })
}

export async function deleteActivity(id: string | number, adminToken: string): Promise<void> {
  if (typeof adminToken !== 'string' || !adminToken) throw new Error('管理员凭证无效，请重新登录后再试')
  const res = await fetch(`${BASE}/detail${buildQuery({ id })}`, {
    method: 'DELETE',
    headers: authHeaders(adminToken)
  })
  const data = await res.json().catch(() => ({ ret: 1, msg: '响应解析失败' }))
  if (!res.ok || data.ret !== 0) {
    throw new ApiError(data.msg || `请求失败 (${res.status})`, res.status, data.code)
  }
}
