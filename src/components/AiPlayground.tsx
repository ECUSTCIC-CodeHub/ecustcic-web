import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react'
import { ChevronDown, ChevronUp, Lightbulb, Share2 } from 'lucide-react'
import {
  buildActualRequest,
  buildPreviewRequest,
  defaultConfig,
  fetchModels,
  isCompatibleValue,
  loadConfig,
  parseUrlConfig,
  sanitizeImages,
  saveConfig,
  sendMessage,
  validImageUrl,
  type ChatMessage,
  type PlaygroundConfig,
  type StreamEvent
} from '../lib/api/aiPlayground'
import { copyText } from '../lib/utils/clipboard'
import Chat from './ai-playground/Chat'
import DebugPanel from './ai-playground/DebugPanel'
import { SAMPLING_PARAMS_UI } from './ai-playground/sampling'
import Sidebar from './ai-playground/Sidebar'
import type { PlaygroundMessage, SamplingParam } from './ai-playground/types'
import '../styles/ai-playground.css'

const MAX_CHARS = 8000
const SAVE_DEBOUNCE_MS = 300
const URL_IMPORT_FIELDS: Array<keyof PlaygroundConfig> = [
  'name',
  'baseUrl',
  'apiKey',
  'model',
  'useCustom',
  'customTemplate'
]

function sanitizeConfigForStorage(config: PlaygroundConfig): PlaygroundConfig {
  const next = { ...config } as unknown as Record<string, unknown>
  SAMPLING_PARAMS_UI.forEach(param => {
    const raw = next[param.key]
    if (raw === '' || raw === null || raw === undefined) return
    const value = Number(raw)
    if (!Number.isFinite(value)) return
    let num = value
    if (param.integer) num = Math.round(num)
    if (num < param.min) num = param.min
    if (num > param.max) num = param.max
    next[param.key] = num
  })
  return next as unknown as PlaygroundConfig
}

function isStorageSaveError(message: string): boolean {
  return message === '配置保存失败，请检查浏览器存储设置' || message.startsWith('浏览器本地存储空间不足')
}

let messageSeq = 0
function createMessage(message: Omit<PlaygroundMessage, 'id' | 'ts'>): PlaygroundMessage {
  messageSeq += 1
  return { ...message, id: 'm' + messageSeq, ts: Date.now() }
}

function buildRequestMessages(source: ChatMessage[], config: PlaygroundConfig): ChatMessage[] {
  const list: ChatMessage[] = []
  const sys = String(config.systemPrompt || '').trim()
  if (sys) list.push({ role: 'system', content: sys })
  source.forEach(msg => {
    const content = String(msg.content || '').trim()
    if (!content) return
    list.push({ role: msg.role, content })
  })
  const limit = 60
  if (list.length <= limit) return list
  const system = list[0] && list[0].role === 'system' ? list[0] : null
  const rest = system ? list.slice(1) : list
  const kept = rest.slice(-limit)
  return system ? [system, ...kept] : kept
}

export default function AiPlayground() {
  const [config, setConfig] = useState<PlaygroundConfig>(() => defaultConfig())
  const [urlConfig, setUrlConfig] = useState<Partial<PlaygroundConfig> | null>(null)
  const [showConfig, setShowConfig] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [savingAt, setSavingAt] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelError, setModelError] = useState('')
  const [modelFilterActive, setModelFilterActive] = useState(false)
  const [messages, setMessages] = useState<PlaygroundMessage[]>([])
  const [input, setInput] = useState('')
  const [generating, setGenerating] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [streamReasoning, setStreamReasoning] = useState('')
  const [mediaWide, setMediaWide] = useState(false)
  const [showDebug, setShowDebug] = useState(false)
  const [debugMaximized, setDebugMaximized] = useState(false)
  const [showTips, setShowTips] = useState(true)
  const [configError, setConfigError] = useState('')
  const [sseEvents, setSseEvents] = useState<StreamEvent[]>([])
  const [lastRequestAt, setLastRequestAt] = useState('')
  const [streamEpoch, setStreamEpoch] = useState(0)

  const configRef = useRef(config)
  const generatingRef = useRef(false)
  const abortCtrlRef = useRef<AbortController | null>(null)
  const streamEpochRef = useRef(0)
  const initializedRef = useRef(false)
  const disposedRef = useRef(false)
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingConfigRef = useRef<PlaygroundConfig | null>(null)
  const modelRequestSeqRef = useRef(0)
  const exportUrlsRef = useRef<Set<string>>(new Set())
  const fileReadersRef = useRef<Set<FileReader>>(new Set())

  function flushConfigSave(updateState = true) {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const pending = pendingConfigRef.current
    if (!pending) return
    pendingConfigRef.current = null
    try {
      const saved = saveConfig(sanitizeConfigForStorage(pending))
      if (!saved) {
        pendingConfigRef.current = pending
        if (updateState && !disposedRef.current) setConfigError('配置保存失败，请检查浏览器存储设置')
        return
      }
      if (updateState && !disposedRef.current) {
        setSavingAt(new Date().toLocaleString())
        setConfigError(prev => (isStorageSaveError(prev) ? '' : prev))
      }
    } catch (e) {
      pendingConfigRef.current = pending
      if (updateState && !disposedRef.current) setConfigError((e as Error).message)
    }
  }

  function scheduleConfigSave() {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      flushConfigSave()
    }, SAVE_DEBOUNCE_MS)
  }

  useEffect(() => {
    disposedRef.current = false
    const fileReaders = fileReadersRef.current
    const exportUrls = exportUrlsRef.current
    const flushOnPageHide = () => flushConfigSave()
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') flushConfigSave()
    }
    const flushOnFocusOut = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.closest('.pg-side')) flushConfigSave()
    }
    window.addEventListener('pagehide', flushOnPageHide)
    document.addEventListener('visibilitychange', flushWhenHidden)
    document.addEventListener('focusout', flushOnFocusOut)
    if (!initializedRef.current) {
      initializedRef.current = true
      const loaded = loadConfig()
      configRef.current = loaded
      setConfig(loaded)
      const params = new URLSearchParams(window.location.search)
      const query: Record<string, string> = {}
      params.forEach((value, key) => {
        query[key] = value
      })
      const fromUrl = parseUrlConfig(query)
      if (fromUrl) setUrlConfig(fromUrl)
    }

    const mediaQuery = window.matchMedia('(min-width: 992px)')
    setMediaWide(mediaQuery.matches)
    const onMediaChange = (event: MediaQueryListEvent) => setMediaWide(event.matches)
    mediaQuery.addEventListener('change', onMediaChange)

    return () => {
      disposedRef.current = true
      window.removeEventListener('pagehide', flushOnPageHide)
      document.removeEventListener('visibilitychange', flushWhenHidden)
      document.removeEventListener('focusout', flushOnFocusOut)
      mediaQuery.removeEventListener('change', onMediaChange)
      streamEpochRef.current += 1
      abortCtrlRef.current?.abort()
      abortCtrlRef.current = null
      if (errorTimerRef.current) {
        clearTimeout(errorTimerRef.current)
        errorTimerRef.current = null
      }
      fileReaders.forEach(reader => {
        reader.onload = null
        reader.onerror = null
        reader.onloadend = null
        if (reader.readyState === 1) reader.abort()
      })
      fileReaders.clear()
      exportUrls.forEach(url => URL.revokeObjectURL(url))
      exportUrls.clear()
      flushConfigSave(false)
    }
  }, [])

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

  const previewPayload = useMemo(() => {
    if (!hasConfig) return null
    try {
      return buildPreviewRequest(config, buildRequestMessages(messages, config)).payload
    } catch {
      return null
    }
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

  function patchConfig(patch: Partial<PlaygroundConfig>) {
    if (Object.prototype.hasOwnProperty.call(patch, 'baseUrl') || Object.prototype.hasOwnProperty.call(patch, 'apiKey')) {
      modelRequestSeqRef.current += 1
      setModels([])
      setModelsLoading(false)
      setModelError('')
    }
    persistConfig({ ...configRef.current, ...patch })
  }

  function updateConfig(updater: (current: PlaygroundConfig) => PlaygroundConfig) {
    persistConfig(updater(configRef.current))
  }

  function persistConfig(next: PlaygroundConfig) {
    configRef.current = next
    setConfig(next)
    pendingConfigRef.current = next
    scheduleConfigSave()
  }

  function resetModelState() {
    modelRequestSeqRef.current += 1
    setModels([])
    setModelsLoading(false)
    setModelError('')
    setModelFilterActive(false)
  }

  function setTransientError(message: string, delay = 2500) {
    setConfigError(message)
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
    errorTimerRef.current = setTimeout(() => {
      errorTimerRef.current = null
      setConfigError(prev => (prev === message ? '' : prev))
    }, delay)
  }

  function createReader() {
    if (disposedRef.current) return null
    const reader = new FileReader()
    fileReadersRef.current.add(reader)
    reader.onloadend = () => {
      fileReadersRef.current.delete(reader)
      reader.onload = null
      reader.onerror = null
      reader.onloadend = null
    }
    return reader
  }

  function clearUrlParams() {
    setUrlConfig(null)
    const url = new URL(window.location.href)
    ;['api', 'endpoint', 'base', 'key', 'apikey', 'k', 'model', 'name', 'title'].forEach(key => url.searchParams.delete(key))
    window.history.replaceState({}, '', url)
  }

  function applyImport() {
    if (!urlConfig) return
    const source = urlConfig as unknown as Record<string, unknown>
    const next = { ...configRef.current } as unknown as Record<string, unknown>
    URL_IMPORT_FIELDS.forEach(key => {
      const value = source[key]
      if (value === undefined || value === null || value === '') return
      next[key] = value
    })
    persistConfig(next as unknown as PlaygroundConfig)
    resetModelState()
    setShowConfig(false)
    setConfigError('')
    clearUrlParams()
  }

  async function loadModels() {
    if (!configRef.current.baseUrl) {
      setModelError('请先填写 API Base URL')
      return
    }
    setModelError('')
    setModelsLoading(true)
    const requestSeq = modelRequestSeqRef.current + 1
    modelRequestSeqRef.current = requestSeq
    try {
      const list = await fetchModels(configRef.current)
      if (disposedRef.current || requestSeq !== modelRequestSeqRef.current) return
      setModels(list)
      if (!list.length) setModelError('模型列表为空，请手动填写模型名')
    } catch (e) {
      if (disposedRef.current || requestSeq !== modelRequestSeqRef.current) return
      setModels([])
      setModelError((e as Error).message || '模型列表加载失败')
    } finally {
      if (!disposedRef.current && requestSeq === modelRequestSeqRef.current) setModelsLoading(false)
    }
  }

  function resetConfig() {
    if (!window.confirm('确定恢复默认配置？当前配置将被清除。')) return
    persistConfig(defaultConfig())
    resetModelState()
    setConfigError('')
  }

  function toggleParam(key: string) {
    const enabled = Boolean((configRef.current as unknown as Record<string, unknown>)[key + 'Enabled'])
    patchConfig({ [key + 'Enabled']: !enabled } as unknown as Partial<PlaygroundConfig>)
  }

  function clampParam(param: SamplingParam, value: string) {
    const key = param.key as keyof PlaygroundConfig
    if (value === '') {
      patchConfig({ [key]: '' } as unknown as Partial<PlaygroundConfig>)
      return
    }
    let num = Number(value)
    if (!Number.isFinite(num)) {
      patchConfig({ [key]: '' } as unknown as Partial<PlaygroundConfig>)
      return
    }
    if (param.integer) num = Math.round(num)
    if (num < param.min) num = param.min
    if (num > param.max) num = param.max
    patchConfig({ [key]: num } as unknown as Partial<PlaygroundConfig>)
  }

  function inputParam(param: SamplingParam, value: string) {
    const key = param.key as keyof PlaygroundConfig
    if (value.trim() === '') {
      patchConfig({ [key]: '' } as unknown as Partial<PlaygroundConfig>)
      return
    }
    const num = Number(value)
    if (Number.isFinite(num)) patchConfig({ [key]: num } as unknown as Partial<PlaygroundConfig>)
  }

  function removeImage(index: number) {
    if (generatingRef.current) return
    const current = configRef.current
    if (!(index >= 0 && index < current.images.length)) return
    const next = current.images.slice()
    next.splice(index, 1)
    patchConfig({ images: next })
  }

  function importImageFile(file: File) {
    if (!/^image\//.test(file.type)) {
      setConfigError('仅支持粘贴图片文件')
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      setConfigError('粘贴的图片过大（超过 4MB），请压缩后再试或改用图片 URL')
      return
    }
    setConfigError('')
    const reader = createReader()
    if (!reader) return
    reader.onload = () => {
      if (disposedRef.current) return
      const dataUrl = String(reader.result || '')
      if (configRef.current.images.indexOf(dataUrl) !== -1) {
        setTransientError('该图片已在图片列表中')
        return
      }
      updateConfig(current => (
        current.images.indexOf(dataUrl) === -1 ? { ...current, images: [...current.images, dataUrl] } : current
      ))
    }
    reader.onerror = () => {
      if (!disposedRef.current) setConfigError('读取图片失败，请重试')
    }
    reader.readAsDataURL(file)
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (generatingRef.current) return
    const clipboard = event.clipboardData
    if (!clipboard) return
    const files: File[] = []
    if (clipboard.items) {
      for (let i = 0; i < clipboard.items.length; i++) {
        const item = clipboard.items[i]
        if (item.type && item.type.indexOf('image/') === 0) {
          const file = item.getAsFile()
          if (file) files.push(file)
        }
      }
    }
    if (!files.length && clipboard.files) {
      for (let i = 0; i < clipboard.files.length; i++) {
        const file = clipboard.files[i]
        if (file.type && file.type.indexOf('image/') === 0) files.push(file)
      }
    }
    if (!files.length) return
    const text = String(clipboard.getData('text/plain') || '').trim()
    if (!text) event.preventDefault()
    if (!configRef.current.imagesEnabled) patchConfig({ imagesEnabled: true })
    files.forEach(importImageFile)
  }

  async function generate(nextMessages: ChatMessage[] = messages) {
    if (disposedRef.current || generatingRef.current) return
    generatingRef.current = true
    setGenerating(true)
    setStreamText('')
    setStreamReasoning('')
    setSseEvents([])
    setLastRequestAt(new Date().toLocaleString())
    streamEpochRef.current += 1
    const generation = streamEpochRef.current
    setStreamEpoch(generation)

    const controller = new AbortController()
    abortCtrlRef.current = controller
    let content = ''
    let reasoning = ''
    const isCurrent = () => !disposedRef.current && generation === streamEpochRef.current

    try {
      const result = await sendMessage(configRef.current, buildRequestMessages(nextMessages, configRef.current), {
        onDelta: delta => {
          content += delta
          if (isCurrent()) setStreamText(content)
        },
        onReasoning: delta => {
          reasoning += delta
          if (isCurrent()) setStreamReasoning(reasoning)
        },
        onEvent: event => {
          if (isCurrent()) setSseEvents(prev => [...prev, event])
        },
        signal: controller.signal
      })
      if (!isCurrent()) return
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
      if (!isCurrent()) return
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
      if (isCurrent() && abortCtrlRef.current === controller) {
        generatingRef.current = false
        setGenerating(false)
        setStreamText('')
        setStreamReasoning('')
        abortCtrlRef.current = null
      }
    }
  }

  function send() {
    const text = input.trim()
    if (generatingRef.current) return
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
    const images = configRef.current.imagesEnabled ? sanitizeImages(configRef.current.images) : []
    const nextMessages = [...messages, createMessage({ role: 'user', content: text, images })]
    setMessages(nextMessages)
    setInput('')
    void generate(nextMessages)
  }

  function stop() {
    abortCtrlRef.current?.abort()
  }

  function cancelGeneration() {
    if (!generatingRef.current) return
    streamEpochRef.current += 1
    const controller = abortCtrlRef.current
    abortCtrlRef.current = null
    generatingRef.current = false
    setGenerating(false)
    setStreamText('')
    setStreamReasoning('')
    controller?.abort()
  }

  function clearChat() {
    if (!messages.length && !generatingRef.current) return
    cancelGeneration()
    setMessages([])
    setConfigError('')
  }

  function applyPreset(text: string) {
    setInput(text)
    requestAnimationFrame(() => {
      const inputEl = document.getElementById('pg-chat-input') as HTMLTextAreaElement | null
      if (!inputEl) return
      inputEl.focus()
      inputEl.setSelectionRange(text.length, text.length)
    })
  }

  function retryFrom(id: string) {
    if (generatingRef.current) return
    const index = messages.findIndex(m => m.id === id)
    if (index === -1) return
    const msg = messages[index]
    const isUser = msg.role === 'user'
    const next = messages.slice(0, index + (isUser ? 1 : 0))
    if (!isUser) next.push(createMessage({ role: 'user', content: msg.content, images: msg.images || [] }))
    setMessages(next)
    void generate(next)
  }

  function editMessage(id: string) {
    if (generatingRef.current) return
    const index = messages.findIndex(m => m.id === id)
    if (index === -1) return
    setMessages(messages.slice(0, index))
    setInput(messages[index].content)
    requestAnimationFrame(() => {
      const inputEl = document.getElementById('pg-chat-input') as HTMLTextAreaElement | null
      inputEl?.focus()
    })
  }

  function deleteMessage(id: string) {
    if (generatingRef.current) return
    setMessages(prev => prev.filter(m => m.id !== id))
  }

  function switchRole(id: string) {
    if (generatingRef.current) return
    setMessages(prev => prev.map(m => (
      m.id === id ? { ...m, role: 'user', reasoning: undefined, usage: null } : m
    )))
  }

  function copyMessage(content: string) {
    void copyText(content).then(ok => {
      if (!ok) setConfigError('复制失败，请手动选择文本复制')
    })
  }

  function exportChat() {
    const exportableConfig = { ...configRef.current } as Record<string, unknown>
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
    exportUrlsRef.current.add(url)
    const link = document.createElement('a')
    link.href = url
    link.download = 'ai-playground-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => {
      URL.revokeObjectURL(url)
      exportUrlsRef.current.delete(url)
    }, 1500)
  }

  function importChatFile(file: File) {
    cancelGeneration()
    const reader = createReader()
    if (!reader) return
    reader.onload = () => {
      if (disposedRef.current) return
      cancelGeneration()
      try {
        const data = JSON.parse(String(reader.result || '{}'))
        if (Array.isArray(data.messages)) {
          setMessages(
            data.messages
              .filter((m: PlaygroundMessage) => m && (m.role === 'user' || m.role === 'assistant' || m.role === 'system'))
              .map((m: PlaygroundMessage) => createMessage({
                role: m.role === 'system' ? 'assistant' : m.role,
                content: String(m.content || '')
              }))
          )
        }
        if (data.config && typeof data.config === 'object') {
          const summary = [data.config.baseUrl, data.config.model].filter(Boolean).join(' · ')
          const merge = !summary || window.confirm('导入文件包含接入配置：' + summary + '\n是否同时应用该配置（将覆盖当前配置）？')
          if (!merge) {
            setTransientError('已导入对话，配置保持不变')
            return
          }
          const defaults = defaultConfig() as unknown as Record<string, unknown>
          const next = { ...defaults, ...(configRef.current as unknown as Record<string, unknown>) }
          Object.keys(defaults).forEach(key => {
            const incoming = data.config[key]
            if (isCompatibleValue(incoming, defaults[key], key) && incoming !== '') next[key] = incoming
          })
          persistConfig(next as unknown as PlaygroundConfig)
          resetModelState()
        }
        setTransientError('导入完成')
      } catch {
        setConfigError('导入失败：文件不是合法 JSON')
      }
    }
    reader.onerror = () => {
      if (!disposedRef.current) setConfigError('导入失败：文件读取错误')
    }
    reader.readAsText(file)
  }

  function toggleDebug() {
    if (showDebug) {
      setShowDebug(false)
      setDebugMaximized(false)
    } else {
      setShowDebug(true)
    }
  }

  return (
    <div className="pg-body">
      <div className={`pg-shell ${showDebug ? 'with-debug' : ''}`}>
        <aside className="pg-side">
          <Sidebar
            config={config}
            hasConfig={hasConfig}
            configVisible={configVisible}
            mediaWide={mediaWide}
            showKey={showKey}
            models={models}
            modelsLoading={modelsLoading}
            modelError={modelError}
            modelFilterActive={modelFilterActive}
            filteredModels={filteredModels}
            savingAt={savingAt}
            generating={generating}
            onShowConfig={() => setShowConfig(true)}
            onHideConfig={() => setShowConfig(false)}
            onToggleShowKey={() => setShowKey(v => !v)}
            onPatchConfig={patchConfig}
            onToggleParam={toggleParam}
            onParamInput={inputParam}
            onClampParam={clampParam}
            onLoadModels={loadModels}
            onModelInputChange={value => {
              setModelFilterActive(true)
              patchConfig({ model: value })
            }}
            onSelectModel={name => {
              setModelFilterActive(false)
              patchConfig({ model: name })
            }}
            onResetModel={() => {
              setModelFilterActive(false)
              patchConfig({ model: '' })
            }}
            onToggleImages={() => {
              if (!generatingRef.current) patchConfig({ imagesEnabled: !configRef.current.imagesEnabled })
            }}
            onImagesChange={images => patchConfig({ images })}
            onResetConfig={resetConfig}
          />
        </aside>

        <main className="pg-chat">
          <Chat
            config={config}
            hasConfig={hasConfig}
            messages={messages}
            input={input}
            generating={generating}
            streamText={streamText}
            streamReasoning={streamReasoning}
            configError={configError}
            showDebug={showDebug}
            composerImages={composerImages}
            overLimit={overLimit}
            urlConfig={urlConfig}
            onInputChange={setInput}
            onSend={send}
            onStop={stop}
            onPaste={onPaste}
            onApplyPreset={applyPreset}
            onToggleDebug={toggleDebug}
            onExport={exportChat}
            onImportFile={importChatFile}
            onClear={clearChat}
            onRetry={retryFrom}
            onCopy={copyMessage}
            onEdit={editMessage}
            onDelete={deleteMessage}
            onSwitchRole={switchRole}
            onRemoveImage={removeImage}
            onApplyImport={applyImport}
          />
        </main>

        {showDebug && (
          <aside className="pg-debug">
            <section className="pg-debug-card card flex min-h-0 flex-col overflow-hidden">
              <div className="flex shrink-0 items-center gap-2 border-b border-[var(--color-line)] px-3.5 py-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">
                  <span className="text-xs font-bold" aria-hidden="true">{'</>'}</span>
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold leading-tight text-[var(--color-ink)]">调试信息</h2>
                  <p className="text-[11px] text-[var(--color-ink-muted)]">请求与响应原始数据</p>
                </div>
              </div>
              <DebugPanel
                previewPayload={previewPayload}
                actualPayload={actualPayload}
                events={sseEvents}
                lastRequestAt={lastRequestAt}
                streamEpoch={streamEpoch}
                maximized={debugMaximized}
                onMaximizeChange={setDebugMaximized}
              />
            </section>
          </aside>
        )}
      </div>

      <section className="card mt-4">
        <button
          type="button"
          className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-alt)]"
          aria-expanded={showTips}
          aria-controls="pg-tips"
          onClick={() => setShowTips(v => !v)}
        >
          <Lightbulb size={14} className="text-[var(--color-warn)]" aria-hidden="true" />
          使用提示
          {showTips ? <ChevronUp size={13} className="ml-auto text-[var(--color-ink-muted)]" aria-hidden="true" /> : <ChevronDown size={13} className="ml-auto text-[var(--color-ink-muted)]" aria-hidden="true" />}
        </button>
        <div id="pg-tips" className="px-4 pb-3" hidden={!showTips}>
            <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--color-ink-soft)]">
              <li>本页面不登录即可使用，配置只写入你自己浏览器的 localStorage，不会上传服务器。</li>
              <li>支持 URL 直接带入：<code className="rounded bg-[var(--color-surface-alt)] px-1">{'/service/ai-playground?api=BASE_URL&key=YOUR_KEY'}</code>（api/endpoint/base 皆可，另可选 model）。</li>
              <li>自定义请求体模式可接入任意 HTTP 后端，配合 <code className="rounded bg-[var(--color-surface-alt)] px-1">outputPath</code> 提取响应字段。</li>
              <li>开启调试可查看预览请求体（含上下文，即下一轮真实发送内容）、仅当前消息的请求体与 SSE 响应事件流。</li>
              <li>请求由浏览器直连目标 API，跨域（CORS）与密钥安全请自行评估；仅用于调试、操练。</li>
            </ul>
            {presetUrl && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--color-line)] pt-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-[var(--color-ink-muted)] hover:border-[var(--color-line)] hover:bg-[var(--color-surface-alt)] hover:text-[var(--color-brand-dark)]"
                  onClick={() => {
                    void copyText(presetUrl).then(ok => {
                      if (!ok) setConfigError('复制失败，请手动选择文本复制')
                    })
                  }}
                >
                  <Share2 size={12} aria-hidden="true" /> 复制本配置链接
                </button>
              </div>
            )}
        </div>
      </section>
    </div>
  )
}
