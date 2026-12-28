import { useState } from 'react'
import { Bot, ChevronDown, ChevronUp, CircleCheck, Code2, Eye, EyeOff, KeyRound, Link2, RefreshCw, RotateCcw, Search, SlidersHorizontal, TriangleAlert, X } from 'lucide-react'
import type { PlaygroundConfig } from '../../lib/api/aiPlayground'
import ImageUrlsPanel from './ImageUrlsPanel'
import { SAMPLING_PARAMS_UI } from './sampling'
import type { SamplingParam } from './types'

interface Props {
  config: PlaygroundConfig
  hasConfig: boolean
  configVisible: boolean
  mediaWide: boolean
  showKey: boolean
  models: string[]
  modelsLoading: boolean
  modelError: string
  modelFilterActive: boolean
  filteredModels: string[]
  savingAt: string
  generating: boolean
  onShowConfig: () => void
  onHideConfig: () => void
  onToggleShowKey: () => void
  onPatchConfig: (patch: Partial<PlaygroundConfig>) => void
  onToggleParam: (key: string) => void
  onParamInput: (param: SamplingParam, value: string) => void
  onClampParam: (param: SamplingParam, value: string) => void
  onLoadModels: () => void
  onModelInputChange: (value: string) => void
  onSelectModel: (name: string) => void
  onResetModel: () => void
  onToggleImages: () => void
  onImagesChange: (images: string[]) => void
  onResetConfig: () => void
}

function Switch({
  checked,
  label,
  onToggle,
  disabled
}: {
  checked: boolean
  label: string
  onToggle: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      className={`pg-switch ${checked ? 'on' : ''}`}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="pg-switch-dot" />
    </button>
  )
}

function paramDisplay(param: SamplingParam, raw: unknown) {
  if (raw === '' || raw === null || raw === undefined) return '—'
  const num = Number(raw)
  if (!Number.isFinite(num)) return '—'
  return num.toFixed(param.decimals ?? 0)
}

export default function Sidebar({
  config,
  hasConfig,
  configVisible,
  mediaWide,
  showKey,
  models,
  modelsLoading,
  modelError,
  modelFilterActive,
  filteredModels,
  savingAt,
  generating,
  onShowConfig,
  onHideConfig,
  onToggleShowKey,
  onPatchConfig,
  onToggleParam,
  onParamInput,
  onClampParam,
  onLoadModels,
  onModelInputChange,
  onSelectModel,
  onResetModel,
  onToggleImages,
  onImagesChange,
  onResetConfig
}: Props) {
  const [paramDrafts, setParamDrafts] = useState<Record<string, string>>({})

  if (!configVisible) {
    return (
      <div className="card overflow-hidden">
        <button type="button" className="flex w-full items-center gap-2.5 p-3 text-left" onClick={onShowConfig}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">
            <Bot size={16} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-[var(--color-ink)]">
              {hasConfig ? config.model || '模型已就绪' : '尚未配置'}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--color-ink-muted)]">
              {hasConfig ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[var(--color-ok)]">
                  <CircleCheck size={11} aria-hidden="true" /> 已配置
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 text-[var(--color-warn)]">
                  <TriangleAlert size={11} aria-hidden="true" /> 未配置
                </span>
              )}
              <span className="truncate">{config.baseUrl || '未填写接入地址'}</span>
            </span>
          </span>
          <ChevronDown size={14} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <div className="pg-side-card card flex min-h-0 flex-col overflow-hidden px-4 pt-4">
      <div className="flex shrink-0 items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--color-ink)]">
          <SlidersHorizontal size={14} className="text-[var(--color-brand-dark)]" aria-hidden="true" />
          模型配置
        </span>
        {!mediaWide && (
          <button type="button" className="inline-flex items-center gap-0.5 text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-brand-dark)]" onClick={onHideConfig}>
            收起 <ChevronUp size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="pg-side-scroll mt-3 min-h-0 flex-1 overflow-y-auto pb-3 pl-1 pr-1.5">
        <div className="pg-switch-row flex items-center justify-between border-b border-[var(--color-line)] pb-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink)]">
            <Code2 size={12} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
            自定义请求体模式
          </span>
          <Switch
            checked={config.useCustom}
            label="自定义请求体模式"
            onToggle={() => onPatchConfig({ useCustom: !config.useCustom })}
          />
        </div>

        {config.useCustom && (
          <div className="border-b border-[var(--color-line)] py-3">
            <label htmlFor="pg-custom-template" className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
              <Code2 size={12} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
              请求体 / Prompt 模板
            </label>
            <textarea
              id="pg-custom-template"
              rows={6}
              className="pg-field pg-mono mt-1.5 w-full p-2 text-xs"
              placeholder="{}"
              value={config.customTemplate}
              onChange={e => onPatchConfig({ customTemplate: e.target.value })}
            />
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
              以 <code className="rounded bg-[var(--color-surface-alt)] px-1">{'{'}</code> 开头视为 JSON 请求体模板，引号内的{' '}
              <code className="rounded bg-[var(--color-surface-alt)] px-1">{'{{question}}'}</code> 自动 JSON 转义；否则视为纯文本 Prompt。可用{' '}
              <code className="rounded bg-[var(--color-surface-alt)] px-1">outputPath</code> 声明响应提取路径。
            </p>
          </div>
        )}

        <div className="border-b border-[var(--color-line)] py-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--color-ink-muted)]">接入设置</div>
          <div>
            <label htmlFor="pg-base-url" className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
              <Link2 size={12} className="text-[var(--color-ink-muted)]" aria-hidden="true" /> Base URL
            </label>
            <input
              id="pg-base-url"
              type="text"
              className="pg-field pg-mono w-full px-2 py-1.5 text-xs"
              placeholder="https://ai.ecustcic.com/api/v1"
              value={config.baseUrl}
              onChange={e => onPatchConfig({ baseUrl: e.target.value })}
            />
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">填到版本根即可，自动拼接 /chat/completions 与 /models。</p>
          </div>
          <div className="mt-2.5">
            <label htmlFor="pg-api-key" className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
              <KeyRound size={12} className="text-[var(--color-ink-muted)]" aria-hidden="true" /> API Key
            </label>
            <div className="relative">
              <input
                id="pg-api-key"
                type={showKey ? 'text' : 'password'}
                className="pg-field pg-mono w-full py-1.5 pl-2 pr-8 text-xs"
                placeholder="sk-…"
                autoComplete="new-password"
                value={config.apiKey}
                onChange={e => onPatchConfig({ apiKey: e.target.value })}
              />
              <button
                type="button"
                className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-alt)] hover:text-[var(--color-brand-dark)]"
                title={showKey ? '隐藏密钥' : '显示密钥'}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                onClick={onToggleShowKey}
              >
                {showKey ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>

        <div className="border-b border-[var(--color-line)] py-3">
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--color-ink-muted)]">模型</div>
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Search size={12} aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" />
              <input
                id="pg-model"
                type="text"
                className="pg-field pg-mono w-full py-1.5 pl-7 pr-6 text-xs"
                placeholder="填写模型名，或输入关键字筛选"
                aria-label="模型名称"
                value={config.model}
                onChange={e => onModelInputChange(e.target.value)}
              />
              {config.model && (
                <button
                  type="button"
                  className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--color-ink-muted)] hover:text-[var(--color-danger)]"
                  title="清空模型名"
                  aria-label="清空模型名"
                  onClick={onResetModel}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              className="pg-icon-btn flex h-8 w-8 shrink-0 items-center justify-center"
              disabled={modelsLoading}
              title="拉取模型列表"
              aria-label="拉取模型列表"
              onClick={onLoadModels}
            >
              <RefreshCw size={13} className={modelsLoading ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>
          {modelsLoading ? (
            <p role="status" className="mt-1.5 text-[11px] text-[var(--color-ink-muted)]">正在拉取模型…</p>
          ) : modelError ? (
            <p role="alert" className="mt-1.5 rounded-md border border-[#fecaca] bg-[#fef2f2] px-2 py-1.5 text-[11px] leading-relaxed text-[#b91c1c]">
              {modelError}
            </p>
          ) : null}
          {modelFilterActive && config.model.trim() && filteredModels.length > 0 && (
            <p className="mt-1 text-[11px] text-[var(--color-ink-muted)]">
              匹配 {filteredModels.length} / {models.length} 个模型
            </p>
          )}
          {filteredModels.length > 0 ? (
            <div role="group" aria-label="模型列表" className="mt-1.5 flex max-h-44 flex-col gap-1 overflow-y-auto rounded-lg bg-[var(--color-surface-alt)] p-1">
              {filteredModels.map(name => (
                <button
                  key={name}
                  type="button"
                  className={`shrink-0 truncate rounded-md border px-2 py-1 text-left font-mono text-[11px] transition-colors ${
                    name === config.model
                      ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]'
                      : 'border-transparent text-[var(--color-ink-soft)] hover:border-[var(--color-line)] hover:bg-[var(--color-surface)]'
                  }`}
                  title={name}
                  onClick={() => onSelectModel(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          ) : models.length > 0 ? (
            <p className="mt-1.5 text-[11px] text-[var(--color-ink-muted)]">没有匹配的模型，可直接使用输入的名称</p>
          ) : null}
        </div>

        <div className="border-b border-[var(--color-line)] py-3">
          <ImageUrlsPanel
            enabled={config.imagesEnabled && !generating}
            images={config.images}
            onToggle={onToggleImages}
            onChange={onImagesChange}
          />
        </div>

        <div className="border-b border-[var(--color-line)] py-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--color-ink-muted)]">采样参数</div>
          {SAMPLING_PARAMS_UI.map(param => {
            const enabled = Boolean((config as unknown as Record<string, unknown>)[param.key + 'Enabled'])
            const raw = (config as unknown as Record<string, unknown>)[param.key]
            return (
              <div key={param.key} className={`${enabled ? '' : 'pg-param-off'} py-1.5`}>
                <div className="flex items-center gap-2">
                  <label htmlFor={'pg-' + param.key} className="text-xs font-medium text-[var(--color-ink)]" title={param.label}>
                    {param.label}
                  </label>
                  <span className="flex-1" />
                  {param.type === 'number' ? (
                    <input
                      id={'pg-' + param.key}
                      type="number"
                      min={param.min}
                      max={param.max}
                      step={param.step}
                      className="pg-num-input w-24"
                      disabled={!enabled}
                      placeholder={param.placeholder || ''}
                      aria-label={param.label}
                      value={paramDrafts[param.key] ?? String(raw ?? '')}
                      onChange={e => {
                        const value = e.target.value
                        setParamDrafts(prev => ({ ...prev, [param.key]: value }))
                        onParamInput(param, value)
                      }}
                      onBlur={e => {
                        onClampParam(param, e.target.value)
                        setParamDrafts(prev => {
                          if (!(param.key in prev)) return prev
                          const next = { ...prev }
                          delete next[param.key]
                          return next
                        })
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                    />
                  ) : (
                    <span className="text-[11px] tabular-nums text-[var(--color-ink-muted)]">{paramDisplay(param, raw)}</span>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={param.label + (enabled ? ' 已启用，点击停用' : ' 未启用，点击启用')}
                    title={enabled ? '停用该参数' : '启用该参数'}
                    className={`pg-param-toggle ${enabled ? 'on' : ''}`}
                    onClick={() => onToggleParam(param.key)}
                  >
                    <span />
                  </button>
                </div>
                {param.type === 'range' && (
                  <input
                    type="range"
                    min={param.min}
                    max={param.max}
                    step={param.step}
                    className="pg-range mt-1.5 w-full accent-[var(--color-brand)]"
                    disabled={!enabled}
                    aria-label={param.label}
                    value={Number(raw)}
                    onChange={e => onClampParam(param, e.target.value)}
                  />
                )}
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">{param.help}</p>
              </div>
            )
          })}
        </div>

        <div className="pg-switch-row flex items-center justify-between py-3">
          <span className="text-xs font-medium text-[var(--color-ink)]">流式输出</span>
          <Switch checked={config.stream} label="流式输出" onToggle={() => onPatchConfig({ stream: !config.stream })} />
        </div>

        <div className="border-t border-[var(--color-line)] py-3">
          <label htmlFor="pg-system" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
            <SlidersHorizontal size={12} className="text-[var(--color-ink-muted)]" aria-hidden="true" /> System 提示词
          </label>
          <textarea
            id="pg-system"
            rows={3}
            className="pg-field w-full px-2 py-1.5 text-xs"
            placeholder="设定角色与回复风格，例如：你是一个简洁的编程助手…"
            value={config.systemPrompt}
            onChange={e => onPatchConfig({ systemPrompt: e.target.value })}
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--color-line)] pt-3 text-[11px] text-[var(--color-ink-muted)]">
          <span>{savingAt ? '上次保存 ' + savingAt : '改动自动保存'}</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-[var(--color-ink-muted)] hover:text-[var(--color-danger)]"
            title="恢复默认配置"
            onClick={onResetConfig}
          >
            <RotateCcw size={11} aria-hidden="true" /> 重置
          </button>
        </div>
      </div>
    </div>
  )
}
