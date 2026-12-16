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
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && links.classList.contains('open')) {
    toggleMenu(false)
    menu.focus()
  }
})
menu.hidden = theme.hidden = false
root.classList.add('js')
