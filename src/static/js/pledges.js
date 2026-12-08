/* eslint-env browser */
document.querySelectorAll('.purchased-toggle').forEach((checkbox) => {
  const form = checkbox.closest('form')
  if (!form) return
  form
    .querySelectorAll('.purchased-save')
    .forEach((el) => (el.style.display = 'none'))
  checkbox.addEventListener('change', () => form.submit())
})
