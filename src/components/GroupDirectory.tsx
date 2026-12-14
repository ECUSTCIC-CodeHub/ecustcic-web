import { useMemo, useState } from 'react'
import { categories, groups } from '../lib/data/qqGroups'
import { copyText } from '../lib/utils/clipboard'
import { Check, Copy, Search } from 'lucide-react'

type Group = (typeof groups)[number]

function GroupCard({ group, onCopied }: { group: Group; onCopied: (id: string) => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <li className="card flex items-start gap-3 p-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[var(--color-ink)] [overflow-wrap:anywhere]">{group.name}</p>
        <p className="mt-0.5 font-mono text-xs text-[var(--color-ink-muted)]">{group.id}</p>
      </div>
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
        {group.url && (
          <a className="btn btn-primary btn-sm" href={group.url} target="_blank" rel="noopener noreferrer">
            加入群聊
          </a>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => {
            copyText(group.id).then(ok => {
              if (!ok) return
              setCopied(true)
              onCopied(group.id)
              setTimeout(() => setCopied(false), 2000)
            })
          }}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} 复制群号
        </button>
      </div>
    </li>
  )
}

export default function GroupDirectory() {
  const [keyword, setKeyword] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [copiedId, setCopiedId] = useState('')

  function toggle(categoryId: string) {
    setSelected(prev => (prev.includes(categoryId) ? prev.filter(id => id !== categoryId) : [...prev, categoryId]))
  }

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return groups.filter(group => {
      const matchKeyword = !kw || group.name.toLowerCase().includes(kw) || group.id.includes(kw)
      const matchCategory = selected.length === 0 || selected.includes(group.category)
      return matchKeyword && matchCategory
    })
  }, [keyword, selected])

  const grouped = categories
    .map(category => ({
      category,
      items: filtered.filter(group => group.category === category.id)
    }))
    .filter(entry => entry.items.length > 0)

  return (
    <div>
      <div className="card mb-6 p-4">
        <label className="relative block">
          <span className="sr-only">搜索群名称或群号</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" aria-hidden="true" />
          <input
            type="search"
            className="field pl-9"
            placeholder="搜索群名称或群号…"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          {categories.map(category => {
            const active = selected.includes(category.id)
            const count = groups.filter(g => g.category === category.id).length
            return (
              <button
                key={category.id}
                type="button"
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--color-brand)] bg-[var(--color-brand)] text-white'
                    : 'border-[var(--color-line)] text-[var(--color-ink-soft)] hover:border-[var(--color-brand)]'
                }`}
                aria-pressed={active}
                onClick={() => toggle(category.id)}
              >
                {category.name} {count}
              </button>
            )
          })}
        </div>
      </div>

      {copiedId && (
        <p role="status" className="mb-4 text-sm text-[var(--color-ok)]">已复制群号 {copiedId} 到剪贴板</p>
      )}

      {grouped.length === 0 ? (
        <p className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">未找到匹配的交流群，尝试调整搜索关键词或筛选条件。</p>
      ) : (
        <div className="space-y-8">
          {grouped.map(({ category, items }) => (
            <section key={category.id}>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-[var(--color-ink)]">
                {category.name}
                <span className="tag bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">{items.length}</span>
              </h2>
              <ul className="grid gap-3 md:grid-cols-2">
                {items.map(group => (
                  <GroupCard key={group.id} group={group} onCopied={setCopiedId} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="mt-10 text-center text-sm text-[var(--color-ink-muted)]">
        群信息维护请通过{' '}
        <a className="font-semibold text-[var(--color-brand-dark)] hover:underline" href="https://ecustcic.feishu.cn/share/base/form/shrcn5SJVIvKbkfDZxQsn0djtng" target="_blank" rel="noopener noreferrer">
          官方表单
        </a>{' '}
        提交更新。
      </p>
    </div>
  )
}
