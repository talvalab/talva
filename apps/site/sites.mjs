// Proposed domains only. Local links must never take a visitor to an unverified domain.
export const sites = Object.freeze({
  network: {domain:'talva.network', port:4173, entry:'/'},
  scan:    {domain:'talvascan.org', port:4174, entry:'/explorer/'},
  wallet:  {domain:'talvawallet.network', port:4175, entry:'/#wallet'},
  market:  {domain:'talvamarket.network', port:4176, entry:'/market/'},
  docs:    {domain:'talvadocs.network', port:4177, entry:'/#docs'},
  pay:     {domain:'talvapay.network', port:4178, entry:'/#pay'},
  studio:  {domain:'talvastudio.network', port:4179, entry:'/asset-studio/'},
  pass:    {domain:'talvapass.network', port:4180, entry:'/talva-pass/'}
})

export function localOrigin(key, base = sites.network.port) {
  if (!Object.hasOwn(sites,key) || !Number.isInteger(base) || base < 1024 ||
      base + sites.pass.port - sites.network.port > 65535) throw Error('Invalid Talva site or base port')
  return 'http://127.0.0.1:' + (base + sites[key].port - sites.network.port)
}

// Translate navigation, leaving API paths and local view state (#block/42) alone.
export function siteLink(url, context = document.documentElement.dataset) {
  if (!context.site || !url.startsWith('/') || url.startsWith('//')) return url
  const origin = key => localOrigin(key, Number(context.basePort)) + '/'
  if (url==='/split/') return origin('pay')+'split/'
  for (const [key,{entry}] of Object.entries(sites)) {
    if (url === entry) return origin(key)
    if (key === 'docs' && url.startsWith(entry+'/')) return origin(key)+'#'+url.slice(entry.length+1)
    if (key === 'scan' && url.startsWith(entry+'#')) return origin(key)+url.slice(entry.length)
  }
  return url.startsWith('/#') ? origin('network')+url.slice(1) : url
}

export function linkHeader() {
  for (const anchor of document.querySelectorAll('header a[href^="/"]'))
    anchor.href = siteLink(anchor.getAttribute('href'))
}
