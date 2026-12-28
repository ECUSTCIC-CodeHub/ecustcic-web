import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  buildActualRequest,
  buildPreviewRequest,
  defaultConfig,
  fetchModels,
  isCompatibleValue,
  loadConfig,
  parseUrlConfig,
  SAMPLING_PARAMS,
  sanitizeImages,
  saveConfig,
  SEED_RANGE,
  sendMessage,
  validImageUrl,
  type ChatMessage,
  type PlaygroundConfig,
  type StreamEvent
} from '../lib/api/aiPlayground'
import { copyText } from '../lib/utils/clipboard'
import { renderMarkdown } from '../lib/utils/markdown'
import { ChevronDown, ChevronUp, Send, Square } from 'lucide-react'

const MAX_CHARS = 8000

interface Message extends ChatMessage {
  id: string
  images?: string[]
  reasoning?: string
  usage?: Record<string, unknown> | null
  ts?: number
}

interface SamplingParam {
  key: string
  label: string
  type: 'range' | 'number'
  step: number
  decimals?: number
  placeholder?: string
  help: string
  min: number
  max: number
  integer?: boolean
}

const SAMPLING_META: Record<string, { label: string; type: 'range' | 'number'; step: number; decimals?: number; placeholder?: string; help: string }> = {
  temperature: { label: 'Temperature', type: 'range', step: 0.1, decimals: 1, help: '控制输出的随机性和创造性，越高越发散' },
  topP: { label: 'Top P', type: 'range', step: 0.01, decimals: 2, help: '核采样，控制词汇选择的多样性' },
  frequencyPenalty: { label: 'Frequency Penalty', type: 'range', step: 0.1, decimals: 1, help: '频率惩罚，减少重复词汇的出现' },
  presencePenalty: { label: 'Presence Penalty', type: 'range', step: 0.1, decimals: 1, help: '存在惩罚，鼓励讨论新话题' },
  maxTokens: { label: 'Max Tokens', type: 'number', step: 1, placeholder: '不填则不限制', help: '单次回复的最大长度' },
  seed: { label: 'Seed', type: 'number', step: 1, placeholder: '可选', help: '相同种子下回复更可复现，并非所有模型支持' }
}

const SAMPLING_PARAMS_UI: SamplingParam[] = [
  ...SAMPLING_PARAMS.map(p => ({
    ...SAMPLING_META[p.key],
    key: p.key as string,
    min: p.min,
    max: p.max,
    integer: 'integer' in p ? Boolean(p.integer) : false
  })),
  { ...SAMPLING_META.seed, key: 'seed', min: SEED_RANGE[0], max: SEED_RANGE[1], integer: true }
]

const PRESETS = ['用一句话介绍一下你自己。', '帮我把这段话润色成更专业的表达：xxx', '写一个 Python 函数，判断字符串是否为回文。']

let messageSeq = 0
function createMessage(message: Omit<Message, 'id' | 'ts'>): Message {
  messageSeq += 1
  return { ...message, id: 'm' + messageSeq, ts: Date.now() }
}

export default function AiPlayground() {
  const [config, setConfig] = useState<PlaygroundConfig>(() => defaultConfig())
  const [urlConfig, setUrlConfig] = useState<PlaygroundConfig | null>(null)
  const [showConfig, setShowConfig] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const [imageDraft, setImageDraft] = useState('')
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelFilterActive, setModelFilterActive] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [generating, setGenerating] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [streamReasoning, setStreamReasoning] = useState('')
  const [showDebug, setShowDebug] = useState(false)
  const [showTips, setShowTips] = useState(true)
  const [configError, setConfigError] = useState('')
  const [sseEvents, setSseEvents] = useState<StreamEvent[]>([])
  const [lastRequestAt, setLastRequestAt] = useState('')
  const [mediaWide, setMediaWide] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const initializedRef = useRef(false)

  useEffect(() => {
    if (initializedRef.current) return
    initializedRef.current = true
    const loaded = loadConfig()
    setConfig(loaded)
    const params = new URLSearchParams(window.location.search)
    const query: Record<string, string> = {}
    params.forEach((value, key) => {
      query[key] = value
    })
    const fromUrl = parseUrlConfig(query)
    if (fromUrl) setUrlConfig(fromUrl)
    const query2 = window.matchMedia('(min-width: 1024px)')
    setMediaWide(query2.matches)
    const onChange = (e: MediaQueryListEvent) => setMediaWide(e.matches)
    query2.addEventListener('change', onChange)
    return () => query2.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const box = messagesRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [messages, streamText, streamReasoning])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 200) + 'px'
  }, [input])

  const persist = useCallback((next: PlaygroundConfig) => {
    setConfig(next)
    try {
      if (!saveConfig(next)) setConfigError('配置保存失败，请检查浏览器存储设置')
    } catch (e) {
      setConfigError((e as Error).message)
    }
  }, [])

  function patchConfig(patch: Partial<PlaygroundConfig>) {
    persist({ ...config, ...patch })
  }

  const hasConfig = useMemo(() => {
    if (!String(config.baseUrl || '').trim()) return false
    if (config.useCustom) return !!String(config.customTemplate || '').trim()
    return !!String(config.model || '').trim()
  }, [config])

  const overLimit = input.trim().length > MAX_CHARS

  const filteredModels = useMemo(() => {
    if (!models.length) return []
    if (!modelFilterActive || !config.model.trim()) return models
    const query = config.model.trim().toLowerCase()
    return models.filter(name => name.toLowerCase().includes(query))
  }, [models, modelFilterActive, config.model])

  const configVisible = showConfig || mediaWide

  const composerImages = useMemo(() => {
    if (!config.imagesEnabled) return []
    const seen = new Set<string>()
    const list: Array<{ url: string; index: number }> = []
    config.images.forEach((url, index) => {
      const value = String(url || '').trim()
      if (!validImageUrl(value) || seen.has(value)) return
      seen.add(value)
      list.push({ url: value, index })
    })
    return list
  }, [config.images, config.imagesEnabled])

  const presetUrl = useMemo(() => {
    if (typeof window === 'undefined' || config.useCustom) return ''
    const params: string[] = []
    if (config.baseUrl) params.push('api=' + encodeURIComponent(config.baseUrl))
    if (config.model) params.push('model=' + encodeURIComponent(config.model))
    if (!params.length) return ''
    return `${window.location.origin}/service/ai-playground?${params.join('&')}`
  }, [config.baseUrl, config.model, config.useCustom])

  function buildRequestMessages(source: ChatMessage[] = messages) {
    const list: ChatMessage[] = []
    const sys = String(config.systemPrompt || '').trim()
    if (sys) list.push({ role: 'system', content: sys })
    source.forEach(msg => {
      const content = String(msg.content || '').trim()
      if (!content) return
      list.push({ role: msg.role, content })
    })
    const LIMIT = 60
    if (list.length <= LIMIT) return list
    const system = list[0] && list[0].role === 'system' ? list[0] : null
    const rest = system ? list.slice(1) : list
    const kept = rest.slice(-LIMIT)
    return system ? [system, ...kept] : kept
  }

  const previewPayload = useMemo(() => {
    if (!hasConfig) return null
    try {
      return buildPreviewRequest(config, buildRequestMessages()).payload
    } catch {
      return null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, messages, hasConfig])

  const lastQuestion = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i].content
    }
    return ''
  }, [messages])

  const actualPayload = useMemo(() => {
    if (!hasConfig || !lastQuestion) return null
    try {
      return buildActualRequest(config, lastQuestion).payload
    } catch {
      return null
    }
  }, [config, lastQuestion, hasConfig])

  function clearUrlParams() {
    const url = new URL(window.location.href)
    ;['api', 'endpoint', 'base', 'key', 'apikey', 'k', 'model', 'name', 'title'].forEach(key => url.searchParams.delete(key))
    window.history.replaceState({}, '', url)
    setUrlConfig(null)
  }

  function applyImport() {
    if (!urlConfig) return
    const source = urlConfig as unknown as Record<string, unknown>
    const next: Record<string, unknown> = { ...defaultConfig(), ...config }
    ;['name', 'baseUrl', 'apiKey', 'model', 'systemPrompt', 'useCustom', 'customTemplate'].forEach(key => {
      const value = source[key]
      if (value === undefined || value === null || value === '') return
      next[key] = value
    })
    if (config.model && !urlConfig.model) next.model = config.model
    persist(next as unknown as PlaygroundConfig)
    setModels([])
    setModelFilterActive(false)
    setShowConfig(false)
    setConfigError('')
    clearUrlParams()
  }

  async function loadModels() {
    if (!config.baseUrl) {
      setConfigError('请先填写 API Base URL')
      return
    }
    setConfigError('')
    setModelsLoading(true)
    try {
      const list = await fetchModels(config)
      setModels(list)
      if (!list.length) setConfigError('模型列表为空，请手动填写模型名')
    } catch (e) {
      setModels([])
      setConfigError((e as Error).message || '模型列表加载失败')
    } finally {
      setModelsLoading(false)
    }
  }

  function resetConfig() {
    if (!window.confirm('确定恢复默认配置？当前配置将被清除。')) return
    persist(defaultConfig())
    setModels([])
    setModelFilterActive(false)
    setConfigError('')
  }

  function addImages(values: string[]) {
    patchConfig({ images: sanitizeImages([...config.images, ...values]) })
  }

  function removeImage(index: number) {
    if (generating) return
    const next = config.images.slice()
    next.splice(index, 1)
    patchConfig({ images: next })
  }

  function onPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    if (generating) return
    const items = event.clipboardData?.items
    const files: File[] = []
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) files.push(file)
        }
      }
    }
    if (!files.length) return
    if (!event.clipboardData.getData('text/plain').trim()) event.preventDefault()
    if (!config.imagesEnabled) patchConfig({ imagesEnabled: true })
    files.forEach(file => {
      if (!/^image\//.test(file.type)) return
      if (file.size > 4 * 1024 * 1024) {
        setConfigError('粘贴的图片过大（超过 4MB），请压缩后再试或改用图片 URL')
        return
      }
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = String(reader.result || '')
        if (config.images.includes(dataUrl)) {
          setConfigError('该图片已在图片列表中')
          return
        }
        setConfigError('')
        addImages([dataUrl])
      }
      reader.readAsDataURL(file)
    })
  }

  async function generate(nextMessages: ChatMessage[] = messages) {
    if (generating) return
    setGenerating(true)
    setStreamText('')
    setStreamReasoning('')
    setSseEvents([])
    setLastRequestAt(new Date().toLocaleString())
    const controller = new AbortController()
    abortRef.current = controller
    let content = ''
    let reasoning = ''

    try {
      const result = await sendMessage(config, buildRequestMessages(nextMessages), {
        onDelta: delta => {
          content += delta
          setStreamText(content)
        },
        onReasoning: delta => {
          reasoning += delta
          setStreamReasoning(reasoning)
        },
        onEvent: event => setSseEvents(prev => [...prev, event]),
        signal: controller.signal
      })
      if (result.interrupted) setConfigError(result.interrupted)
      setMessages(prev => [
        ...prev,
        createMessage({
          role: 'assistant',
          content: result.content || '（模型返回空内容）',
          reasoning: result.reasoning || '',
          usage: result.usage || null
        })
      ])
    } catch (e) {
      const err = e as Error
      if (err.name === 'AbortError') {
        const part = content.trim()
        setMessages(prev => [
          ...prev,
          createMessage({
            role: 'assistant',
            content: part || '（已停止生成）',
            reasoning,
            usage: null
          })
        ])
      } else {
        setConfigError(err.message || '请求失败，请检查配置')
      }
    } finally {
      abortRef.current = null
      setGenerating(false)
      setStreamText('')
      setStreamReasoning('')
    }
  }

  function send() {
    const text = input.trim()
    if (generating) return
    if (!text) {
      setConfigError('请输入消息内容')
      return
    }
    if (text.length > MAX_CHARS) {
      setConfigError('单条消息不能超过 ' + MAX_CHARS + ' 字符')
      return
    }
    if (!hasConfig) {
      setShowConfig(true)
      setConfigError('请先完善模型配置（Base URL、模型名等）')
      return
    }
    setConfigError('')
    const images = config.imagesEnabled ? sanitizeImages(config.images) : []
    const nextMessages = [...messages, createMessage({ role: 'user', content: text, images })]
    setMessages(nextMessages)
    setInput('')
    generate(nextMessages)
  }

  function stop() {
    abortRef.current?.abort()
  }

  function clearChat() {
    if (!messages.length) return
    if (generating) stop()
    setMessages([])
    setConfigError('')
  }

  function applyPreset(text: string) {
    setInput(text)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  function retryFrom(id: string) {
    if (generating) return
    const index = messages.findIndex(m => m.id === id)
    if (index === -1) return
    const msg = messages[index]
    const isUser = msg.role === 'user'
    const next = messages.slice(0, index + (isUser ? 1 : 0))
    if (!isUser) next.push(createMessage({ role: 'user', content: msg.content, images: msg.images || [] }))
    setMessages(next)
    generate(next)
  }

  function editMessage(id: string) {
    if (generating) return
    const index = messages.findIndex(m => m.id === id)
    if (index === -1) return
    setMessages(messages.slice(0, index))
    setInput(messages[index].content)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  function deleteMessage(id: string) {
    if (generating) return
    setMessages(messages.filter(m => m.id !== id))
  }

  function switchRole(id: string) {
    if (generating) return
    setMessages(messages.map(m => (m.id === id ? { ...m, role: 'user', reasoning: undefined, usage: null } : m)))
  }

  function copyMessage(content: string) {
    copyText(content).then(ok => {
      if (!ok) setConfigError('复制失败，请手动选择文本复制')
    })
  }

  function exportChat() {
    const exportableConfig = { ...config } as Record<string, unknown>
    delete exportableConfig.apiKey
    delete exportableConfig.name
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      config: exportableConfig,
      messages: messages.map(m => ({ role: m.role, content: m.content }))
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'ai-playground-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1500)
  }

  function importChatFile(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || '{}'))
        if (Array.isArray(data.messages)) {
          setMessages(
            data.messages
              .filter((m: Message) => m && (m.role === 'user' || m.role === 'assistant' || m.role === 'system'))
              .map((m: Message) => createMessage({
                role: m.role === 'system' ? 'assistant' : m.role,
                content: String(m.content || '')
              }))
          )
        }
        if (data.config && typeof data.config === 'object') {
          const summary = [data.config.baseUrl, data.config.model].filter(Boolean).join(' · ')
          const merge = !summary || window.confirm('导入文件包含接入配置：' + summary + '\n是否同时应用该配置（将覆盖当前配置）？')
          if (!merge) {
            setConfigError('已导入对话，配置保持不变')
            return
          }
          const defaults = defaultConfig() as unknown as Record<string, unknown>
          const next: Record<string, unknown> = { ...defaults, ...(config as unknown as Record<string, unknown>) }
          Object.keys(defaults).forEach(key => {
            const incoming = data.config[key]
            if (isCompatibleValue(incoming, defaults[key], key) && incoming !== '') next[key] = incoming
          })
          persist(next as unknown as PlaygroundConfig)
          setModels([])
          setModelFilterActive(false)
        }
        setConfigError('导入完成')
      } catch {
        setConfigError('导入失败：文件不是合法 JSON')
      }
    }
    reader.onerror = () => setConfigError('导入失败：文件读取错误')
    reader.readAsText(file)
  }

  function renderParamValue(param: SamplingParam) {
    const raw = (config as unknown as Record<string, unknown>)[param.key]
    if (raw === '' || raw === null || raw === undefined) return '—'
    const num = Number(raw)
    if (!Number.isFinite(num)) return '—'
    return num.toFixed(param.decimals ?? 0)
  }

  function clampParam(param: SamplingParam, value: string) {
    if (value === '') return patchConfig({ [param.key]: '' } as unknown as Partial<PlaygroundConfig>)
    let num = Number(value)
    if (!Number.isFinite(num)) return patchConfig({ [param.key]: '' } as unknown as Partial<PlaygroundConfig>)
    if (param.integer) num = Math.round(num)
    if (num < param.min) num = param.min
    if (num > param.max) num = param.max
    patchConfig({ [param.key]: num } as unknown as Partial<PlaygroundConfig>)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <aside className={`card min-w-0 p-4 ${generating ? 'opacity-90' : ''}`}>
        {!configVisible ? (
          <button type="button" className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setShowConfig(true)}>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[var(--color-ink)]">
                {hasConfig ? config.model || '模型已就绪' : '尚未配置'}
              </span>
              <span className="mt-0.5 block truncate text-xs text-[var(--color-ink-muted)]">
                {config.baseUrl || '未填写接入地址'}
              </span>
            </span>
            <ChevronDown size={16} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
          </button>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--color-ink)]">模型配置</h2>
              {!mediaWide && (
                <button type="button" className="text-xs text-[var(--color-ink-muted)]" onClick={() => setShowConfig(false)}>
                  收起 <ChevronUp size={12} className="inline" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="mt-4 space-y-4">
              <label className="flex items-center justify-between text-sm text-[var(--color-ink)]">
                自定义请求体模式
                <input
                  type="checkbox"
                  checked={config.useCustom}
                  onChange={e => patchConfig({ useCustom: e.target.checked })}
                />
              </label>

              {config.useCustom && (
                <div>
                  <label htmlFor="pg-custom-template" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">
                    请求体 / Prompt 模板
                  </label>
                  <textarea
                    id="pg-custom-template"
                    rows={6}
                    className="field-mono field"
                    placeholder="{}"
                    value={config.customTemplate}
                    onChange={e => patchConfig({ customTemplate: e.target.value })}
                  />
                  <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                    以 {'{'} 开头视为 JSON 请求体模板，可用 {'{{question}}'}、{'{{messages}}'}、{'{{model}}'}、{'{{images}}'} 占位；否则视为纯文本 Prompt。
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="pg-base-url" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">Base URL</label>
                <input
                  id="pg-base-url"
                  className="field-mono field"
                  placeholder="https://ai.ecustcic.com/api/v1"
                  value={config.baseUrl}
                  onChange={e => patchConfig({ baseUrl: e.target.value })}
                />
              </div>

              <div>
                <label htmlFor="pg-api-key" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">API Key</label>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <input
                      id="pg-api-key"
                      type={showKey ? 'text' : 'password'}
                      className="field-mono field"
                      placeholder="sk-…"
                      autoComplete="new-password"
                      value={config.apiKey}
                      onChange={e => patchConfig({ apiKey: e.target.value })}
                    />
                  </div>
                  <button type="button" className="btn btn-secondary shrink-0 whitespace-nowrap px-3" onClick={() => setShowKey(v => !v)} aria-label={showKey ? '隐藏密钥' : '显示密钥'}>
                    {showKey ? '隐藏' : '显示'}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="pg-model" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">模型</label>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <input
                      id="pg-model"
                      className="field-mono field"
                      placeholder="填写模型名，或输入关键字筛选"
                      value={config.model}
                      onChange={e => {
                        setModelFilterActive(true)
                        patchConfig({ model: e.target.value })
                      }}
                    />
                  </div>
                  <button type="button" className="btn btn-secondary shrink-0 whitespace-nowrap px-3" onClick={loadModels} disabled={modelsLoading}>
                    {modelsLoading ? '…' : '拉取'}
                  </button>
                </div>
                {filteredModels.length > 0 && (
                  <ul className="mt-2 max-h-40 space-y-1 overflow-auto rounded-lg border border-[var(--color-line)] p-1 text-xs">
                    {filteredModels.map(name => (
                      <li key={name}>
                        <button
                          type="button"
                          className="field-mono w-full rounded px-2 py-1 text-left hover:bg-[var(--color-surface-alt)]"
                          onClick={() => {
                            patchConfig({ model: name })
                            setModelFilterActive(false)
                          }}
                        >
                          {name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <label htmlFor="pg-system" className="mb-1 block text-xs font-medium text-[var(--color-ink-soft)]">System Prompt</label>
                <textarea
                  id="pg-system"
                  rows={3}
                  className="field"
                  value={config.systemPrompt}
                  onChange={e => patchConfig({ systemPrompt: e.target.value })}
                />
              </div>

              <fieldset className="space-y-3">
                <legend className="text-xs font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">采样参数</legend>
                {SAMPLING_PARAMS_UI.map(param => {
                  const enabled = Boolean((config as unknown as Record<string, unknown>)[param.key + 'Enabled'])
                  const raw = (config as unknown as Record<string, unknown>)[param.key as keyof PlaygroundConfig]
                  return (
                    <div key={param.key} className="rounded-lg border border-[var(--color-line)] p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <label className="font-medium text-[var(--color-ink)]">{param.label}</label>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={e => patchConfig({ [param.key + 'Enabled']: e.target.checked } as unknown as Partial<PlaygroundConfig>)}
                        />
                      </div>
                      {enabled && (
                        <>
                          {param.type === 'range' ? (
                            <input
                              type="range"
                              className="mt-2 w-full"
                              min={param.min}
                              max={param.max}
                              step={param.step}
                              value={Number(raw)}
                              onChange={e => clampParam(param, e.target.value)}
                            />
                          ) : (
                            <input
                              type="number"
                              className="field mt-2"
                              step={param.step}
                              min={param.min}
                              max={param.max}
                              placeholder={param.placeholder}
                              value={String(raw ?? '')}
                              onChange={e => clampParam(param, e.target.value)}
                            />
                          )}
                          <p className="mt-1 flex justify-between text-[11px] text-[var(--color-ink-muted)]">
                            <span>{param.help}</span>
                            <span>{renderParamValue(param)}</span>
                          </p>
                        </>
                      )}
                    </div>
                  )
                })}
              </fieldset>

              <label className="flex items-center justify-between text-sm text-[var(--color-ink)]">
                流式输出
                <input type="checkbox" checked={config.stream} onChange={e => patchConfig({ stream: e.target.checked })} />
              </label>

              <label className="flex items-center justify-between text-sm text-[var(--color-ink)]">
                多模态图片
                <input
                  type="checkbox"
                  checked={config.imagesEnabled}
                  onChange={e => patchConfig({ imagesEnabled: e.target.checked })}
                />
              </label>

              {config.imagesEnabled && (
                <ul className="space-y-2 text-xs">
                  {config.images.map((url, index) => (
                    <li key={`${url.slice(0, 24)}-${index}`} className="flex items-center gap-2 rounded-lg border border-[var(--color-line)] p-2">
                      <span className="min-w-0 flex-1 truncate font-mono">{url}</span>
                      <button type="button" className="text-[var(--color-danger)]" onClick={() => removeImage(index)}>删除</button>
                    </li>
                  ))}
                  <li className="flex gap-2">
                    <label className="sr-only" htmlFor="pg-image-url">图片地址</label>
                    <input
                      id="pg-image-url"
                      className="field-mono field"
                      placeholder="https://… 或 data:image/…"
                      value={imageDraft}
                      onChange={e => setImageDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary shrink-0"
                      onClick={() => {
                        if (!validImageUrl(imageDraft)) return
                        addImages([imageDraft])
                        setImageDraft('')
                      }}
                    >
                      添加
                    </button>
                  </li>
                </ul>
              )}

              <button type="button" className="text-xs text-[var(--color-danger)]" onClick={resetConfig}>恢复默认配置</button>
            </div>
          </>
        )}
      </aside>

      <section className="flex min-w-0 flex-col gap-4">
        {urlConfig && (
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div>
              <p className="font-semibold text-[var(--color-ink)]">检测到 URL 中的接入配置</p>
              <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                {urlConfig.baseUrl}
                {urlConfig.model ? ` · ${urlConfig.model}` : ''}
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={applyImport}>一键导入</button>
          </div>
        )}

        <div className="card flex min-h-[28rem] flex-col">
          <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-3">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">对话</h2>
            <div className="flex items-center gap-2 text-xs">
              <button type="button" className="btn btn-secondary px-3 py-1" onClick={() => setShowDebug(v => !v)}>
                {showDebug ? '隐藏调试' : '调试'}
              </button>
              {hasConfig && <button type="button" className="btn btn-secondary px-3 py-1" onClick={exportChat}>导出</button>}
              <button type="button" className="btn btn-secondary px-3 py-1" onClick={() => fileInputRef.current?.click()}>导入</button>
              <button type="button" className="btn btn-secondary px-3 py-1" onClick={clearChat}>清空</button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0]
                  if (file) importChatFile(file)
                  e.target.value = ''
                }}
              />
            </div>
          </div>

          <div ref={messagesRef} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {messages.length === 0 && !generating && (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-sm text-[var(--color-ink-muted)]">在左侧配置模型后，就可以开始对话。</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {PRESETS.map(preset => (
                    <button key={preset} type="button" className="rounded-full border border-[var(--color-line)] px-3 py-1 text-xs text-[var(--color-ink-soft)] hover:border-[var(--color-brand)]" onClick={() => applyPreset(preset)}>
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map(msg => (
              <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                    msg.role === 'user'
                      ? 'bg-[var(--color-brand)] text-white'
                      : 'border border-[var(--color-line)] bg-[var(--color-surface-alt)] text-[var(--color-ink)]'
                  }`}
                >
                  {msg.role === 'assistant' ? (
                    <div className="prose-cic text-sm" dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content) }} />
                  ) : (
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{msg.content}</p>
                  )}
                  {msg.images && msg.images.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {msg.images.map(url => (
                        <img key={url.slice(0, 32)} src={url} alt="" className="max-h-28 rounded-lg" />
                      ))}
                    </div>
                  )}
                  {showDebug && msg.reasoning && msg.reasoning.trim() && (
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-[var(--color-surface)] p-2 text-xs text-[var(--color-ink-muted)]">{msg.reasoning}</pre>
                  )}
                  {msg.usage && (
                    <p className="mt-1 text-[11px] text-[var(--color-ink-muted)]">
                      tokens: {String((msg.usage as Record<string, unknown>).total_tokens ?? '—')}
                    </p>
                  )}
                </div>
                {msg.role === 'assistant' && !generating && (
                  <div className="mt-1 flex gap-2 text-[11px] text-[var(--color-ink-muted)]">
                    <button type="button" onClick={() => retryFrom(msg.id)}>重试</button>
                    <button type="button" onClick={() => copyMessage(msg.content)}>复制</button>
                    <button type="button" onClick={() => switchRole(msg.id)}>转为 user</button>
                    <button type="button" onClick={() => deleteMessage(msg.id)}>删除</button>
                  </div>
                )}
                {msg.role === 'user' && !generating && (
                  <div className="mt-1 flex gap-2 text-[11px] text-[var(--color-ink-muted)]">
                    <button type="button" onClick={() => editMessage(msg.id)}>编辑</button>
                    <button type="button" onClick={() => deleteMessage(msg.id)}>删除</button>
                  </div>
                )}
              </div>
            ))}

            {generating && (
              <div className="flex flex-col items-start">
                <div className="max-w-[85%] rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface-alt)] px-4 py-2.5 text-sm text-[var(--color-ink)]">
                  {showDebug && streamReasoning && (
                    <pre className="mb-2 whitespace-pre-wrap text-xs text-[var(--color-ink-muted)]">{streamReasoning}</pre>
                  )}
                  {streamText ? (
                    <div className="prose-cic text-sm" dangerouslySetInnerHTML={{ __html: renderMarkdown(streamText) }} />
                  ) : (
                    <span className="text-[var(--color-ink-muted)]">生成中…</span>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-[var(--color-line)] p-4">
            {composerImages.length > 0 && (
              <ul className="mb-2 flex flex-wrap gap-2">
                {composerImages.map(item => (
                  <li key={`${item.url.slice(0, 24)}-${item.index}`} className="flex items-center gap-2 rounded-lg border border-[var(--color-line)] px-2 py-1 text-xs">
                    <span className="max-w-40 truncate font-mono">{item.url}</span>
                    <button type="button" onClick={() => removeImage(item.index)} aria-label="移除图片">×</button>
                  </li>
                ))}
              </ul>
            )}

            {configError && <p role="alert" className="mb-2 text-sm text-[var(--color-danger)]">{configError}</p>}

            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                rows={1}
                className="field min-h-11 min-w-0 flex-1 resize-none"
                placeholder="输入消息，Enter 发送"
                value={input}
                onChange={e => setInput(e.target.value)}
                onPaste={onPaste}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
              {generating ? (
                <button type="button" className="btn btn-secondary w-auto shrink-0 whitespace-nowrap" onClick={stop}>
                  <Square size={14} aria-hidden="true" /> 停止
                </button>
              ) : (
                <button type="button" className="btn btn-primary w-auto shrink-0 whitespace-nowrap" onClick={send} disabled={overLimit}>
                  <Send size={14} aria-hidden="true" /> 发送
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--color-ink-muted)]">
              {input.trim().length} / {MAX_CHARS} 字符 · Enter 发送，Shift+Enter 换行 · 请求由浏览器直连目标 API
            </p>
          </div>
        </div>

        {showDebug && (
          <section className="card p-4 text-xs">
            <h3 className="text-sm font-bold text-[var(--color-ink)]">调试信息</h3>
            <p className="mt-1 text-[var(--color-ink-muted)]">最近请求：{lastRequestAt || '—'}</p>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1 font-semibold text-[var(--color-ink-soft)]">预览请求体（完整上下文）</p>
                <pre className="max-h-64 overflow-auto rounded-lg bg-[var(--color-surface-alt)] p-2">{previewPayload ? JSON.stringify(previewPayload, null, 2) : '—'}</pre>
              </div>
              <div>
                <p className="mb-1 font-semibold text-[var(--color-ink-soft)]">实际请求体（仅当前消息）</p>
                <pre className="max-h-64 overflow-auto rounded-lg bg-[var(--color-surface-alt)] p-2">{actualPayload ? JSON.stringify(actualPayload, null, 2) : '—'}</pre>
              </div>
            </div>
            <p className="mt-3 mb-1 font-semibold text-[var(--color-ink-soft)]">SSE 事件流（{sseEvents.length}）</p>
            <pre className="max-h-56 overflow-auto rounded-lg bg-[var(--color-surface-alt)] p-2">
              {sseEvents.map(event => `#${event.seq} ${event.type} ${event.raw}`).join('\n') || '—'}
            </pre>
          </section>
        )}

        <section className="card p-4 text-xs text-[var(--color-ink-soft)]">
          <button type="button" className="mb-2 flex items-center gap-1 text-sm font-bold text-[var(--color-ink)]" onClick={() => setShowTips(v => !v)}>
            使用提示 {showTips ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
          {showTips && (
            <ul className="list-disc space-y-1 pl-4">
              <li>配置与 API Key 只保存在本机浏览器，不经过本站服务器。</li>
              <li>支持 URL 带入：<code>/service/ai-playground?api=BASE_URL&amp;key=YOUR_KEY</code>（api/endpoint/base 皆可，另可选 model）。</li>
              <li>自定义请求体模式可接入任意 HTTP 后端，配合 outputPath 提取响应字段。</li>
              <li>开启调试可查看预览请求体、实际请求体与 SSE 事件流。</li>
            </ul>
          )}
          {presetUrl && (
            <button type="button" className="mt-2 text-[var(--color-brand-dark)]" onClick={() => copyText(presetUrl)}>
              复制本配置链接
            </button>
          )}
        </section>
      </section>
    </div>
  )
}
