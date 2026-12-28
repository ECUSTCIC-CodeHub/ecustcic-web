import { groups as staticGroups } from '../data/qqGroups'

const APP_ID = import.meta.env.VUE_APP_FEISHU_APP_ID || 'cli_a8f1d48265fc500e'
const APP_SECRET = import.meta.env.VUE_APP_FEISHU_APP_SECRET || 'u2NfRSgPlrI4KUhba3389eyj3LSa4aGR'
const GATEWAY = 'https://feishuapi.bestzyq.cn/open-apis'
const APP_TOKEN = 'Y9HBbtQoxawALxs3XK8cOY9pn8g'
const TABLE_ID = 'tblVq51wR2ZPVax4'
const CACHE_KEY = 'cic:qq-groups:v1'
const CACHE_TTL = 10 * 60 * 1000
const TIMEOUT = 8000

export interface GroupInfo {
  id: string
  name: string
  description: string
  category: string
  url: string
  memberCount: number
  maxMemberCount: number
  complete: boolean
}

export type GroupSource = 'remote' | 'cache' | 'static'

interface FeishuText {
  text?: string
  type?: string
}

interface FeishuRecord {
  fields?: Record<string, unknown>
}

function joinText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value
    .filter((item): item is FeishuText => !!item && typeof item === 'object')
    .filter(item => !item.type || item.type === 'text')
    .map(item => String(item.text ?? ''))
    .join('')
    .trim()
}

function linkOf(value: unknown): string {
  if (!value) return ''
  if (typeof value === 'string') return /^https?:\/\//i.test(value) ? value : ''
  if (typeof value === 'object') {
    const link = (value as { link?: unknown }).link
    if (typeof link === 'string' && /^https?:\/\//i.test(link)) return link
  }
  return ''
}

const CATEGORY_MAP: Record<string, string> = {
  学习交流: 'study',
  休闲娱乐: 'game',
  技术讨论: 'tech',
  友好社团: 'social',
  区域性交流群: 'area',
  学院群: 'school'
}

function toGroup(record: FeishuRecord): GroupInfo | null {
  const fields = record.fields
  if (!fields || fields['是否可信'] !== true) return null

  const id = String(fields['QQ群号'] ?? '').trim()
  if (!/^\d{5,12}$/.test(id)) return null

  const name = joinText(fields['群名称'])
  const description = joinText(fields['描述'])
  const members = joinText(fields['群人数']).split('/')
  const memberCount = parseInt(members[0], 10) || 0
  const maxMemberCount = parseInt(members[1], 10) || 0

  return {
    id,
    name: name || description || `QQ 群 ${id}`,
    description: description && description !== name ? description : '',
    category: CATEGORY_MAP[String(fields['类别'] ?? '')] || 'social',
    url: linkOf(fields['加群链接']),
    memberCount,
    maxMemberCount,
    complete: Boolean(name) && memberCount > 0 && maxMemberCount > 0
  }
}

function staticFallback(): GroupInfo[] {
  return staticGroups.map(group => ({
    id: group.id,
    name: group.name,
    description: '',
    category: group.category,
    url: group.url,
    memberCount: 0,
    maxMemberCount: 0,
    complete: false
  }))
}

async function request(path: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(`${GATEWAY}${path}`, { ...init, signal })
  if (!res.ok) throw new Error(`飞书接口返回 ${res.status}`)
  return res.json()
}

async function fetchRemote(signal: AbortSignal): Promise<GroupInfo[]> {
  const auth = await request(
    '/auth/v3/tenant_access_token/internal',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: APP_ID, app_secret: APP_SECRET })
    },
    signal
  ) as { code?: number; tenant_access_token?: string }
  if (auth.code !== 0 || !auth.tenant_access_token) throw new Error('获取飞书访问令牌失败')

  const groups: GroupInfo[] = []
  let pageToken = ''
  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({ page_size: '100' })
    if (pageToken) query.set('page_token', pageToken)
    const data = await request(
      `/bitable/v1/apps/${APP_TOKEN}/tables/${TABLE_ID}/records/search?${query}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.tenant_access_token}`
        },
        body: '{}'
      },
      signal
    ) as {
      code?: number
      data?: { has_more?: boolean; page_token?: string; items?: FeishuRecord[] }
    }
    if (data.code !== 0 || !data.data) throw new Error('读取飞书群列表失败')

    const items = Array.isArray(data.data.items) ? data.data.items : []
    items.forEach(item => {
      const group = toGroup(item)
      if (group) groups.push(group)
    })

    if (!data.data.has_more || !data.data.page_token) break
    pageToken = data.data.page_token
  }
  if (!groups.length) throw new Error('飞书群列表为空')
  return groups
}

function readCache(): GroupInfo[] | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as { ts?: number; groups?: unknown }
    if (!data || typeof data.ts !== 'number' || Date.now() - data.ts > CACHE_TTL) return null
    if (!Array.isArray(data.groups)) return null
    return data.groups as GroupInfo[]
  } catch {
    return null
  }
}

function writeCache(groups: GroupInfo[]) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), groups }))
  } catch {
    // 存储不可用或超出配额时放弃缓存，不影响页面展示
  }
}

export interface GroupsResult {
  groups: GroupInfo[]
  source: GroupSource
}

export async function loadGroups(): Promise<GroupsResult> {
  const cached = readCache()
  if (cached?.length) return { groups: cached, source: 'cache' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT)
  try {
    const groups = await fetchRemote(controller.signal)
    writeCache(groups)
    return { groups, source: 'remote' }
  } catch {
    return { groups: staticFallback(), source: 'static' }
  } finally {
    clearTimeout(timer)
  }
}

export function fallbackGroups(): GroupInfo[] {
  return staticFallback()
}

export function groupAvatar(id: string): string {
  return `https://p.qlogo.cn/gh/${id}/${id}/640`
}
