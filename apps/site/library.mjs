import {siteLink} from '/sites.mjs'
import {guides} from '/guides.mjs'
import {a,E,icon,t,pill} from '/ui.mjs'

const keys=Object.keys(guides)
const categories={
 'First steps':['site','devnet','windows','chrome'],
 'Build and integrate':['sdk','asset','checkout','sponsor','vault'],
 'Operate a node':['indexer','privateOps']
}
const related={
 network:['devnet','indexer'],wallet:['windows','chrome'],developers:['site','devnet','sdk','asset','indexer','vault'],
 staking:['devnet','sdk'],issuers:['asset','sponsor'],pay:['checkout','sponsor'],security:['privateOps','vault'],
 governance:['privateOps','devnet'],economics:['checkout','sponsor'],status:['site','indexer'],ecosystem:keys
}
export const mark=key=>'<img class="symbol" src="/brand/'+key+'.svg" alt="" width="42" height="42">'
const guideURL=k=>'/#docs/'+k
function cards(list){
 return '<div class="grid">'+list.map(key=>{
   const g=guides[key]
   return a(guideURL(key),mark(g.mark)+icon('arrow',20)+'<h3>'+g.title+'</h3><p>'+g.lead+'</p>','tile guide')
 }).join('')+'</div>'
}
export function links(key){
 if(!related[key]) return ''
 return '<section class="section shelf"><div class="line"><h2>'+t(key==='wallet'?'install':'related')+'</h2>'+pill('/#docs','allGuides')+'</div>'+cards(related[key])+'</section>'
}
function index(){
 const groups=Object.entries(categories).map(([label,list])=>{
   const items=list.map(key=>{
     const g=guides[key]
     return `<a data-guide="${key}" class="guide" href="${siteLink(guideURL(key))}">${mark(g.mark)}
       <h3>${g.title}</h3><p>${g.lead}</p>${icon('arrow',20)}</a>`
   }).join('')
   return `<section class="chapter"><h2>${label}</h2><div>${items}</div></section>`
 }).join('')
 return `<section class="section library"><div class="library-head"><div><div class="eyebrow">${t('devnet')} / ${keys.length} guides</div>
   <h1>${t('library')}</h1><p class="lead">${t('reader')}</p></div>
   <label class="search">${icon('search')}<input id="findGuide" type="search" aria-label="${t('findGuide')}" placeholder="${t('findGuide')}"></label></div>
   <p id="noGuides" role="status"></p>${groups}</section>`
}
export function library(key){
 if(!Object.hasOwn(guides,key)) return index()
 const g=guides[key]
 const nav=Object.entries(categories).map(([label,list])=>'<span class="label">'+label+'</span>'+list.map(k=>
   '<a href="'+siteLink(guideURL(k))+'"'+(k===key?' aria-current="page"':'')+'>'+guides[k].title+'</a>').join('')).join('')
 return `<section class="manual"><aside>${a('/#docs',t('allGuides'),'link')}<nav aria-label="${t('docs')}">${nav}</nav></aside>
 <article><div class="line"><div class="eyebrow">${t('devnet')} / Guide ${String(keys.indexOf(key)+1).padStart(2,'0')}</div>${mark(g.mark)}</div>
 <h1>${g.title}</h1><p class="lead">${g.lead}</p>
 <h2>${t('setup')}</h2><p>${g.setup}</p>
 <h2>${t('steps')}</h2><div class="command"><div class="line"><span class="label">${key==='windows'?'PowerShell':'Terminal'}</span>
 <button id="copyCode" aria-live="polite">Copy commands</button></div><pre><code>${E(g.command)}</code></pre></div>
 <section class="verify"><h2>${t('check')}</h2><p>${g.check}</p></section>
 <div class="actions">${pill(g.link==='scan'?'/explorer/':'/#'+g.link,g.link,true)}${pill('/#docs','allGuides')}</div>
 <p class="footnote">${t('reference')} · Source on GitHub<br>${a('https://github.com/talvalab/talva/blob/main/'+g.file,g.file,'link')}</p></article></section>`
}
export function searchGuides(){
 const copy=document.querySelector('#copyCode')
 if(copy)copy.onclick=async()=>{
   const text=document.querySelector('.command code').textContent
   try{await navigator.clipboard.writeText(text);copy.textContent='Copied'}
   catch{copy.textContent='Select code to copy'}
   setTimeout(()=>{copy.textContent='Copy commands'},2500)
 }
 const input=document.querySelector('#findGuide')
 if(!input)return
 input.oninput=()=>{
   const term=input.value.trim().toLowerCase()
   let matches=0
   document.querySelectorAll('[data-guide]').forEach(item=>{
     const key=item.dataset.guide
     item.hidden=![key,...Object.values(guides[key])].join(' ').toLowerCase().includes(term)
     if(!item.hidden)matches++
   })
   document.querySelectorAll('.chapter').forEach(group=>group.hidden=!group.querySelector('.guide:not([hidden])'))
   document.querySelector('#noGuides').textContent=matches?'':t('noneFound')
 }
}
