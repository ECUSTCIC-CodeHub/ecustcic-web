export interface PlaygroundConfig {
  name: string
  baseUrl: string
  apiKey: string
  model: string
  systemPrompt: string
  temperature: number
  temperatureEnabled: boolean
  topP: number
  topPEnabled: boolean
  frequencyPenalty: number
  frequencyPenaltyEnabled: boolean
  presencePenalty: number
  presencePenaltyEnabled: boolean
  maxTokens: number
  maxTokensEnabled: boolean
  seed: string
  seedEnabled: boolean
  stream: boolean
  imagesEnabled: boolean
  images: string[]
  useCustom: boolean
  customTemplate: string
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

const STORAGE_KEY = 'ecustcic-ai-playground-v1'

export function defaultConfig(): PlaygroundConfig {
  return {
    name: '',
    baseUrl: 'https://ai.ecustcic.com/api/v1',
    apiKey: '',
    model: '',
    systemPrompt: '',
    temperature: 0.7,
    temperatureEnabled: true,
    topP: 1,
    topPEnabled: false,
    frequencyPenalty: 0,
    frequencyPenaltyEnabled: false,
    presencePenalty: 0,
    presencePenaltyEnabled: false,
    maxTokens: 4096,
    maxTokensEnabled: true,
    seed: '',
    seedEnabled: false,
    stream: true,
    imagesEnabled: false,
    images: [],
    useCustom: false,
    customTemplate: ''
  }
}

const NUMERIC_STRING_FIELDS = ['seed']

export function isNumericField(key: string, fallback: unknown) {
  return typeof fallback === 'number' || NUMERIC_STRING_FIELDS.indexOf(key) !== -1
}

export function isCompatibleValue(saved: unknown, fallback: unknown, key: string): boolean {
  if (saved === null || saved === undefined) return false
  if (Array.isArray(fallback)) return Array.isArray(saved)
  if (isNumericField(key, fallback)) {
    if (typeof saved === 'string') return saved.trim() === '' || Number.isFinite(Number(saved))
    return typeof saved === 'number' && Number.isFinite(saved)
  }
  return typeof saved === typeof fallback
}

export function loadConfig(): PlaygroundConfig {
  const base = defaultConfig()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return base
    const saved = JSON.parse(raw) || {}
    const target = base as unknown as Record<string, unknown>
    const source = saved as Record<string, unknown>
    Object.keys(base).forEach(key => {
      const incoming = source[key]
      if (!isCompatibleValue(incoming, target[key], key)) return
      target[key] = incoming
    })
    if (!String(base.baseUrl).trim()) base.baseUrl = defaultConfig().baseUrl
    return base
  } catch {
    return base
  }
}

export function saveConfig(config: PlaygroundConfig): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
    return true
  } catch (e) {
    if (e && ((e as DOMException).name === 'QuotaExceededError' || (e as { code?: number }).code === 22)) {
      throw new Error('浏览器本地存储空间不足，保存失败。内联 Base64 图片占用较大，建议改用图片 URL 或减少图片数量。')
    }
    return false
  }
}

function decodeURIComponentSafe(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function parseUrlConfig(query: Record<string, string | string[] | undefined>): Partial<PlaygroundConfig> | null {
  if (!query) return null
  const pick = (...values: Array<string | string[] | undefined>) => {
    for (const value of values) {
      const raw = Array.isArray(value) ? value[0] : value
      const trimmed = String(raw ?? '').trim()
      if (trimmed) return trimmed
    }
    return ''
  }
  const api = pick(query.api, query.endpoint, query.base)
  const key = pick(query.key, query.apikey, query.k)
  if (!api && !key) return null

  const config: Partial<PlaygroundConfig> = {}
  const model = pick(query.model)
  const name = pick(query.name, query.title)

  if (api) {
    const trimmed = api
    if (trimmed.indexOf('{') === 0) {
      const tpl = decodeURIComponentSafe(trimmed)
      let parsed: Record<string, unknown> | null = null
      try {
        parsed = JSON.parse(tpl)
      } catch {
        parsed = null
      }
      config.useCustom = true
      config.customTemplate = tpl
      if (parsed) {
        if (typeof parsed.baseUrl === 'string' && parsed.baseUrl) config.baseUrl = parsed.baseUrl
        if (typeof parsed.model === 'string' && parsed.model) config.model = parsed.model
      }
    } else {
      config.baseUrl = normalizeBaseUrl(trimmed)
      config.useCustom = false
    }
  }
  if (key) config.apiKey = key
  if (model) config.model = model
  if (name) config.name = name
  return config
}

export function normalizeBaseUrl(url: string): string {
  let base = String(url || '').trim()
  if (!base.startsWith('http://') && !base.startsWith('https://')) base = 'https://' + base
  while (base.charAt(base.length - 1) === '/') base = base.slice(0, -1)
  if (base.slice(-17) === '/chat/completions') base = base.slice(0, -17)
  return base
}

function authHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (apiKey) {
    headers.Authorization = 'Bearer ' + apiKey
    headers['x-api-key'] = apiKey
  }
  return headers
}

function extractChoiceText(obj: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!obj) return null
  const choices = obj.choices as Array<Record<string, unknown>> | undefined
  const choice = (choices && choices[0]) || null
  if (!choice) return null
  if (choice.message) return choice.message as Record<string, unknown>
  if (choice.delta) return choice.delta as Record<string, unknown>
  return choice.text ? { content: choice.text, reasoningContent: '' } : null
}

function detectEventType(message: Record<string, unknown> | null) {
  if (!message) return 'other'
  if (message.content) return 'content'
  if (message.reasoning_content || message.reasoningContent) return 'reasoning'
  if (typeof message.role === 'string' && message.role) return 'role'
  return 'empty'
}

export function validImageUrl(value: unknown): boolean {
  const v = String(value || '').trim()
  return /^https?:\/\//i.test(v) || /^data:image\/[a-z0-9.+-]+;base64,/i.test(v)
}

export function sanitizeImages(images: unknown): string[] {
  if (!Array.isArray(images)) return []
  const seen: Record<string, boolean> = {}
  const list: string[] = []
  images.forEach(item => {
    const url = String(item || '').trim()
    if (!url || seen[url] || !validImageUrl(url)) return
    seen[url] = true
    list.push(url)
  })
  return list
}

export const SAMPLING_PARAMS = [
  { key: 'temperature', wire: 'temperature', min: 0, max: 2 },
  { key: 'topP', wire: 'top_p', min: 0, max: 1 },
  { key: 'frequencyPenalty', wire: 'frequency_penalty', min: -2, max: 2 },
  { key: 'presencePenalty', wire: 'presence_penalty', min: -2, max: 2 },
  { key: 'maxTokens', wire: 'max_tokens', min: 1, max: 1048576, integer: true }
] as const

export const SEED_RANGE: [number, number] = [0, 2147483647]

function clampNumber(value: unknown, min: number, max: number, integer?: boolean): number | null {
  let num = Number(value)
  if (!Number.isFinite(num)) return null
  if (integer) num = Math.round(num)
  if (num < min) num = min
  if (num > max) num = max
  return num
}

function toOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function scopeImages(config: PlaygroundConfig) {
  return config.imagesEnabled ? sanitizeImages(config.images) : []
}

interface BuiltRequest {
  payload: Record<string, unknown>
  outputPath: string
}

function buildRequestPayload(config: PlaygroundConfig, images: string[], history: ChatMessage[]): BuiltRequest {
  const scopedConfig = { ...config, images }
  if (!scopedConfig.useCustom) {
    const payload: Record<string, unknown> = {
      model: scopedConfig.model,
      messages: history.slice()
    }
    SAMPLING_PARAMS.forEach(param => {
      if (!(scopedConfig as unknown as Record<string, unknown>)[param.key + 'Enabled']) return
      const raw = toOptionalNumber((scopedConfig as unknown as Record<string, unknown>)[param.key])
      if (raw === null) return
      const num = clampNumber(raw, param.min, param.max, 'integer' in param ? param.integer : false)
      if (num === null) return
      payload[param.wire] = num
    })
    if (scopedConfig.seedEnabled) {
      const rawSeed = toOptionalNumber(scopedConfig.seed)
      if (rawSeed !== null) {
        const seed = clampNumber(rawSeed, SEED_RANGE[0], SEED_RANGE[1], true)
        if (seed !== null) payload.seed = seed
      }
    }
    if (scopedConfig.stream) payload.stream = true
    const extraTemplate = String(scopedConfig.customTemplate || '').trim()
    if (extraTemplate && extraTemplate.indexOf('{') !== 0) {
      mergeExtraLines(payload, extraTemplate)
    }
    if (scopedConfig.images.length) appendImagesToPayload(payload, scopedConfig.images)
    return { payload, outputPath: '' }
  }

  const template = String(scopedConfig.customTemplate || '').trim()
  if (template.indexOf('{') === 0) {
    const hasImagePlaceholder = template.indexOf('{{images}}') !== -1
    const scopedImages = hasImagePlaceholder ? [] : images
    const rendered = renderJsonTemplate(template, scopedConfig, history, scopedImages)
    let body: Record<string, unknown>
    try {
      body = JSON.parse(rendered)
    } catch (e) {
      throw new Error('自定义请求体模板渲染后不是合法 JSON，请检查占位符/引号转义：' + (e as Error).message)
    }
    const outputPath = typeof body.outputPath === 'string' ? body.outputPath : ''
    delete body.outputPath
    if (scopedImages.length) appendImagesToPayload(body, scopedImages)
    return { payload: body, outputPath }
  }

  return {
    payload: {
      prompt: renderTextTemplate(template, scopedConfig, history, images),
      stream: !!scopedConfig.stream
    },
    outputPath: ''
  }
}

export function buildPreviewRequest(config: PlaygroundConfig, messages: ChatMessage[]): BuiltRequest {
  const history: ChatMessage[] = []
  const list = Array.isArray(messages) ? messages : []
  const hasSystem = list.some(msg => msg && msg.role === 'system' && String(msg.content || '').trim())
  const sys = String(config.systemPrompt || '').trim()
  if (sys && !hasSystem) history.push({ role: 'system', content: sys })
  list.forEach(msg => {
    const content = String(msg.content || '').trim()
    if (!content) return
    history.push({ role: msg.role, content })
  })
  return buildRequestPayload(config, scopeImages(config), history)
}

export function buildActualRequest(config: PlaygroundConfig, question: string): BuiltRequest {
  const text = String(question || '').trim() || '（空消息）'
  return buildRequestPayload(config, scopeImages(config), [{ role: 'user', content: text }])
}

function appendImagesToPayload(payload: Record<string, unknown>, images: string[]) {
  if (!images.length || !Array.isArray(payload.messages)) return
  const messages = payload.messages as Array<Record<string, unknown>>
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== 'user') continue
    const content = messages[i].content
    const parts: Array<Record<string, unknown>> = Array.isArray(content)
      ? (content as Array<Record<string, unknown>>).filter(part => part && typeof part === 'object')
      : [{ type: 'text', text: String(content ?? '') }]
    images.forEach(url => parts.push({ type: 'image_url', image_url: { url } }))
    messages[i].content = parts
    return
  }
}

export interface StreamEvent {
  seq: number
  type: string
  id: string
  parsed: Record<string, unknown> | null
  raw: string
}

export interface SendHandlers {
  onDelta?: (text: string) => void
  onReasoning?: (text: string) => void
  onEvent?: (event: StreamEvent) => void
  signal?: AbortSignal
  outputPath?: string
}

export interface SendResult {
  content: string
  reasoning: string
  usage: Record<string, unknown> | null
  raw: Record<string, unknown> | null
  events?: StreamEvent[]
  interrupted?: string | null
}

export async function sendMessage(config: PlaygroundConfig, messages: ChatMessage[], handlers: SendHandlers = {}): Promise<SendResult> {
  const opts = handlers
  const custom = config.useCustom
  const url = custom
    ? normalizeRequestUrl(config.baseUrl)
    : normalizeBaseUrl(config.baseUrl) + '/chat/completions'

  const { payload, outputPath: templateOutputPath } = buildRequestPayload(config, scopeImages(config), messages)
  const outputPath = opts.outputPath || templateOutputPath
  const headers = authHeaders(config.apiKey)
  const stream = config.stream

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: opts.signal
    })
  } catch (e) {
    if (e && (e as Error).name === 'AbortError') throw e
    const msg = String((e && (e as Error).message) || '')
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
      throw new Error('网络请求失败：可能是 Base URL 写错、目标站点禁用了跨域（CORS），或需要校园网 / 代理环境')
    }
    throw new Error('网络请求失败：' + msg)
  }

  if (!response.ok) {
    let detail = ''
    try {
      const text = await response.text()
      try {
        const data = JSON.parse(text)
        detail = (data.error && data.error.message) || data.message || text
      } catch {
        detail = text
      }
    } catch {
      detail = ''
    }
    detail = String(detail || '').slice(0, 300)
    throw new Error('请求失败（HTTP ' + response.status + (response.statusText ? ' ' + response.statusText : '') + '）' + (detail ? '：' + detail : ''))
  }

  if (!stream) {
    let data: Record<string, unknown>
    try {
      data = await response.json()
    } catch {
      throw new Error('响应不是合法的 JSON，请确认 Base URL 指向的是 OpenAI 兼容接口')
    }
    const message = extractChoiceText(data) || {}
    return {
      content: String(message.content || ''),
      reasoning: String(message.reasoning_content || message.reasoningContent || ''),
      usage: (data.usage as Record<string, unknown>) || null,
      raw: data
    }
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text()
    const deltaMatch = text.match(/"content"\s*:\s*"((?:[^"\\]|\\.)*)"/)
    return { content: deltaMatch ? decodeJsonString(deltaMatch[1]) : text, reasoning: '', usage: null, raw: null }
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let rawText = ''
  let content = ''
  let reasoning = ''
  let usage: Record<string, unknown> | null = null
  const events: StreamEvent[] = []
  let readError: unknown = null

  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>
    try {
      chunk = await reader.read()
    } catch (e) {
      if (e && (e as Error).name === 'AbortError') throw e
      readError = e
      break
    }
    if (chunk.done) break
    const text = decoder.decode(chunk.value, { stream: true })
    rawText += text
    buffer += text

    let idx: number
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, '')
      buffer = buffer.slice(idx + 1)
      if (!line || line.charAt(0) === ':') continue
      if (line.indexOf('data:') !== 0) continue
      const dataStr = line.slice(5).trim()

      if (dataStr === '[DONE]') {
        const event = { seq: events.length + 1, type: 'done', id: '', parsed: null, raw: '[DONE]' }
        events.push(event)
        opts.onEvent?.(event)
        continue
      }
      if (!dataStr) continue

      let parsed: Record<string, unknown> | null
      try {
        parsed = JSON.parse(dataStr)
      } catch {
        const event = { seq: events.length + 1, type: 'other', id: '', parsed: null, raw: dataStr }
        events.push(event)
        opts.onEvent?.(event)
        continue
      }
      if (parsed && parsed.usage) usage = parsed.usage as Record<string, unknown>

      const message = extractChoiceText(parsed)
      const event: StreamEvent = {
        seq: events.length + 1,
        type: detectEventType(message),
        id: typeof parsed?.id === 'string' ? parsed.id : '',
        parsed,
        raw: dataStr
      }
      events.push(event)
      opts.onEvent?.(event)

      if (!message) continue
      const rc = String(message.reasoning_content || message.reasoningContent || '')
      const cc = String(message.content || '')
      if (rc) {
        reasoning += rc
        opts.onReasoning?.(rc)
      }
      if (cc) {
        content += cc
        opts.onDelta?.(cc)
      }
    }
  }

  rawText += decoder.decode()
  if (buffer.trim()) {
    const line = buffer.replace(/\r$/, '')
    buffer = ''
    if (line && line.charAt(0) !== ':' && line.indexOf('data:') === 0) {
      const dataStr = line.slice(5).trim()
      if (dataStr === '[DONE]') {
        const event = { seq: events.length + 1, type: 'done', id: '', parsed: null, raw: '[DONE]' }
        events.push(event)
        opts.onEvent?.(event)
      } else if (dataStr) {
        let parsed: Record<string, unknown> | null
        try {
          parsed = JSON.parse(dataStr)
        } catch {
          parsed = null
        }
        const event: StreamEvent = parsed
          ? {
              seq: events.length + 1,
              type: detectEventType(extractChoiceText(parsed)),
              id: typeof parsed.id === 'string' ? parsed.id : '',
              parsed,
              raw: dataStr
            }
          : { seq: events.length + 1, type: 'other', id: '', parsed: null, raw: dataStr }
        events.push(event)
        opts.onEvent?.(event)
        if (parsed && parsed.usage) usage = parsed.usage as Record<string, unknown>
        const extraText = extractChoiceText(parsed)
        if (extraText && extraText.content) {
          content += String(extraText.content)
          opts.onDelta?.(String(extraText.content))
        }
        if (extraText) {
          const extraReasoning = String(extraText.reasoning_content || extraText.reasoningContent || '')
          if (extraReasoning) {
            reasoning += extraReasoning
            opts.onReasoning?.(extraReasoning)
          }
        }
      }
    }
  }

  let rawBody: Record<string, unknown> | null = null
  if (custom && !content && !reasoning && rawText.trim()) {
    let parsed: Record<string, unknown> | null
    try {
      parsed = JSON.parse(rawText.trim())
    } catch {
      parsed = null
    }
    if (parsed && typeof parsed === 'object') {
      rawBody = parsed
      content = extractCustomContent(parsed, opts.outputPath || outputPath)
    }
  }

  if (readError && !content && !reasoning) {
    throw new Error('流式响应读取失败：' + ((readError as Error)?.message || '网络异常'))
  }

  if (readError) {
    const message = '响应流中断：' + ((readError as Error)?.message || '网络异常')
    const event = { seq: events.length + 1, type: 'error', id: '', parsed: null, raw: message }
    events.push(event)
    opts.onEvent?.(event)
    return { content, reasoning, usage, raw: rawBody, events, interrupted: message }
  }

  return { content, reasoning, usage, raw: rawBody, events, interrupted: null }
}

export async function fetchModels(config: PlaygroundConfig): Promise<string[]> {
  const url = normalizeBaseUrl(config.baseUrl) + '/models'
  let response: Response
  try {
    response = await fetch(url, { method: 'GET', headers: authHeaders(config.apiKey) })
  } catch (e) {
    throw new Error('拉取模型列表失败：' + ((e as Error)?.message || '网络异常'))
  }
  if (!response.ok) {
    throw new Error('拉取模型列表失败（HTTP ' + response.status + '），可手动填写模型名')
  }
  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error('模型列表响应不是合法 JSON')
  }
  const record = data as Record<string, unknown>
  const list: unknown = (record && (record.data || record.models)) || data
  if (!Array.isArray(list)) return []
  const names = list
    .map((item: unknown) => {
      if (typeof item === 'string') return item
      if (item && typeof item === 'object') {
        const entry = item as Record<string, unknown>
        return String(entry.id || entry.name || entry.model || '')
      }
      return ''
    })
    .filter(Boolean)
    .map(name => name.trim())
    .filter(Boolean)
  return Array.from(new Set(names)).sort()
}

function pickByPath(obj: unknown, path: string): string {
  const parts = String(path).split('.')
  let cur: unknown = obj
  for (let i = 0; i < parts.length; i++) {
    const key = parts[i]
    if (cur === null || cur === undefined) return ''
    if (Object.prototype.hasOwnProperty.call(cur, key)) {
      cur = (cur as Record<string, unknown>)[key]
    } else if (/^\d+$/.test(key)) {
      cur = (cur as unknown[])[Number(key)]
    } else {
      return ''
    }
  }
  if (cur === null || cur === undefined) return ''
  return typeof cur === 'object' ? JSON.stringify(cur) : String(cur)
}

function normalizeRequestUrl(baseUrl: string): string {
  const base = String(baseUrl || '').trim()
  if (!base) throw new Error('自定义模式下 baseUrl 不能为空')
  if (base.indexOf('http://') === 0 || base.indexOf('https://') === 0) return base
  throw new Error('自定义请求体模式下 baseUrl 必须是完整的 http(s) 地址')
}

function lastUserQuestion(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') return String(messages[i].content)
  }
  const last = messages[messages.length - 1] || { content: '' }
  return typeof last.content === 'string' ? last.content : ''
}

function renderJsonTemplate(template: string, config: PlaygroundConfig, messages: ChatMessage[], images: string[]): string {
  const values: Record<string, unknown> = {
    messages,
    question: lastUserQuestion(messages),
    model: config.model || '',
    images
  }
  return template.replace(/\{\{(messages|question|model|images)\}\}/g, (match, name: string, offset: number, full: string) => {
    const value = values[name]
    if (insideJsonString(full, offset)) {
      const text = typeof value === 'string' ? value : JSON.stringify(value)
      return JSON.stringify(text).slice(1, -1)
    }
    return JSON.stringify(value)
  })
}

function insideJsonString(text: string, offset: number): boolean {
  let inString = false
  for (let i = 0; i < offset; i++) {
    if (text.charAt(i) === '"' && text.charAt(i - 1) !== '\\') inString = !inString
  }
  return inString
}

function renderTextTemplate(template: string, config: PlaygroundConfig, messages: ChatMessage[], images: string[]): string {
  const question = lastUserQuestion(messages)
  return template
    .replace(/\{\{question\}\}/g, question)
    .replace(/\{\{messages\}\}/g, JSON.stringify(messages))
    .replace(/\{\{images\}\}/g, JSON.stringify(images || []))
    .replace(/\{\{model\}\}/g, config.model || '')
}

function mergeExtraLines(payload: Record<string, unknown>, extra: string) {
  String(extra)
    .split('\n')
    .forEach(line => {
      const trimmed = line.trim()
      if (!trimmed) return
      const pos = trimmed.indexOf(':')
      if (pos === -1) return
      const key = trimmed.slice(0, pos).trim()
      let value: unknown = trimmed.slice(pos + 1).trim()
      try {
        value = JSON.parse(value as string)
      } catch {
        // 保留字符串原样
      }
      payload[key] = value
    })
}

function decodeJsonString(str: string): string {
  try {
    return JSON.parse('"' + str + '"')
  } catch {
    return str
  }
}

export function extractCustomContent(rawBody: Record<string, unknown> | null, outputPath?: string): string {
  if (!rawBody) return ''
  if (outputPath) {
    const picked = pickByPath(rawBody, outputPath)
    if (picked) return picked
  }
  const message = extractChoiceText(rawBody)
  if (message && typeof message.content === 'string') return message.content
  return typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody)
}
