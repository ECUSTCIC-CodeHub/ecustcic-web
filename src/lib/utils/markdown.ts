import { Marked } from 'marked'
import DOMPurify from 'dompurify'

const markdown = new Marked({ gfm: true, breaks: true })
const markdownWithoutImages = new Marked({ gfm: true, breaks: true })
const CHAT_ALLOWED_TAGS = [
  'a',
  'blockquote',
  'br',
  'code',
  'del',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'li',
  'ol',
  'p',
  'pre',
  'strong',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'ul'
]

markdownWithoutImages.use({
  renderer: {
    image(token) {
      return String(token.text || '')
    },
    checkbox({ checked }) {
      return checked ? '[x] ' : '[ ] '
    }
  }
})

let hookInstalled = false

function installLinkHook() {
  if (hookInstalled) return
  hookInstalled = true
  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  })
}

export function renderMarkdown(source: string, options: { allowImages?: boolean } = {}): string {
  installLinkHook()
  const renderer = options.allowImages === false ? markdownWithoutImages : markdown
  const raw = renderer.parse(String(source || ''), { async: false }) as string
  if (options.allowImages === false) {
    return DOMPurify.sanitize(raw, {
      ADD_ATTR: ['target', 'rel'],
      ALLOWED_TAGS: CHAT_ALLOWED_TAGS,
      FORBID_ATTR: ['style', 'poster', 'srcset', 'background', 'class', 'id', 'name']
    })
  }
  return DOMPurify.sanitize(raw, { ADD_ATTR: ['target', 'rel'] })
}
