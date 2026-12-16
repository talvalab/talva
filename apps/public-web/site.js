// Optional enhancements. Navigation and all articles also work without scripting.
const root = document.documentElement
const links = document.getElementById('links')
const menu = document.getElementById('menu')
const theme = document.getElementById('theme')
function selectTheme(value){
  root.dataset.theme = value === 'light' ? 'light' : 'dark'
  theme.setAttribute('aria-label', 'Switch to ' + (root.dataset.theme === 'light' ? 'dark' : 'light') + ' mode')
}
function toggleMenu(open){
  menu.setAttribute('aria-expanded', String(open))
  links.classList.toggle('open', open)
}
let saved
try { saved = localStorage.getItem('talva-theme') } catch {}
selectTheme(saved)
theme.onclick = () => {
  selectTheme(root.dataset.theme === 'light' ? 'dark' : 'light')
  try { localStorage.setItem('talva-theme', root.dataset.theme) } catch {}
}
menu.onclick = () => toggleMenu(!links.classList.contains('open'))
links.addEventListener('click', () => toggleMenu(false))
document.addEventListener('click', event => {
  if (!event.target.closest('header')) toggleMenu(false)
})
matchMedia('(max-width: 910px)').addEventListener('change', () => toggleMenu(false))
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && links.classList.contains('open')) {
    toggleMenu(false)
    menu.focus()
  }
})
const choices = document.querySelector('.choices')
if (choices) {
  const buttons = [...choices.querySelectorAll('button')]
  const panels = buttons.map(button => document.getElementById(button.getAttribute('aria-controls')))
  function show(index) {
    buttons.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === index))
      panels[i].hidden = i !== index
    })
  }
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => show(index))
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
      event.preventDefault()
      const step = event.key === 'ArrowRight' ? 1 : -1
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1 :
        (index + step + buttons.length) % buttons.length
      buttons[next].focus()
      show(next)
    })
  })
  show(0)
  choices.hidden = false
}
for (const pre of document.querySelectorAll('pre')) {
  if (!navigator.clipboard?.writeText) break
  const code = pre.querySelector('code')
  const copy = document.createElement('button')
  copy.type = 'button'
  copy.textContent = 'Copy'
  copy.setAttribute('aria-live', 'polite')
  let reset
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent)
      copy.textContent = 'Copied'
    } catch {
      const selection = window.getSelection()
      selection.selectAllChildren(code)
      copy.textContent = 'Selected'
    }
    clearTimeout(reset)
    reset = setTimeout(() => { copy.textContent = 'Copy' }, 2000)
  }
  pre.append(copy)
}
const viewer = document.querySelector('dialog')
if (viewer?.showModal) {
  for (const link of document.querySelectorAll('[data-zoom]')) {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      viewer.showModal()
    })
  }
  viewer.querySelector('button').onclick = () => viewer.close()
  viewer.addEventListener('click', event => {
    if (event.target === viewer) viewer.close()
  })
}
menu.hidden = theme.hidden = false
root.classList.add('js')
