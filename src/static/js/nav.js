;(() => {
  function init() {
    const burger = document.getElementById('navBarBurger')
    const navBarMenu = document.getElementById('navBarMenu')
    if (burger && navBarMenu) {
      burger.addEventListener('click', () => {
        const open = navBarMenu.classList.toggle('is-active')
        burger.classList.toggle('is-active', open)
        burger.setAttribute('aria-expanded', String(open))
      })
    }

    const dropdowns = [
      ...document.querySelectorAll('.navbar-item.has-dropdown'),
    ]
    if (!dropdowns.length) return

    // Touch devices have no real hover; Bulma's :hover rule would make the
    // first tap open the menu and leave it stuck open. Let clicks drive it.
    if (window.matchMedia('(hover: none)').matches) {
      for (const dropdown of dropdowns)
        dropdown.classList.remove('is-hoverable')
    }

    function setOpen(dropdown, open) {
      dropdown.classList.toggle('is-active', open)
      const link = dropdown.querySelector('.navbar-link')
      if (link) link.setAttribute('aria-expanded', String(open))
    }

    function closeAll(except) {
      for (const dropdown of dropdowns) {
        if (dropdown !== except) setOpen(dropdown, false)
      }
    }

    for (const dropdown of dropdowns) {
      const link = dropdown.querySelector('.navbar-link')
      if (!link) continue
      const toggle = () => {
        const open = !dropdown.classList.contains('is-active')
        closeAll(dropdown)
        setOpen(dropdown, open)
      }
      link.addEventListener('click', (event) => {
        event.preventDefault()
        toggle()
      })
      link.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          toggle()
        }
      })
    }

    document.addEventListener('click', (event) => {
      if (!event.target.closest('.navbar-item.has-dropdown')) closeAll()
    })

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      const open = dropdowns.find((d) => d.classList.contains('is-active'))
      if (!open) return
      closeAll()
      open.querySelector('.navbar-link')?.focus()
    })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }
})()
