import {scan} from '/scan.mjs'

let request
function render() {
  request?.abort()
  request = new AbortController()
  scan(request.signal)
}
window.addEventListener('hashchange',render)
render()
