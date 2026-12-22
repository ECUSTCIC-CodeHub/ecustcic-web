import { useEffect, useState } from 'react'
import { fetchCurrentUser, loginUrl, type CurrentUser } from '../lib/api/adminAuth'
import { LogIn } from 'lucide-react'

function landingFor(user: CurrentUser) {
  const params = new URLSearchParams(window.location.search)
  const redirect = params.get('redirect') || ''
  if (redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/user/login')) {
    return redirect
  }
  return user.isAdmin ? '/admin/activity' : '/user/info'
}

export default function LoginPage() {
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    let alive = true
    fetchCurrentUser().then(user => {
      if (!alive) return
      if (user) {
        window.location.replace(landingFor(user))
        return
      }
      setChecking(false)
    })
    return () => {
      alive = false
    }
  }, [])

  if (checking) {
    return <p className="py-10 text-center text-sm text-[var(--color-ink-muted)]">正在确认登录状态…</p>
  }

  return (
    <div className="card mx-auto max-w-md p-8 text-center">
      <h1 className="text-2xl font-bold text-[var(--color-ink)]">登录</h1>
      <p className="mt-2 text-sm text-[var(--color-ink-soft)]">使用 ECUSTMC 用户中心账号登录本站。</p>
      <a className="btn btn-primary mt-6 w-full" href={loginUrl()}>
        <LogIn size={16} aria-hidden="true" /> 使用 ECUSTMC 用户中心登录
      </a>
      <p className="mt-4 text-xs text-[var(--color-ink-muted)]">
        <a className="hover:text-[var(--color-brand-dark)]" href="https://mcskin.ecustvr.top/" target="_blank" rel="noopener noreferrer">
          ECUSTMC 用户中心主页
        </a>
      </p>
    </div>
  )
}
