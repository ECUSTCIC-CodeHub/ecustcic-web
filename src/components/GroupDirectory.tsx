import { useEffect, useMemo, useState } from 'react'
import { categories } from '../lib/data/qqGroups'
import { fallbackGroups, groupAvatar, loadGroups, type GroupInfo, type GroupSource } from '../lib/api/feishuGroups'
import { copyText } from '../lib/utils/clipboard'
import { Check, Copy, Search, Users } from 'lucide-react'

const CATEGORY_ICON: Record<string, string> = {
  game: '🎮',
  study: '📚',
  tech: '💻',
  social: '🤝',
  area: '🌏',
  school: '🏫'
}

function GroupCard({ group, onCopied }: { group: GroupInfo; onCopied: (id: string) => void }) {
  const [copied, setCopied] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)

  return (
    <li className="card flex flex-col gap-4 p-4 transition-shadow hover:shadow-[var(--shadow-lift)] sm:flex-row sm:items-start">
      <div className="flex min-w-0 flex-1 gap-3">
        {avatarFailed || !group.id ? (
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[var(--color-brand-soft)] text-xl" aria-hidden="true">
            {CATEGORY_ICON[group.category] ?? '💬'}
          </div>
        ) : (
          <img
            src={groupAvatar(group.id)}
            alt=""
            width="56"
            height="56"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-14 w-14 shrink-0 rounded-xl border border-[var(--color-line)] object-cover"
            onError={() => setAvatarFailed(true)}
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-[var(--color-ink)] [overflow-wrap:anywhere]">{group.name}</p>
            {!group.complete && (
              <span className="rounded-full bg-[var(--color-warn-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-warn)]">
                信息不完整
              </span>
            )}
          </div>
          <p className="mt-0.5 font-mono text-xs text-[var(--color-ink-muted)]">{group.id}</p>
          {group.description && (
            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--color-ink-soft)] [overflow-wrap:anywhere]">
              {group.description}
            </p>
          )}
          {group.memberCount > 0 && (
            <p className="mt-2 inline-flex items-center gap-1 text-xs text-[var(--color-ink-muted)]">
              <Users size={13} aria-hidden="true" />
              {group.memberCount} / {group.maxMemberCount} 人
            </p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 gap-2 sm:flex-col">
        {group.url && (
          <a className="btn btn-primary btn-sm flex-1 whitespace-nowrap sm:flex-none" href={group.url} target="_blank" rel="noopener noreferrer">
            加入群聊
          </a>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-sm flex-1 whitespace-nowrap sm:flex-none"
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

function SkeletonCard() {
  return (
    <li className="card flex items-start gap-3 p-4" aria-hidden="true">
      <div className="h-14 w-14 shrink-0 animate-pulse rounded-xl bg-[var(--color-surface-alt)]" />
      <div className="flex-1 space-y-2 pt-1">
        <div className="h-3.5 w-2/3 animate-pulse rounded bg-[var(--color-surface-alt)]" />
        <div className="h-3 w-1/4 animate-pulse rounded bg-[var(--color-surface-alt)]" />
        <div className="h-3 w-full animate-pulse rounded bg-[var(--color-surface-alt)]" />
      </div>
    </li>
  )
}

export default function GroupDirectory() {
  const [keyword, setKeyword] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [copiedId, setCopiedId] = useState('')
  const [groups, setGroups] = useState<GroupInfo[]>(fallbackGroups)
  const [source, setSource] = useState<GroupSource>('static')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let disposed = false
    loadGroups().then(result => {
      if (disposed) return
      setGroups(result.groups)
      setSource(result.source)
    }).finally(() => {
      if (!disposed) setLoading(false)
    })
    return () => {
      disposed = true
    }
  }, [])

  function toggle(categoryId: string) {
    setSelected(prev => (prev.includes(categoryId) ? prev.filter(id => id !== categoryId) : [...prev, categoryId]))
  }

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return groups.filter(group => {
      const matchKeyword = !kw
        || group.name.toLowerCase().includes(kw)
        || group.description.toLowerCase().includes(kw)
        || group.id.includes(kw)
      const matchCategory = selected.length === 0 || selected.includes(group.category)
      return matchKeyword && matchCategory
    })
  }, [groups, keyword, selected])

  const visibleCategories = categories.filter(category => groups.some(group => group.category === category.id))
  const grouped = visibleCategories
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
            if (count === 0) return null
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

      {loading ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map(i => <SkeletonCard key={i} />)}
        </ul>
      ) : grouped.length === 0 ? (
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

      {!loading && source === 'static' && (
        <p className="mt-6 text-center text-xs text-[var(--color-ink-muted)]">
          群信息加载失败，当前显示离线群清单。
        </p>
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
