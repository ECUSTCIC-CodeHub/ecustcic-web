import { useEffect, useState } from 'react'
import { fetchCurrentUser, loginUrl, type CurrentUser } from '../lib/api/adminAuth'
import { LogIn, LogOut } from 'lucide-react'

export default function UserInfo() {
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<CurrentUser | null>(null)

  useEffect(() => {
    let alive = true
    fetchCurrentUser().then(current => {
      if (!alive) return
      setUser(current)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [])

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-10 text-sm text-[var(--color-ink-muted)]">
        <span className="spinner" aria-hidden="true" /> 正在获取用户信息…
      </div>
    )
  }

  if (!user) {
    return (
      <div className="card p-8 text-center">
        <h1 className="text-lg font-bold text-[var(--color-ink)]">登录后可查看个人信息</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-soft)]">使用 ECUSTMC 用户中心账号登录本站。</p>
        <a className="btn btn-primary mt-5" href={loginUrl()}>
          <LogIn size={15} aria-hidden="true" /> 登录
        </a>
      </div>
    )
  }

  return (
    <div className="card mx-auto max-w-xl p-6">
      <div className="flex items-center gap-4">
        {user.avatar && <img src={user.avatar} alt="" className="h-16 w-16 rounded-full" />}
        <div>
          <h1 className="text-xl font-bold text-[var(--color-ink)]">{user.nickname}</h1>
          <span className="tag mt-1 bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]">
            {user.isAdmin ? '管理员' : '成员'}
          </span>
        </div>
      </div>

      <dl className="mt-6 space-y-3 text-sm">
        <div className="flex justify-between gap-4 border-b border-[var(--color-line)] pb-2">
          <dt className="text-[var(--color-ink-muted)]">邮箱</dt>
          <dd className="text-[var(--color-ink)]">{user.email || '未绑定'}</dd>
        </div>
        <div className="flex justify-between gap-4 border-b border-[var(--color-line)] pb-2">
          <dt className="text-[var(--color-ink-muted)]">皮肤站 UID</dt>
          <dd className="text-[var(--color-ink)]">{user.uid}</dd>
        </div>
        <div className="flex justify-between gap-4 border-b border-[var(--color-line)] pb-2">
          <dt className="text-[var(--color-ink-muted)]">ECUSTMC 用户中心</dt>
          <dd>
            <a className="text-[var(--color-brand-dark)] hover:underline" href="https://mcskin.ecustvr.top" target="_blank" rel="noopener noreferrer">
              前往管理 ↗
            </a>
          </dd>
        </div>
        {user.isAdmin && (
          <div className="flex justify-between gap-4 border-b border-[var(--color-line)] pb-2">
            <dt className="text-[var(--color-ink-muted)]">管理面板</dt>
            <dd>
              <a className="text-[var(--color-brand-dark)] hover:underline" href="/admin/activity">前往内容管理</a>
            </dd>
          </div>
        )}
      </dl>

      <a className="btn btn-secondary mt-6" href="/api/auth/logout">
        <LogOut size={15} aria-hidden="true" /> 退出登录
      </a>
    </div>
  )
}
