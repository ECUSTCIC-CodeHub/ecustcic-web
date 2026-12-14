const LINKS = [
  { href: '/', label: '首页' },
  { href: '/activities', label: '活动' },
  { href: '/news', label: '快讯' },
  { href: '/service', label: '工具箱' },
  { href: '/publicity', label: '组宣' },
  { href: '/e-sports', label: '电竞' },
  { href: '/about', label: '关于' }
]

const SOCIAL = [
  { href: 'https://cnb.cool/ecustcic', label: 'CNB', icon: '/img/social/cnb.svg' },
  { href: 'https://github.com/ECUSTCIC-CodeHub', label: 'GitHub', icon: '/img/social/github.svg' },
  { href: 'https://qm.qq.com/q/E35YnehMqY', label: 'QQ 群', icon: '/img/social/qq.svg' },
  { href: '/publicity#contact', label: '微信公众号', icon: '/img/social/weixin.svg' }
]

export default function SiteFooter() {
  const year = new Date().getFullYear()
  return (
    <footer className="mt-16 border-t border-[var(--color-line)] bg-[var(--color-surface)]">
      <div className="container-page py-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-base font-bold text-[var(--color-ink)]">华东理工大学计算机信息交流协会</p>
            <p className="mt-1 text-sm text-[var(--color-ink-muted)]">服务华理，振兴 IT · 成立于 1998 年 3 月</p>
          </div>
          <nav aria-label="页脚导航">
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {LINKS.map(link => (
                <li key={link.href}>
                  <a className="text-[var(--color-ink-soft)] hover:text-[var(--color-brand-dark)]" href={link.href}>
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-8 flex flex-col gap-4 border-t border-[var(--color-line)] pt-6 sm:flex-row sm:items-center sm:justify-between">
          <ul className="flex items-center gap-2">
            {SOCIAL.map(item => (
              <li key={item.label}>
                <a
                  href={item.href}
                  aria-label={item.label}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-brand-soft)] hover:bg-[var(--color-brand-tint)]"
                  {...(item.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                >
                  <img src={item.icon} alt="" width="18" height="18" className="h-[18px] w-[18px]" />
                </a>
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--color-ink-muted)]">
            Copyright © 1998–{year} ECUST-CIC ·{' '}
            <a className="hover:text-[var(--color-brand-dark)]" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">
              浙ICP备2025169668号-1
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
