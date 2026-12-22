import { useEffect, useState, type ReactNode } from 'react'
import { fetchCurrentUser, loginUrl, type CurrentUser } from '../../lib/api/adminAuth'
import { LogIn, LogOut } from 'lucide-react'

const TABS = [
  { href: '/admin/activity', label: '活动管理' },
  { href: '/admin/news', label: '快讯管理' },
  { href: '/admin/storage', label: '图片存储' },
  { href: '/admin/repair', label: '报修单' }
]

interface Props {
  children: ReactNode
}

export default function AdminShell({ children }: Props) {
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [loading, setLoading] = useState(true)
  const pathname = typeof window === 'undefined' ? '' : window.location.pathname

  useEffect(() => {
    fetchCurrentUser().then(current => {
      setUser(current)
      setLoading(false)
    })
  }, [])

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-10 text-sm text-[var(--color-ink-muted)]">
        <span className="spinner" aria-hidden="true" /> 正在校验登录状态…
      </div>
    )
  }

  if (!user) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center">
        <h1 className="text-lg font-bold text-[var(--color-ink)]">需要登录</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-soft)]">内容管理使用 ECUSTMC 账号登录，仅皮肤站管理员可编辑。</p>
        <a className="btn btn-primary mt-5" href={loginUrl()}>
          <LogIn size={15} aria-hidden="true" /> 使用 ECUSTMC 登录
        </a>
      </div>
    )
  }

  if (!user.isAdmin) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center">
        <h1 className="text-lg font-bold text-[var(--color-ink)]">无编辑权限</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-soft)]">
          当前账号（{user.nickname}）不是 ECUSTMC 管理员，如需权限请在皮肤站获取管理员身份。
        </p>
        <a className="btn btn-secondary mt-5" href="/api/auth/logout">
          <LogOut size={15} aria-hidden="true" /> 退出登录
        </a>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-3 border-b border-[var(--color-line)] pb-4">
        <div className="flex items-center gap-2 text-sm font-medium text-[var(--color-ink)]">
          {user.avatar ? <img src={user.avatar} alt="" className="h-7 w-7 rounded-full" /> : null}
          <span>{user.nickname}</span>
        </div>
        <nav className="flex flex-wrap gap-1" aria-label="后台导航">
          {TABS.map(tab => {
            const active = pathname === tab.href || pathname.startsWith(tab.href + '/')
            return (
              <a
                key={tab.href}
                href={tab.href}
                className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                  active ? 'bg-[var(--color-brand)] text-white' : 'text-[var(--color-ink-soft)] hover:bg-[var(--color-surface-alt)]'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                {tab.label}
              </a>
            )
          })}
        </nav>
        <a className="ml-auto text-sm text-[var(--color-ink-muted)] hover:text-[var(--color-brand-dark)]" href="/api/auth/logout">
          退出登录
        </a>
      </div>
      {children}
    </div>
  )
}
