// Dark mode toggle. Dark is the default; the choice is remembered per browser.
// Loaded synchronously in <head> so the theme is set before first paint.
;(() => {
  const KEY = 'theme'
  const root = document.documentElement

  function stored() {
    try {
      const v = localStorage.getItem(KEY)
      return v === 'light' || v === 'dark' ? v : null
    } catch {
      return null
    }
  }

  function apply(theme) {
    root.setAttribute('data-theme', theme)
    const btn = document.getElementById('themeToggle')
    if (btn) {
      btn.setAttribute('aria-pressed', String(theme === 'dark'))
      const icon = btn.querySelector('i')
      if (icon) icon.className = theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon'
    }
  }

  apply(stored() || 'dark')

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('themeToggle')
    if (!btn) return
    apply(root.getAttribute('data-theme') || 'dark')
    btn.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem(KEY, next)
      } catch {
        // Storage unavailable (private mode); the choice lasts for this page.
      }
      apply(next)
    })
  })
})()
