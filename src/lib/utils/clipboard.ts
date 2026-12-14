export function copyText(text: string): Promise<boolean> {
  const value = String(text ?? '')
  const fallback = () => {
    const active = document.activeElement as HTMLElement | null
    const area = document.createElement('textarea')
    area.value = value
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let ok = false
    try {
      ok = !!(document.execCommand && document.execCommand('copy'))
    } catch {
      ok = false
    }
    document.body.removeChild(area)
    if (active && typeof active.focus === 'function') active.focus()
    return ok
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(value).then(() => true, () => fallback())
  }
  return Promise.resolve(fallback())
}
