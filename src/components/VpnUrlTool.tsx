import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyText } from '../lib/utils/clipboard'
import { convertVpnUrl } from '../lib/utils/vpnUrl'

export default function VpnUrlTool() {
  const [input, setInput] = useState('')
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  function convert() {
    try {
      setResult(convertVpnUrl(input))
      setError('')
      setCopied(false)
    } catch (e) {
      setResult('')
      setError((e as Error).message || '转换失败')
    }
  }

  function copy() {
    if (!result) return
    copyText(result).then(ok => {
      if (!ok) {
        setError('复制失败，请手动选中结果复制')
        return
      }
      setError('')
      setCopied(true)
    })
  }

  return (
    <section className="card p-5 sm:p-6">
      <header>
        <h2 className="text-lg font-bold text-[var(--color-ink)]">华理 VPN 网址转换工具</h2>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">将普通网址转换为可通过华理 VPN 访问的网址。</p>
      </header>

      <div className="mt-4">
        <label htmlFor="vpn-url-input" className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
          原始网址
        </label>
        <input
          id="vpn-url-input"
          className="field-mono field"
          value={input}
          spellCheck={false}
          placeholder="http://www.baidu.com"
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') convert()
          }}
        />
        <p className="mt-1 text-xs text-[var(--color-ink-muted)]">请输入以 http:// 或 https:// 开头的网址。</p>
      </div>

      <button type="button" className="btn btn-primary mt-3" onClick={convert}>转换</button>

      {error && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{error}</p>}

      {result && (
        <div className="mt-5">
          <div className="mb-1 flex items-center justify-between text-xs text-[var(--color-ink-muted)]">
            <span>转换后的网址</span>
            <button type="button" className="inline-flex items-center gap-1 font-semibold text-[var(--color-brand-dark)]" onClick={copy}>
              {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              {copied ? '已复制' : '复制'}
            </button>
          </div>
          <a href={result} target="_blank" rel="noopener noreferrer" className="field-mono field block break-all text-[var(--color-brand-dark)]">
            {result}
          </a>
        </div>
      )}

      <p className="mt-5 text-xs leading-relaxed text-[var(--color-ink-muted)]">
        您的统一身份认证账号密码信息不经过本网站，本站仅提供链接转换服务。如您遗忘统一身份认证账号密码，请咨询信息办。
      </p>
    </section>
  )
}
