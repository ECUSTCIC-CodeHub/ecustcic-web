import { useEffect, useRef, useState } from 'react'
import { Menu, X, UserRound, ShieldCheck, LogIn, LogOut } from 'lucide-react'

interface Me {
  nickname: string
  avatar: string
  isAdmin: boolean
}

const NAV = [
  { href: '/', label: '首页' },
  { href: '/activities', label: '活动' },
  { href: '/news', label: '快讯' },
  { href: '/tech/', label: '指南', external: true },
  { href: '/service', label: '服务' },
  { href: '/publicity', label: '组宣' },
  { href: '/e-sports', label: '电竞' },
  { href: '/about', label: '关于' },
  { href: 'https://wiki.ecustvr.top/', label: 'Wiki', external: true }
]

function isActive(href: string, pathname: string) {
  if (href === '/') return pathname === '/'
  if (href.startsWith('http')) return false
  return pathname === href || pathname.startsWith(href + '/')
}

export default function SiteHeader() {
  const [open, setOpen] = useState(false)
  const [me, setMe] = useState<Me | null>(null)
  const [checked, setChecked] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  // 路径在客户端取：SSR 阶段拿不到 location，直接渲染会导致水合后高亮停在首页
  const [pathname, setPathname] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setPathname(window.location.pathname)
  }, [])

  useEffect(() => {
    let alive = true
    fetch('/api/auth/me', { credentials: 'include' })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (alive) setMe(data && data.ret === 0 && data.data ? data.data : null)
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setChecked(true)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [])

  const loginHref = `/api/auth/login?redirect=${encodeURIComponent(pathname || '/')}`

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--color-line)] bg-[color-mix(in_oklab,var(--color-surface)_88%,transparent)] backdrop-blur">
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <a href="/" className="flex items-center gap-2.5" aria-label="ECUST-CIC 首页">
          <img src="/img/logo-cic.png" alt="" width="132" height="30" className="h-7 w-auto" />
        </a>

        <nav aria-label="主导航" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV.map(item => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive(item.href, pathname)
                      ? 'bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]'
                      : 'text-[var(--color-ink-soft)] hover:bg-[var(--color-surface)] hover:text-[var(--color-brand-dark)]'
                  }`}
                  {...(item.external && item.href.startsWith('http')
                    ? { target: '_blank', rel: 'noopener' }
                    : {})}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          {!checked ? (
            <span className="hidden h-8 w-24 animate-pulse rounded-full bg-[var(--color-line)] sm:inline-block" aria-hidden="true" />
          ) : me ? (
            <div className="relative hidden sm:block" ref={menuRef}>
              <button
                type="button"
                className="flex items-center gap-2 rounded-full border border-[var(--color-line)] px-2 py-1 text-sm font-medium text-[var(--color-ink)] hover:border-[var(--color-brand)]"
                aria-haspopup="true"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(v => !v)}
              >
                {me.avatar ? (
                  <img src={me.avatar} alt="" className="h-6 w-6 rounded-full" />
                ) : (
                  <UserRound size={18} aria-hidden="true" />
                )}
                <span className="max-w-28 truncate">{me.nickname}</span>
              </button>
              {menuOpen && (
                <div className="card absolute right-0 mt-2 w-44 overflow-hidden p-1 text-sm">
                  <a className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-[var(--color-surface-alt)]" href="/user/info">
                    <UserRound size={16} aria-hidden="true" /> 个人信息
                  </a>
                  {me.isAdmin && (
                    <a className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-[var(--color-surface-alt)]" href="/admin/activity">
                      <ShieldCheck size={16} aria-hidden="true" /> 管理后台
                    </a>
                  )}
                  <a className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-[var(--color-surface-alt)]" href="/api/auth/logout">
                    <LogOut size={16} aria-hidden="true" /> 退出登录
                  </a>
                </div>
              )}
            </div>
          ) : (
            <a
              href={loginHref}
              className="hidden items-center gap-1.5 rounded-full bg-[var(--color-brand)] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[var(--color-brand-strong)] sm:inline-flex"
            >
              <LogIn size={16} aria-hidden="true" /> 登录
            </a>
          )}

          <button
            type="button"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-line)] text-[var(--color-ink)] lg:hidden"
            aria-label={open ? '关闭菜单' : '打开菜单'}
            aria-expanded={open}
            onClick={() => setOpen(v => !v)}
          >
            {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open && (
        <nav aria-label="移动导航" className="border-t border-[var(--color-line)] bg-[var(--color-surface)] lg:hidden">
          <ul className="container-page flex flex-col py-2">
            {NAV.map(item => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="block rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-alt)]"
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </a>
              </li>
            ))}
            <li className="mt-2 border-t border-[var(--color-line)] pt-2">
              <a className="block rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--color-brand-dark)]" href={me ? '/user/info' : loginHref}>
                {me ? `${me.nickname} · 个人信息` : '登录'}
              </a>
            </li>
          </ul>
        </nav>
      )}
    </header>
  )
}
