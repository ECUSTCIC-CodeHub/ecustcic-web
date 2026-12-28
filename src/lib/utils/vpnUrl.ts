export function convertVpnUrl(input: string) {
  const raw = String(input || '').trim()
  if (!raw) throw new Error('请输入原始网址')

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('请输入以 http:// 或 https:// 开头的有效网址')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('仅支持转换 http:// 或 https:// 开头的网址')
  }

  const host = (url.hostname + (url.port ? '-' + url.port : '')).replace(/[.:]/g, '-')
  const httpsSuffix = url.protocol === 'https:' ? '-s' : ''
  const portSuffix = url.port ? '-p' : ''
  const path = url.pathname + url.search + url.hash
  return `https://${host}${portSuffix}${httpsSuffix}.sslvpn.ecust.edu.cn:8118${path}`
}
