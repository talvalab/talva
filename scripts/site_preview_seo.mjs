// Local editorial previews only. Proposed hosts are text. No HTTP server, fetch,
// DNS lookup, links to active products, indexing switch or publishing options.
import assert from 'node:assert/strict'
import {lstat, mkdir, mkdtemp, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sites} from '../apps/site/sites.mjs'

const copy = {
  network: [
    'Talva Network',
    'Talva Network | TLV, staking and the local blockchain',
    'Explore the Talva development network, follow a native TLV transfer and see how validator participation affects delegation rewards.',
    'Start with a disposable account',
    'Register a test address and review the network identity before sending test TLV. Find the transaction ID in TalvaScan and compare it with the wallet receipt.',
    'The local validators run on one host. These observations cannot establish public network performance.'
  ],
  scan: [
    'TalvaScan',
    'TalvaScan | Explore Talva blocks and TLV transactions',
    'Look up a Talva devnet transaction, compare its fee and value, inspect recent blocks and review validator activity through a read-only explorer.',
    'Read a development receipt',
    'Search for the complete transaction ID. Check the sender, recipient, value, fee and status, then locate the transaction in its reported block.',
    'TalvaScan displays observations from configured local nodes. An absent receipt leaves the payment unresolved.'
  ],
  wallet: [
    'Talva Wallet',
    'Talva Wallet | Desktop setup and Chrome devnet guide',
    'Prepare a disposable desktop wallet, verify your TLV receive address and review a local payment in the native signer before approving it.',
    'Review before approving',
    'The Chrome preview can request a native review. Compare the complete recipient address, amount, network fingerprint and maximum fee on the approval screen.',
    'Use test identities only. The browser preview does not hold the native spending key.'
  ],
  market: [
    'Talva Market',
    'Talva Market | Practice TLV and TTUSD paper trading',
    'Try a simulated TLV and TTUSD order book. Review sample depth, place a practice order and inspect the resulting balances in a disposable session.',
    'Check a simulated order',
    'Compare price and quantity with the available depth. Review each order and cancellation separately, then inspect how the simulation handles a partial fill.',
    'All orders and prices are illustrative. There are no deposits, withdrawals or live trades.'
  ],
  docs: [
    'Talva Docs',
    'Talva Docs | Devnet, wallet and SDK guides',
    'Set up a local Talva node, connect the development SDK and learn how to verify a test transfer, recover a wallet backup or inspect a receipt.',
    'Run a reproducible example',
    'Follow the setup guide for your platform. Keep the genesis fingerprint from your own initializer and check it before connecting a disposable client.',
    'Commands and addresses in the guides target isolated development networks. Keep test keys separate from all other projects.'
  ],
  pay: [
    'Talva Pay',
    'Talva Pay | Test TLV splits and merchant checkout',
    'Review a merchant invoice and plan one atomic TLV payment to two through eight registered devnet accounts. Inspect amounts and the execution fee.',
    'Compare credits with a receipt',
    'Prepare a split by amount or percentage. Check every address, compare the total with the payment plan and inspect the sender fee separately.',
    'Registration and contract deployment cost extra. A signed offline file requires online reconciliation.'
  ],
  studio: [
    'Talva Asset Studio',
    'Talva Asset Studio | Prepare devnet token requests',
    'Draft a fixed-supply token or collectible request in Talva Asset Studio and export the proposed settings for a separate offline review.',
    'Check the issuance request',
    'Inspect the recipient, supply and selected template before exporting. Keep the request with the matching development network information.',
    'Preparing a request does not deploy a contract, list a token or authorize a wallet.'
  ],
  pass: [
    'Talva Pass',
    'Talva Pass | Test delegated access to a collectible',
    'Explore temporary access to a test collectible. Review a guest role, its scope and expiry, then inspect a challenge in the Talva Pass demo.',
    'Separate access from ownership',
    'A guest can receive a limited role for a reference event while the owner keeps the collectible. Inspect the item, intended origin and action before approval.',
    'The interactive example requires a separate local rehearsal. This preview grants no real access.'
  ]
}

const esc = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const styling = `
*{box-sizing:border-box}body{margin:0;color:#141414;background:#fafafa;font:16px/1.6 system-ui,sans-serif}
header{background:#131313;color:white;padding:22px 0}main,header div{width:min(92%,800px);margin:auto}
header div{display:flex;align-items:center;gap:12px;font-size:13px}svg{width:36px}b{margin-left:auto;color:#ff963f}
main{padding:44px 0 56px}small{font-size:12px;letter-spacing:.12em;color:#924100;font-weight:bold}
h1{font-size:clamp(34px,6vw,58px);line-height:1.06;letter-spacing:-.05em;margin:12px 0 20px}
h2{font-size:22px;letter-spacing:-.03em;margin:0}p{margin:8px 0 16px;color:#525257}
.lead{font-size:20px;max-width:66ch}article{border:1px solid #e1e1e1;border-radius:18px;padding:25px 28px;margin:28px 0;background:white}
aside{border-left:3px solid #ff7300;padding:4px 0 4px 16px}footer{font-size:13px;color:#606066}
code{font-size:13px;overflow-wrap:anywhere}footer p{margin:4px 0}`

function render(key, url) {
  const [name,title,description,heading,detail,limit] = copy[key]
  const schema = JSON.stringify({
    '@context':'https://schema.org', '@type':'WebPage', inLanguage:'en',
    url, name:title, description
  }).replaceAll('<','\\u003c')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<script type="application/ld+json">${schema}</script>
<style>${styling}</style>
</head>
<body><header><div><svg viewBox="0 0 60 60" aria-hidden="true"><path fill="#ff7300" d="M14 10H56L47 20H5Z M12 25H45L36 35H3Z M11 40H35L26 50H2Z"/></svg>TALVA<b>Private preview</b></div></header>
<main><small>DEVNET ONLY</small><h1>${esc(name)}</h1><p class="lead">${esc(description)}</p>
<article><h2>${esc(heading)}</h2><p>${esc(detail)}</p><aside>${esc(limit)}</aside></article>
<footer><code>${esc(url)}</code><p>Proposed address only. Domain control is unverified. This offline preview is excluded from indexing by design.</p></footer>
</main></body></html>
`
}

export function previews() {
  assert.deepEqual(Object.keys(sites).sort(), Object.keys(copy).sort(), 'Review metadata for every product root')
  const seen = new Set()
  return Object.entries(sites).map(([key,{domain}]) => {
    assert(typeof domain==='string' && domain.length<=253 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain), 'Invalid proposed domain')
    assert(!seen.has(domain), 'Duplicate proposed domain')
    seen.add(domain)
    const url='https://'+domain+'/'
    const html=render(key,url)
    const robots='User-agent: *\nDisallow: /\n'
    const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n'+
      '<!-- Private metadata preview only. Unverified domain. Do not submit. -->\n'+
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+url+'</loc></url></urlset>\n'
    return {key,url,html,robots,sitemap}
  })
}

async function exportPreviews() {
  const pages=previews()
  const root=resolve(import.meta.dirname,'../.local')
  const staging=join(root,'seo-preview')
  for(const folder of [root,staging]){
    await mkdir(folder,{recursive:true,mode:0o700})
    assert((await lstat(folder)).isDirectory(), 'Expected a private staging directory without symlinks')
  }
  const out=await mkdtemp(join(staging,'review-'))
  for(const {key,html,robots,sitemap} of pages){
    const directory=join(out,key)
    await mkdir(directory,{mode:0o700})
    for(const [name,contents] of Object.entries({'index.html':html,'robots.txt':robots,'sitemap.xml':sitemap})){
      await writeFile(join(directory,name),contents,{mode:0o600,flag:'wx'})
    }
  }
  return {mode:'private offline review',indexingRequested:false,domainsVerified:false,output:out,roots:pages.length}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv.length!==3||process.argv[2]!=='--preview'){
    console.error('Usage: node scripts/site_preview_seo.mjs --preview')
    process.exitCode=2
  }else{
    console.log(JSON.stringify(await exportPreviews()))
  }
}
