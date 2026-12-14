import { marked } from 'marked'
import DOMPurify from 'dompurify'

marked.use({
  gfm: true,
  breaks: true
})

export function renderMarkdown(source: string): string {
  const raw = marked.parse(String(source || ''), { async: false }) as string
  const clean = DOMPurify.sanitize(raw, {
    ADD_ATTR: ['target', 'rel']
  })
  return clean.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ')
}
