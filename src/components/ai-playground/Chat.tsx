import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Bot,
  Brain,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  MessageSquare,
  Pencil,
  RotateCw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  User,
  UserRound,
  X
} from 'lucide-react'
import type { PlaygroundConfig } from '../../lib/api/aiPlayground'
import { renderMarkdown } from '../../lib/utils/markdown'
import type { PlaygroundMessage } from './types'

interface ComposerImage {
  url: string
  index: number
}

interface Props {
  config: PlaygroundConfig
  hasConfig: boolean
  messages: PlaygroundMessage[]
  input: string
  generating: boolean
  streamText: string
  streamReasoning: string
  configError: string
  showDebug: boolean
  composerImages: ComposerImage[]
  overLimit: boolean
  urlConfig: Partial<PlaygroundConfig> | null
  onInputChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void
  onApplyPreset: (text: string) => void
  onToggleDebug: () => void
  onExport: () => void
  onImportFile: (file: File) => void
  onClear: () => void
  onRetry: (id: string) => void
  onCopy: (content: string) => void
  onEdit: (id: string) => void
  onDelete: (id: string) => void
  onSwitchRole: (id: string) => void
  onRemoveImage: (index: number) => void
  onApplyImport: () => void
}

const PRESETS = [
  '用一句话介绍一下你自己。',
  '帮我把这段话润色成更专业的表达：xxx',
  '写一个 Python 函数，判断字符串是否为回文。'
]

function isHttpUrl(url: string) {
  return /^https?:\/\//i.test(String(url || '').trim())
}

function ToolButton({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      className="pg-tool-btn"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function MessageItem({
  msg,
  showDebug,
  generating,
  onRetry,
  onCopy,
  onEdit,
  onDelete,
  onSwitchRole
}: {
  msg: PlaygroundMessage
  showDebug: boolean
  generating: boolean
  onRetry: (id: string) => void
  onCopy: (content: string) => void
  onEdit: (id: string) => void
  onDelete: (id: string) => void
  onSwitchRole: (id: string) => void
}) {
  const [thinkOpen, setThinkOpen] = useState(false)
  const isUser = msg.role === 'user'
  const usage = msg.usage as Record<string, unknown> | null

  if (isUser) {
    return (
      <div className="pg-msg-row pg-msg-user group">
        <div className="pg-msg-main items-end">
          <div className="pg-user-bubble">
            {msg.images && msg.images.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {msg.images.map((url, index) =>
                  isHttpUrl(url) ? (
                    <a
                      key={`${url.slice(0, 32)}-${index}`}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="pg-bubble-image"
                      title={`查看原图 ${index + 1}`}
                    >
                      <img src={url} alt={`图片附件 ${index + 1}`} loading="lazy" referrerPolicy="no-referrer" />
                    </a>
                  ) : (
                    <img
                      key={`${url.slice(0, 32)}-${index}`}
                      src={url}
                      className="pg-bubble-image"
                      alt={`图片附件 ${index + 1}`}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  )
                )}
              </div>
            )}
            <div className="prose-cic pg-prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content, { allowImages: false }) }} />
          </div>
          <div className="pg-msg-tools">
            <ToolButton label="重试" disabled={generating} onClick={() => onRetry(msg.id)}>
              <RotateCw size={12} aria-hidden="true" />
            </ToolButton>
            <ToolButton label="复制" disabled={generating} onClick={() => onCopy(msg.content)}>
              <Copy size={12} aria-hidden="true" />
            </ToolButton>
            <ToolButton label="编辑" disabled={generating} onClick={() => onEdit(msg.id)}>
              <Pencil size={12} aria-hidden="true" />
            </ToolButton>
            <ToolButton label="删除" disabled={generating} onClick={() => onDelete(msg.id)}>
              <Trash2 size={12} aria-hidden="true" />
            </ToolButton>
          </div>
        </div>
        <div className="pg-avatar bg-[var(--color-brand)] text-white">
          <User size={13} aria-hidden="true" />
        </div>
      </div>
    )
  }

  return (
    <div className="pg-msg-row pg-msg-assistant group">
      <div className="pg-avatar bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">
        <Bot size={14} aria-hidden="true" />
      </div>
      <div className="pg-msg-main">
        {showDebug && msg.reasoning && msg.reasoning.trim() && (
          <div className="pg-think-block">
            <button
              type="button"
              className="pg-think-head"
              aria-expanded={thinkOpen}
              onClick={() => setThinkOpen(open => !open)}
            >
              <Brain size={12} aria-hidden="true" />
              <span>思考过程</span>
              {thinkOpen ? (
                <ChevronDown size={11} className="ml-auto text-[var(--color-ink-muted)]" aria-hidden="true" />
              ) : (
                <ChevronRight size={11} className="ml-auto text-[var(--color-ink-muted)]" aria-hidden="true" />
              )}
            </button>
            {thinkOpen && <pre className="pg-think-body">{msg.reasoning}</pre>}
          </div>
        )}
        <div className="prose-cic pg-prose pg-assistant-text" dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content, { allowImages: false }) }} />
        {msg.usage && (
          <p className="mt-1 text-[11px] tabular-nums text-[var(--color-ink-muted)]">
            tokens：{String(usage?.prompt_tokens ?? 0)} + {String(usage?.completion_tokens ?? 0)}
          </p>
        )}
        <div className="pg-msg-tools">
          <ToolButton label="重试" disabled={generating} onClick={() => onRetry(msg.id)}>
            <RotateCw size={12} aria-hidden="true" />
          </ToolButton>
          <ToolButton label="复制" disabled={generating} onClick={() => onCopy(msg.content)}>
            <Copy size={12} aria-hidden="true" />
          </ToolButton>
          <ToolButton label="转为 User" disabled={generating} onClick={() => onSwitchRole(msg.id)}>
            <UserRound size={12} aria-hidden="true" />
          </ToolButton>
          <ToolButton label="删除" disabled={generating} onClick={() => onDelete(msg.id)}>
            <Trash2 size={12} aria-hidden="true" />
          </ToolButton>
        </div>
      </div>
    </div>
  )
}

export default function Chat({
  config,
  hasConfig,
  messages,
  input,
  generating,
  streamText,
  streamReasoning,
  configError,
  showDebug,
  composerImages,
  overLimit,
  urlConfig,
  onInputChange,
  onSend,
  onStop,
  onPaste,
  onApplyPreset,
  onToggleDebug,
  onExport,
  onImportFile,
  onClear,
  onRetry,
  onCopy,
  onEdit,
  onDelete,
  onSwitchRole,
  onRemoveImage,
  onApplyImport
}: Props) {
  const messagesRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const box = messagesRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [messages, streamText, streamReasoning])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 180) + 'px'
  }, [input, generating])

  return (
    <section className="pg-chat-card card flex min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-line)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">
            <MessageSquare size={15} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold leading-tight text-[var(--color-ink)]">AI 对话</h2>
            <p className="max-w-[320px] truncate text-[11px] text-[var(--color-ink-muted)]">
              {hasConfig ? config.model : '尚未配置模型'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
              showDebug
                ? 'border-transparent bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]'
                : 'border-transparent text-[var(--color-ink-muted)] hover:border-[var(--color-line)] hover:bg-[var(--color-surface-alt)] hover:text-[var(--color-brand-dark)]'
            }`}
            title="显示或隐藏调试信息"
            aria-label={showDebug ? '隐藏调试' : '调试'}
            aria-pressed={showDebug}
            onClick={onToggleDebug}
          >
            <Bug size={13} aria-hidden="true" />
            <span>{showDebug ? '隐藏调试' : '调试'}</span>
          </button>
          {hasConfig && (
            <button
              type="button"
              className="pg-ghost-icon"
              title="导出对话与配置"
              aria-label="导出对话与配置"
              onClick={onExport}
            >
              <Download size={14} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="pg-ghost-icon"
            title="导入对话文件"
            aria-label="导入对话文件"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pg-ghost-icon"
            title="清空对话"
            aria-label="清空对话"
            onClick={onClear}
          >
            <Eraser size={14} aria-hidden="true" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0]
              if (file) onImportFile(file)
              e.target.value = ''
            }}
          />
        </div>
      </div>

      {urlConfig && (
        <div className="mx-4 mt-2.5 flex shrink-0 items-center gap-2 rounded-lg border border-[var(--color-brand-tint)] bg-[var(--color-brand-soft)] px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-xs font-bold text-[var(--color-brand-dark)]">
              <Download size={12} aria-hidden="true" /> 检测到 URL 携带的接入配置
            </p>
            {urlConfig.baseUrl && (
              <code className="block truncate bg-transparent p-0 text-[11px] text-[var(--color-ink-muted)]">API：{urlConfig.baseUrl}</code>
            )}
            {urlConfig.model && (
              <code className="block truncate bg-transparent p-0 text-[11px] text-[var(--color-ink-muted)]">模型：{urlConfig.model}</code>
            )}
          </div>
          <button type="button" className="btn btn-primary shrink-0 px-3 py-1.5 text-xs" onClick={onApplyImport}>
            <Check size={12} aria-hidden="true" /> 一键导入
          </button>
        </div>
      )}

      <div ref={messagesRef} className="min-h-0 flex-1 overflow-y-auto bg-[var(--color-surface)] px-4 py-4" aria-live="polite">
        {messages.length === 0 && !generating && (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center text-[var(--color-ink-muted)]">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">
              <MessageSquare size={20} aria-hidden="true" />
            </span>
            <h3 className="text-sm font-bold text-[var(--color-ink)]">开始你的第一次操练</h3>
            <p className="mb-3 mt-1 text-xs leading-relaxed">输入消息即可与配置好的模型对话。试试下面的示例：</p>
            <div className="flex w-full max-w-[420px] flex-col gap-1.5">
              {PRESETS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-1.5 text-left text-xs text-[var(--color-ink-soft)] transition-colors hover:border-[var(--color-brand)] hover:bg-[var(--color-brand-soft)] hover:text-[var(--color-brand-dark)]"
                  onClick={() => onApplyPreset(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map(msg => (
          <MessageItem
            key={msg.id}
            msg={msg}
            showDebug={showDebug}
            generating={generating}
            onRetry={onRetry}
            onCopy={onCopy}
            onEdit={onEdit}
            onDelete={onDelete}
            onSwitchRole={onSwitchRole}
          />
        ))}

        {generating && (
          <div className="pg-msg-row pg-msg-assistant">
            <div className="pg-avatar bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">
              <Bot size={14} aria-hidden="true" />
            </div>
            <div className="pg-msg-main">
              {streamReasoning && showDebug && (
                <div className="pg-think-block">
                  <div className="pg-think-head cursor-default">
                    <Brain size={12} aria-hidden="true" />
                    <span>思考中…</span>
                  </div>
                  <pre className="pg-think-body">{streamReasoning}</pre>
                </div>
              )}
              {streamText ? (
                <div className="prose-cic pg-prose pg-assistant-text" dangerouslySetInnerHTML={{ __html: renderMarkdown(streamText, { allowImages: false }) }} />
              ) : (
                <div className="prose-cic pg-prose pg-assistant-text">
                  <span className="pg-stream-caret">▍</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--color-line)] px-4 pb-2 pt-2.5">
        {configError && (
          <p role="alert" className="mb-2 rounded-md border border-[#fecaca] bg-[#fef2f2] px-2.5 py-1.5 text-xs text-[#b91c1c]">
            {configError}
          </p>
        )}

        {composerImages.length > 0 && (
          <div className="mb-2 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
            {composerImages.map((item, index) => (
              <div key={`att-${item.index}`} className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-alt)]">
                <img
                  src={item.url}
                  alt={`待发送图片 ${index + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#0f172a]/60 text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-45"
                  disabled={generating}
                  title={`移除第${index + 1}张图片`}
                  aria-label={`移除第${index + 1}张图片`}
                  onClick={() => onRemoveImage(item.index)}
                >
                  <X size={10} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="pg-input-box rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-alt)] px-2.5 pb-1.5 pt-2 transition-colors focus-within:border-[var(--color-brand)] focus-within:bg-[var(--color-surface)] focus-within:shadow-[0_0_0_3px_var(--color-brand-soft)]">
          <textarea
            ref={textareaRef}
            id="pg-chat-input"
            rows={1}
            className="max-h-44 w-full resize-none border-0 bg-transparent p-0 text-[13px] leading-relaxed text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)] disabled:opacity-60"
            placeholder={generating ? '模型生成中…' : '请输入你的问题…'}
            aria-label="输入消息"
            value={input}
            disabled={generating}
            onChange={e => onInputChange(e.target.value)}
            onPaste={onPaste}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                onSend()
              }
            }}
          />
          <div className="mt-1 flex items-center gap-2">
            <span className="inline-flex flex-1 items-center gap-1 text-[11px] text-[var(--color-ink-muted)]">
              <span className={`h-1.5 w-1.5 rounded-full ${composerImages.length ? 'bg-[var(--color-brand)]' : 'bg-[var(--color-line)]'}`} aria-hidden="true" />
              Enter 发送 / Shift+Enter 换行 · 可直接粘贴图片
            </span>
            <span className={`text-[11px] tabular-nums ${overLimit ? 'font-semibold text-[var(--color-danger)]' : 'text-[var(--color-ink-muted)]'}`}>
              {input.trim().length}
            </span>
            {generating ? (
              <button
                type="button"
                className="pg-send-btn stop"
                title="停止生成"
                aria-label="停止生成"
                onClick={onStop}
              >
                <Square size={12} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="pg-send-btn"
                title="发送"
                aria-label="发送"
                disabled={!input.trim() || !hasConfig || overLimit}
                onClick={onSend}
              >
                <ArrowUp size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-[var(--color-ink-muted)]">
          <ShieldCheck size={11} aria-hidden="true" />
          配置与 Key 保存在浏览器 localStorage，不经过本站服务器
        </p>
      </div>
    </section>
  )
}
