export function observeReveal(root) {
  const elements = [...root.querySelectorAll('.wow')]
  if (window.matchMedia('(max-width: 767px), (prefers-reduced-motion: reduce)').matches) {
    elements.forEach(element => {
      element.style.opacity = '1'
    })
    return () => {}
  }

  const observer = new IntersectionObserver(entries => {
    entries.forEach(({ target, isIntersecting }) => {
      if (!isIntersecting) return
      target.style.visibility = 'visible'
      target.classList.add('animated')
      observer.unobserve(target)
    })
  }, { rootMargin: '0px 0px -100px 0px' })

  elements.forEach(element => {
    element.style.opacity = '1'
    element.style.visibility = 'hidden'
    observer.observe(element)
  })
  return () => observer.disconnect()
}
