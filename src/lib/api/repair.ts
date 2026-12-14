import { authHeaders, buildQuery, requestJson, requireAdminToken } from './http'

const BASE = '/api/repair'

export interface RepairChallenge {
  token: string
  question: string
  expiresIn: number
}

export interface RepairOrder {
  id: number | string
  name: string
  studentNumber: string
  computer?: string
  description: string
  mobilephone?: string
  qqNumber?: string
  status: string
  staffNote?: string
  createdAt: string
  updatedAt?: string
  handledAt?: string | null
}

export interface RepairListResponse {
  orders: RepairOrder[]
  total: number
  limit: number
  offset: number
}

export interface RepairQuery {
  status?: string
  keyword?: string
  from?: string
  to?: string
  limit?: number
  offset?: number
  token?: string
}

export function fetchRepairChallenge(): Promise<RepairChallenge> {
  return requestJson<RepairChallenge>(`${BASE}/challenge`)
}

export interface RepairPayload {
  name: string
  studentNumber: string
  computer: string
  description: string
  mobilephone: string
  qqNumber: string
  website?: string
  captchaToken?: string
  captchaAnswer?: string
}

export function submitRepairOrder(payload: RepairPayload): Promise<{ id: number | string; createdAt: string }> {
  return requestJson(`${BASE}/new`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
}

export function getRepairOrders(options: RepairQuery = {}): Promise<RepairListResponse> {
  requireAdminToken(options.token)
  const query = buildQuery({
    status: options.status,
    keyword: options.keyword,
    from: options.from,
    to: options.to,
    limit: options.limit,
    offset: options.offset
  })
  return requestJson<RepairListResponse>(`${BASE}/list${query}`, { headers: authHeaders(options.token) })
}

export function updateRepairOrder(order: { id: number | string; status: string; staffNote?: string }, token: string): Promise<RepairOrder> {
  requireAdminToken(token)
  return requestJson<RepairOrder>(`${BASE}/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ id: order.id, status: order.status, staffNote: order.staffNote })
  })
}

export interface BatchResult {
  updated?: number
  deleted?: number
  missing: (number | string)[]
}

export function batchUpdateRepairOrders({ ids = [], status }: { ids: (number | string)[]; status: string }, token: string): Promise<BatchResult> {
  requireAdminToken(token)
  return requestJson<BatchResult>(`${BASE}/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ ids, status })
  })
}

export function batchDeleteRepairOrders(ids: (number | string)[], token: string): Promise<BatchResult> {
  requireAdminToken(token)
  const query = ids.length ? `?${new URLSearchParams({ ids: ids.join(',') })}` : ''
  return requestJson<BatchResult>(`${BASE}/batch${query}`, {
    method: 'DELETE',
    headers: authHeaders(token)
  })
}

export async function deleteRepairOrder(id: number | string, token: string): Promise<void> {
  requireAdminToken(token)
  await requestJson<unknown>(`${BASE}/detail${buildQuery({ id })}`, {
    method: 'DELETE',
    headers: authHeaders(token)
  })
}
