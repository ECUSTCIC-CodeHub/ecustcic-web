import { useEffect, useRef, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import { copyText } from '../../lib/utils/clipboard'

interface Props {
  code: string
}

export default function CodeBlock({ code }: Props) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  async function handleCopy() {
    const ok = await copyText(code)
    setCopyStatus(ok ? 'copied' : 'failed')
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopyStatus('idle'), 1500)
  }

  const label = copyStatus === 'copied' ? '已复制' : copyStatus === 'failed' ? '复制失败' : '复制'

  return (
    <div className="pg-code-block">
      <button
        type="button"
        className="pg-code-copy"
        title={label}
        aria-label={label}
        onClick={handleCopy}
      >
        {copyStatus === 'copied' ? (
          <Check size={12} aria-hidden="true" />
        ) : copyStatus === 'failed' ? (
          <X size={12} aria-hidden="true" />
        ) : (
          <Copy size={12} aria-hidden="true" />
        )}
        <span className="sr-only" role="status">{copyStatus === 'idle' ? '' : label}</span>
      </button>
      <pre><code>{code}</code></pre>
    </div>
  )
}
