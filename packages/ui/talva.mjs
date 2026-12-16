import {siteLink} from '/sites.mjs'
import {messages,pages} from '/copy.mjs'
export function read(key){try{return localStorage.getItem('talva.ui.'+key)}catch{return null}}
function save(key,value){try{localStorage.setItem('talva.ui.'+key,value)}catch{}}
export const lang='en'
export const local=value=>Array.isArray(value)?value[0]:value
export const t=key=>messages[key]??pages[key]?.[0]??key
export const E=value=>String(value??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const a=(url,label,classes='')=>'<a class="'+classes+'" href="'+siteLink(url)+'">'+label+'</a>'
export const pill=(url,key,solid=false)=>a(url,t(key)+icon('arrow'),solid?'pill solid':'pill')
export function icon(key,size=18){
 const paths={
  arrow:'M5 12h14m-6-6 6 6-6 6',out:'M5 19 19 5M6 5h13v13',menu:'M3 8h18M3 16h18',close:'M5 5l14 14M19 5 5 19',sun:'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2',moon:'M20 16A10 10 0 0 1 8 4a9 9 0 1 0 12 12Z',
  search:'M18 10a8 8 0 1 0-16 0 8 8 0 1 0 16 0M16 16l6 6'
 }
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>'
}
export const home=a('/','<img data-light="/brand/talva-lockup.svg" data-dark="/brand/talva-lockup-inverse.svg" alt="TALVA" height="36" width="128">','brand')
export function syncThemeImages(){
 const theme=document.documentElement.dataset.theme
 for(const image of document.querySelectorAll('img[data-light][data-dark]')) image.src=image.dataset[theme]
}
const path=key=>key==='scan'?'/explorer/':key==='market'?'/market/':key==='home'?'/':'/#'+key
const nav=keys=>keys.map(k=>a(path(k),t(k))).join('')
export function shell(html,page){
 const theme=read('theme')??(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')
 document.documentElement.lang=lang
 document.documentElement.dataset.theme=theme==='dark'?'dark':'light'
 document.title=(page==='home'?'Talva Network':t(page))+' · TALVA'
 const sitemap=nav(['home','docs',...Object.keys(pages),'market','scan'])
 const app=document.getElementById('app')
 app.innerHTML='<a class="skip" href="#content">'+t('skip')+'</a><header class="top"><div class="wrap"><div class="bar">'+home+
 '<nav class="links" aria-label="'+t('nav')+'">'+nav(['docs','wallet','network','ecosystem','market'])+'</nav>'+
 '<div class="tools">'+pill('/explorer/','scan',page!=='scan')+
 '<button class="tool" id="theme" aria-label="'+t('theme')+'">'+icon(theme==='light'?'moon':'sun')+'</button>'+
 '<button class="tool" id="toggle" aria-expanded="false" aria-controls="sitemap" aria-label="'+t('menu')+'">'+icon('menu')+'</button></div></div>'+
 '<nav class="menu" aria-label="'+t('menu')+'" id="sitemap" hidden>'+sitemap+'</nav></div></header>'+
 '<main id="content" tabindex="-1" class="wrap">'+html+'</main>'+
 '<footer class="wrap"><div class="footer"><div class="line">'+home+'<span class="label">Neuronix LTD · TLV</span></div><nav aria-label="'+t('menu')+'">'+sitemap+'</nav><p>'+t('disclaimer')+'</p></div></footer>'
 syncThemeImages()
 for(const a of app.querySelectorAll('nav a'))if(a.getAttribute('href')===siteLink(path(page)))a.setAttribute('aria-current','page')
 const menu=document.querySelector('#sitemap'),toggle=document.querySelector('#toggle')
 function setMenu(on){menu.hidden=!on; toggle.setAttribute('aria-expanded',String(on));toggle.innerHTML=icon(on?'close':'menu')}
 toggle.onclick=()=>setMenu(menu.hidden)
 menu.onclick=()=>setMenu(false)
 document.onkeydown=e=>{if(e.key==='Escape'&&!menu.hidden){setMenu(false);toggle.focus()}}
 document.querySelector('.skip').onclick=e=>{e.preventDefault();document.querySelector('main').focus()}
 document.querySelector('#theme').onclick=e=>{
   const n=document.documentElement.dataset.theme==='light'?'dark':'light'
   document.documentElement.dataset.theme=n;save('theme',n);syncThemeImages()
   e.currentTarget.innerHTML=icon(n==='light'?'moon':'sun')
 }
}
export const metrics=entries=>'<dl class="metrics">'+entries.map(([key,value])=>{
 const coin=key==='coin'?'<img class="coin" src="/brand/coin.svg" width="24" height="24" alt="">':''
 return '<div><dt>'+t(key)+'</dt><dd>'+coin+E(value)+'</dd></div>'
}).join('')+'</dl>'
export const data=entries=>'<dl class="data">'+entries.filter(([,v])=>v!==undefined).map(([key,v])=>'<div><dt>'+t(key)+'</dt><dd>'+E(v)+'</dd></div>').join('')+'</dl>'
export const table=(head,rows)=>'<div class="table" tabindex="0"><table><thead><tr>'+head.map(x=>'<th scope="col">'+t(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
export async function get(path,signal){
 const r=await fetch(path,{cache:'no-store',credentials:'omit',signal})
 if(!r.ok) throw Object.assign(new Error('unavailable'),{mismatch:r.status===409})
 return r.json()
}
export async function policy(el,signal){
 try{
   const p=(await get('/policy.json',signal))[lang]
   const rows=(items,amount)=>items.map(x=>[E(x.label),E(x.bps/100)+'%',...(amount?[BigInt(x.tlv).toLocaleString(lang)+' TLV']:[])])
   el.innerHTML='<div class="stack"><p class="label">'+t('policy')+'</p><p>'+E(p.summary)+'</p><h3>'+t('allocation')+'</h3>'+
   table(['destination','portion','value'],rows(p.allocations,true))+'<h3>'+t('split')+'</h3>'+table(['destination','portion'],rows(p.fees,false))+
   '<p>'+t('policyNote')+'</p>'+data([['destination',p.company_destination],['SHA-256',p.policy_sha256]])+'</div>'
 }catch{el.textContent=t('unavailable')}
}
