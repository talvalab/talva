// Each surface leads with the task its visitors came to explore.
const products={
  Network: ['network',1360,840,'Talva local network home with a disconnected node','Local network home','The network overview shows node connectivity and block height. This capture uses a disconnected development node.'],
  Scan: ['scan',1360,810,'TalvaScan local search and block view with the node disconnected','Explorer interface','Search by height, transaction hash or account on a local node. No node was connected for this capture.'],
  Wallet: ['wallet',390,844,'Talva Wallet companion with an unsigned request for 12 test TLV','Mobile companion','The offline companion prepares a request. A wallet holder must still review it and sign locally.'],
  Pay: ['pay',1360,930,'Talva Pay split planner with three test recipients','Split planner','Review the distribution locally. The planner cannot sign or transfer funds.'],
  Finance: ['finance',1360,870,'Talva Market paper order book, depth chart and limit ticket','Paper trading interface','The development market displays a simulated book, order ticket and fill history. Prices are fictional.'],
  Developers: ['developers',1360,870,'Talva local developer guide library and search field','Guide library','Browse the local reference and search commands in a disposable checkout.']
}
export const capture=site=>products[site.label]

export function layout(site,example,arrow,guideButton,esc) {
  const {label,name}=site
  const [key,width,height,alt,caption,detail]=capture(site)
  const primary=`<a class="primary" href="#example">${example.action} ${arrow}</a>`
  const open=`<a class="secondary" href="#screens">View screenshot ${arrow}</a>`
  const actions=(first,second)=>`<div class="actions">${first}${second}</div>`
  const picture=`<a href="/preview.png" class="capture" data-zoom aria-label="Enlarge ${name} screenshot">
    <img src="/preview.png" width="${width}" height="${height}" alt="${esc(alt)}">
    <span aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 10V4H10M14 4H20V10M20 14V20H14M10 20H4V14"/></svg></span></a>`
  const visual=`<img class="hardware" src="/layers.svg" alt="" width="740" height="610">`
  const artLink=`<div class="product-stamp">${visual}<div><p class="eyebrow">Field guide</p><h2>${esc(site.guide)}<span>.</span></h2>${guideButton}</div></div>`
  const screen=`<section class="section wrap product-view" id="screens">
    <div><p class="eyebrow">Application screenshot</p><h2>${caption}<span>.</span></h2>
      <p class="summary">${detail}</p>${guideButton}</div>${picture}</section>`
  const examples=example.html
  const warning=`<aside class="strip"><div class="wrap">
    <p><b>Private devnet only.</b> Mainnet has not launched. Never enter a key or recovery phrase here.</p>
    <div class="shortcuts"><a href="#screens">Screenshot ${arrow}</a><a href="#questions">FAQ ${arrow}</a></div>
  </div></aside>`
  const labelLine=s=>`<p class="eyebrow status">${s}</p>`
  const lead=(s)=>`<p class="summary">${s}</p>`
  const nameplate=(title)=>`<h1 id="product">${title}<span>.</span></h1>`
  const wrap=(style,body)=>`<section class="wrap lead ${style}" aria-labelledby="product">${body}</section>`
  const dialog=`<dialog aria-label="${name} screenshot"><div class="zoom-header"><strong>${caption} · Devnet</strong><button type="button" aria-label="Close screenshot" autofocus>Close ×</button></div>
      <img src="/preview.png" alt="${esc(alt)}" width="${width}" height="${height}"></dialog>`
  let content
  switch (key) {
    case 'network':
      content=wrap('net-lead',`<div>${labelLine('Layer 1 · Development preview')}${nameplate('Talva<br>Network')}
        ${lead('Follow a payment from a local signature to a verified receipt. Explore the network behind TLV.')}
        ${actions(primary,'<a class="secondary" href="#explore">Ecosystem '+arrow+'</a>')}</div>
        <div class="net-art">${visual}</div>`)+
        `<nav class="wrap directory" aria-label="Network topics"><a href="#screens"><small>01</small>Interface</a><a href="/guide/"><small>02</small>Transfer guide</a><a href="#questions"><small>03</small>TLV &amp; rewards</a></nav>`+
        warning+examples+screen
      break
    case 'scan':
      content=wrap('scan-lead',`<div class="scan-title">${labelLine('Explorer · Receipt examples')}${nameplate('TalvaScan')}${lead('A block can include a failed transfer. Compare the outcomes before matching a payment to an invoice.')}</div>${visual}`)+
        `<div class="scan-deck">${examples}</div>`+warning+screen
      break
    case 'wallet':
      content=wrap('wallet-lead',`<div id="screens" class="phone-frame">${picture}</div>
        <div class="wallet-copy">${labelLine('Read-only companion · Devnet')}${nameplate('Talva Wallet')}
          ${lead('Prepare a request offline. Learn what to check on the signing device before you approve a payment.')}
          ${actions(primary,guideButton)}<p class="micro">Mobile screenshot · No download or connection required</p>
        </div>`)+warning+examples+`<div class="wrap">${artLink}</div>`
      break
    case 'pay':
      content=wrap('pay-lead',`<div>${labelLine('Talva Pay · Private devnet')}${nameplate('One payment.<br>Multiple recipients')}
        ${lead('Choose how to divide a test payout. Compare the shares and check the total before a single contract call.')}
        ${actions(primary,open)}</div>
        <div class="pay-flow">${visual}<ol aria-label="Example shares"><li>6 TLV</li><li>3.6 TLV</li><li>2.4 TLV</li></ol></div>`)+
        examples+warning+screen
      break
    case 'finance':
      content=wrap('market-lead',`<div class="market-title"><div>${labelLine('Paper market · Simulated prices')}${nameplate('Talva Finance')}</div>
        <div>${lead('Read a TLV order book and see how a buy limit changes the fill. No deposits or live quotes.')}${actions(primary,guideButton)}</div></div>
        <figure id="screens"><figcaption><strong>TLV / TTUSD</strong><span>Paper trading interface · Screenshot</span></figcaption>${picture}</figure>`)+
        warning+examples+`<div class="wrap">${artLink}</div>`
      break
    case 'developers':
      content=wrap('dev-lead',`<aside aria-label="Developer resources"><span class="index">Documentation</span>
          <a href="#example">Local setup</a><a href="/guide/">First devnet</a><a href="#screens">Guide library</a><a href="#questions">FAQ</a>
          <a href="https://github.com/talvalab/talva">Source code ↗</a></aside>
        <div>${labelLine('Developer documentation')}${nameplate('Talva Developers')}
          ${lead('Build an isolated network and inspect a test transfer. Use disposable accounts on Linux or WSL2.')}
          ${examples}</div>`)+warning+screen
      break
    default:throw Error('Unknown product')
  }
  return content+dialog
}
