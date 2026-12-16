import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {isAbsolute,join,relative,resolve} from 'node:path'
import {products} from './catalog.mjs'
import {stack} from './art.mjs'
import {exampleFor} from './examples.mjs'

const source=import.meta.dirname
const brand=join(source,'../../packages/brand')
const type=join(source,'../mining-preview')
const github='https://github.com/talvalab/talva'
const arrow='<svg aria-hidden="true" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 10H17M10 3L17 10L10 17"/></svg>'
const sun='<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor"/></svg>'
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const number=n=>String(n+1).padStart(2,'0')
const href=(item,site)=>item.host===site.host?'/':'https://'+item.host+'/'
const home=products[0]

function render(site,guide=false){
  const {host,summary,name,intro,parts,faq}=site
  const origin='https://'+host+'/'
  const canonical=origin+(guide?'guide/':'')
  const title=guide?site.guide+' | '+name:site.title
  const description=guide?intro:summary
  const image=origin+'tlv-512.png'
  const example=exampleFor(site,esc)
  const guideLink='https://'+host+'/guide/'
  const related=products[(products.indexOf(site)+1)%products.length]
  const structured={
    '@context':'https://schema.org','@graph':[
      {'@type':'Organization','@id':'https://talvachain.com/#publisher',name:'Neuronix LTD',url:'https://talvachain.com/'},
      {'@type':'WebSite','@id':origin+'#website',url:origin,name,inLanguage:'en',publisher:{'@id':'https://talvachain.com/#publisher'}},
      ...(guide?[{'@type':'BreadcrumbList','@id':guideLink+'#breadcrumbs',itemListElement:[
        {'@type':'ListItem',position:1,name,item:origin},
        {'@type':'ListItem',position:2,name:site.guide,item:guideLink}
      ]}]:[]),
      {'@type':'WebPage','@id':canonical+'#page',url:canonical,name:title,description,inLanguage:'en',
        ...(guide?{breadcrumb:{'@id':guideLink+'#breadcrumbs'}}:{}),
        isPartOf:{'@id':origin+'#website'},primaryImageOfPage:{'@type':'ImageObject',url:image,width:512,height:512}}
    ]
  }
  const mark=`<a class="brand" href="${href(home,site)}" aria-label="Talva Network home"><img src="/talva.svg" width="38" height="38" alt="">TALVA</a>`
  const nav=products.map(item=>`<a href="${href(item,site)}"${item===site?' aria-current="'+(guide?'location':'page')+'"':''}>${item.label}</a>`).join('')
  const cta=`<a class="primary down" href="#example">${example.action} ${arrow}</a>`
  const guideButton=`<a class="secondary" href="/guide/">Read the guide ${arrow}</a>`
  const overview=`<section class="hero wrap" aria-labelledby="product">
    <div class="intro"><p class="eyebrow status">Development preview</p>
      <h1 id="product" class="name name-${site.label}">${name.replace('Talva ','Talva<br>').replace('TalvaScan','Talva<wbr>Scan')}<span>.</span></h1>
      <p class="summary">${esc(summary)}</p>
      <div class="actions">${cta}${guideButton}</div>
    </div>
    <div class="visual"><img src="/layers.svg" alt="" width="740" height="610" fetchpriority="high"></div>
  </section>
  <div class="strip"><div class="wrap">
    <p><b>Mainnet has not launched.</b> This preview uses no real funds. Never enter a private key or recovery phrase.</p>
    <div class="shortcuts"><a href="#explore" class="down">Ecosystem ${arrow}</a><a href="#questions" class="down">FAQ ${arrow}</a></div>
  </div></div>
  ${example.html}
  <section class="section wrap" id="explore" aria-labelledby="explore-title">
    <p class="eyebrow">The ecosystem</p><h2 id="explore-title">Explore Talva<span>.</span></h2>
    <div class="tiles">${products.map((item,i)=>`<a class="tile" href="${site===item?'/guide/':href(item,site)}">
      <div class="cap"><img src="/${item.mark}.svg" alt="" width="44" height="44"><span class="index">${number(i)} / 06</span></div>
      <h3>${item.name}</h3><p>${esc(item.summary.split('. ')[0])}.</p>
      <div class="jump">${item===site?'Read the guide':item.host}${arrow}</div></a>`).join('')}
    </div>
  </section>
  <section class="section wrap faq" id="questions" aria-labelledby="faq-title"><div><p class="eyebrow">FAQ</p><h2 id="faq-title">Questions<span>.</span></h2></div>
    <div>${faq.map(([q,a])=>`<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
  </section>`
  const article=`<article class="wrap">
    <div class="thesis"><a class="back" href="/">${arrow} ${name}</a>
      <p class="eyebrow status">Development guide</p>
      <h1>${esc(site.guide)}<span>.</span></h1><p class="summary">${esc(intro)}</p>
      <a class="guide-action" href="/#example">${example.action} ${arrow}</a>
    </div>
    <div class="reading">${parts.map(([heading,body,cmd],i)=>`<section>
      <p class="index">${number(i)} / 03</p>
      <h2>${esc(heading)}</h2><p>${esc(body)}</p>
      ${cmd?'<pre><code>'+esc(cmd)+'</code></pre>':''}
    </section>`).join('')}
    <p class="note"><b>Private development only.</b> Talva mainnet has not launched. Never use real funds, private keys or recovery phrases in a test environment.</p>
    <a class="secondary down" href="/#questions">${name} FAQ ${arrow}</a>
    <a class="next-guide" href="https://${related.host}/guide/"><span class="index">Next guide · ${related.label}</span>
      <span>${esc(related.guide)} ${arrow}</span></a>
    </div>
  </article>`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${name}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:url" content="${canonical}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="512">
<meta property="og:image:height" content="512">
<meta property="og:image:alt" content="Talva coin symbol">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="Talva coin symbol">
<meta name="color-scheme" content="dark light">
<link rel="icon" href="/${site.mark}.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/tlv-512.png">
<link rel="preload" href="/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">
<script type="application/ld+json">${JSON.stringify(structured).replaceAll('<','\\u003c')}</script>
<script src="/site.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header><div class="wrap top">
  ${mark}<nav aria-label="Talva sites" id="links">${nav}</nav>
  <div class="tools">
    <a class="code" href="${github}">GitHub ${arrow}</a>
    <button type="button" id="theme" aria-label="Change color theme" hidden>${sun}</button>
    <button type="button" id="menu" aria-label="Navigation" aria-controls="links" aria-expanded="false" hidden><i></i><i></i></button>
  </div>
</div></header>
<main id="main">${guide?article:overview}</main>
<footer><div class="wrap">
  <div class="brandrow">${mark}<a class="code" href="${github}">GitHub ${arrow}</a></div>
  <nav aria-label="More Talva sites">${nav}</nav>
  <div class="small"><span>© Neuronix LTD</span><span>Private devnet only · No live transactions</span></div>
</div></footer>
</body></html>\n`
}

function build(out){
  const fromSource=relative(source,out)
  if(!fromSource||!isAbsolute(fromSource)&&!fromSource.startsWith('..'))throw Error('Use a separate empty directory outside apps/public-web')
  mkdirSync(out,{recursive:true})
  for(const site of products){
    const folder=join(out,site.host)
    mkdirSync(folder)
    mkdirSync(join(folder,'guide'))
    for(const file of ['site.js','site.css'])copyFileSync(join(source,file),join(folder,file))
    for(const file of ['geist.woff2','Geist-OFL.txt'])copyFileSync(join(type,file),join(folder,file))
    for(const file of ['tlv-512.png',...new Set(products.map(item=>item.mark+'.svg'))])copyFileSync(join(brand,file),join(folder,file))
    const url='https://'+site.host+'/'
    const write=(name,data)=>writeFileSync(join(folder,name),data,{flag:'wx'})
    write('layers.svg',stack(readFileSync(join(brand,site.mark+'.svg'),'utf8'),site.label))
    write('index.html',render(site))
    write('guide/index.html',render(site,true))
    write('robots.txt',`User-agent: *\nAllow: /\nSitemap: ${url}sitemap.xml\n`)
    write('sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${url}</loc></url>
  <url><loc>${url}guide/</loc></url>
</urlset>\n`)
  }
}
if(process.argv.length!==3)throw Error('Usage: node apps/public-web/build.mjs <empty-output-directory>')
build(resolve(process.argv[2]))
