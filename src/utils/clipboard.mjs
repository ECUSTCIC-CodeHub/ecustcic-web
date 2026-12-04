// src/utils/clipboard.mjs
// 复制文本到剪贴板：优先异步剪贴板 API，失败时退回 execCommand，并恢复原焦点。
// 返回 Promise<boolean>，由调用方决定成功/失败提示。

export function copyText(text) {
  const value = String(text == null ? '' : text);

  const fallback = () => {
    const active = document.activeElement;
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = !!(document.execCommand && document.execCommand('copy'));
    } catch {
      ok = false;
    }
    document.body.removeChild(area);
    if (active && typeof active.focus === 'function') active.focus();
    return ok;
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(value).then(() => true, () => fallback());
  }
  return Promise.resolve(fallback());
}