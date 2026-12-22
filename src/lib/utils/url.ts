const HTTP_URL = /^https?:\/\//i

/**
 * 只放行 http(s) 与站内绝对路径，挡掉 javascript: / data: 等危险协议。
 * 后端已经校验过 link/cover，这里是前端侧的第二道兜底（草稿预览、外部公告都可能绕过）。
 */
export function safeHref(value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (HTTP_URL.test(text)) return text
  if (text.startsWith('/') && !text.startsWith('//') && !text.includes('\\')) return text
  return ''
}

export function isExternalLink(value: unknown): boolean {
  return HTTP_URL.test(String(value ?? '').trim())
}
