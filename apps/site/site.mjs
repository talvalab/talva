import {pages} from '/copy.mjs'
import {t,local,a,pill,icon,metrics,policy,get,shell,data} from '/ui.mjs'
import {library,links,searchGuides,mark} from '/library.mjs'

// An axial braid. Parallel contours follow one continuous loop around three
// lobes. Depth sorting paints the near strands over the far strands; no ticks,
// nodes or traces represent network observations.
function figure(){
 const rad=Math.PI/180
 const sections=[]
 for(let i=0;i<168;i++){
   const a=i*360/168*rad
   const ring=142+30*Math.cos(a*3+.3)
   const wave=Math.sin(a*3+.3)
   const x=300+ring*Math.cos(a),y=246+ring*Math.sin(a)*.85+wave*38
   const tilt=(a*1.5+.42)*180/Math.PI
   const cluster=i%56
   const color=cluster>13&&cluster<27?'signal':''
   const rx=14+54*(1+Math.cos(3*a))/2
   const ry=84+2*wave
   sections.push({depth:-Math.cos(3*a),shape:
      '<ellipse class="'+color+'" transform="translate('+x.toFixed(1)+' '+y.toFixed(1)+') rotate('+tilt.toFixed(1)+')" rx="'+rx.toFixed(1)+'" ry="'+ry.toFixed(1)+'"/>'})
 }
 const contours=sections.sort((a,b)=>a.depth-b.depth).map(s=>s.shape).join('')
 return `<figure class="art" aria-hidden="true">
   <svg viewBox="0 0 600 500" fill="none" stroke="currentColor">
    <defs><pattern id="mesh" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r=".9" fill="currentColor" stroke="none"/></pattern></defs>
    <path fill="url(#mesh)" opacity=".2" stroke="none" d="M0 0h600v500H0z"/>
    <g opacity=".2"><circle cx="300" cy="250" r="229" stroke-dasharray="3 6"/>
     <path d="M300 0v500M0 250h600"/></g>
    <g class="coil">${contours}</g>
    <path d="M9 250h15m-7.5-7.5v15M576 250h15m-7.5-7.5v15M292 9h16m-8-8v16M292 491h16m-8-8v16"/>
   </svg>
   <figcaption><span>ML-DSA-65</span><span>TLV</span></figcaption>
 </figure>`
}

const products=[
 ['wallet','wallet','Prepare a transfer in Chrome. Review and sign it in the native terminal.'],
 ['pay','pay','Create a payment request with an exact amount, asset and expiry.'],
 ['market','coin','Explore the local market workspace using test assets only.'],
 ['developers','talva','Build a Web3 app on an isolated TALVA devnet.'],
 ['issuers','coin','Plan a fixed-supply token, explore issuer controls, and review bridge requirements.'],
 ['security','talva','Review signature requirements and the limits of this build.'],
 ['staking','coin','Compare voting power, commissions and unbonding rules.'],
 ['economics','scan','Follow the proposed TLV allocations and fee split.'],
 ['ecosystem','talva','Find the wallet, explorer, merchant tools and setup guides.']
]
function home(){
 return `<section class="hero"><div class="hero-copy"><div class="eyebrow">${t('eyebrow')}</div>
 <h1>Post-quantum<br><span>payments.</span></h1><p class="lead">${t('intro')}</p>
 <div class="actions">${pill('/#docs/devnet','build',true)}${pill('/#wallet','walletCta')}</div>
 <p class="description">${t('walletSource')}</p></div>${figure()}</section>
 <section id="health" aria-live="polite">${metrics([['environment',t('devnet')],['node',t('loading')],['height','—'],['coin','Talva · TLV']])}</section>
 <section class="section products"><div class="line"><h2>${t('sections')}</h2>${pill('/#docs','allGuides')}</div>
 <div class="grid">${products.map(([key,symbol,body])=>
 a(key==='market'?'/market/':'/#'+key,mark(symbol)+icon('out',22)+'<h3>'+t(key)+'</h3><p>'+body+'</p>','tile')).join('')}</div></section>
 <section class="detail section"><div><div class="eyebrow">TalvaScan</div><h2>${t('look')}</h2><p>${t('lookIntro')}</p><div class="actions">${pill('/explorer/','open',true)}</div></div>
 <figure id="preview" hidden><img data-light="/preview.png" data-dark="/preview-dark.png" alt="TalvaScan"><figcaption>${t('captured')}</figcaption></figure></section>`
}
const productMarks={wallet:'wallet',pay:'pay',economics:'coin'}
function page(k){
 const [,lead,first,second]=pages[k]
 const product=productMarks[k]?mark(productMarks[k]):''
 const extra=k==='developers'?'<pre>node apps/site/server.mjs\n\ncurl http://127.0.0.1:4173/api/status</pre>'+a('https://github.com/talvalab/talva',t('start'),'link')+'<p class="description">'+t('readme')+'</p>':''
 const dest={staking:'validators',economics:'economics',network:'blocks',governance:'transparency'}[k]
 return '<section class="sheet"><div><div class="eyebrow">'+t('devnet')+'</div><h1>'+product+t(k)+'</h1><p class="lead">'+local(lead)+'</p><div class="actions">'+
 (k==='pay'?pill('/split/','Split TLV',true)+pill('/#docs/checkout','Checkout guide'):k==='issuers'?pill('/asset-studio/','Asset Studio',true)+pill('/#docs/asset','Developer guide'):k==='wallet'?pill('/#docs/windows','Windows',true)+pill('/#docs/chrome','Chrome')+pill('/split/','Split TLV'):k==='developers'?pill('/talva-pass/','Talva Pass demo',true)+pill('/#docs','allGuides'):k==='ecosystem'?pill('/#docs','allGuides',true):pill('/explorer/'+(dest?'#'+dest:''),'open',true))+
 (k==='status'?'<button id="refresh" class="pill">'+t('retry')+'</button>':'')+'</div></div>'+
 '<div class="sections"><section><h3>'+t('target')+'</h3><p>'+local(first)+'</p>'+extra+'</section><section><h3>'+t('limits')+'</h3><p>'+local(second)+'</p></section></div></section>'+
 (k==='economics'?'<section id="policy"></section>':'')+(['status','network'].includes(k)?'<section id="health" aria-live="polite">'+t('loading')+'</section>':'')
}
let request
function render(focus=false){
 request?.abort()
 request=new AbortController()
 const signal=request.signal
 const site=document.documentElement.dataset.site
 const name=location.hash.slice(1)
 const combined=name==='docs'||name.startsWith('docs/')?'docs':Object.hasOwn(pages,name)?name:'home'
 const key=!site ? combined : site==='network' ?
   (['wallet','pay','docs'].includes(combined)?'home':combined) : site
 document.querySelector('link[rel="icon"]').href=productMarks[key]?'/brand/'+productMarks[key]+'.svg':'/mark.svg'
 const guide=site==='docs'?name:name.slice(5)
 shell(key==='home'?home():key==='docs'?library(guide):page(key)+links(key),key)
 searchGuides()
 if(focus) document.querySelector('main').focus({preventScroll:true})
 scrollTo(0,0)
 const preview=document.querySelector('#preview')
 if(preview){
   const image=preview.querySelector('img')
   image.onload=()=>preview.hidden=false
   if(image.complete&&image.naturalWidth) preview.hidden=false
 }
 const policyNode=document.querySelector('#policy')
 if(policyNode) policy(policyNode,signal)
 const health=document.querySelector('#health')
 if(!health) return
 async function refresh(){
   const button=document.querySelector('#refresh')
   if(button) button.disabled=true
   const result=await get('/api/status',signal).catch(e=>({failed:e.mismatch?'conflict':'offline'}))
   const failure=result.failed
   const app=result.app??{}
   health.dataset.state=failure??(result.catchingUp?'sync':'online')
   health.innerHTML=metrics([['environment',t('devnet')],['node',t(failure??(result.catchingUp?'stale':'online'))],['height',result.height??app.height],['coin','Talva · TLV']])+
   (key!=='home'?failure?'<p class="notice">'+t(failure==='conflict'?'conflict':'retryText')+'</p>':data([['networkID',result.network],['genesis',result.genesis??app.genesis],['version',result.version],['asOf',result.observed]])+(result.catchingUp?'<p>'+t('stale')+'</p>':''):'')
   if(button) button.disabled=false
 }
 const button=document.querySelector('#refresh')
 if(button) button.onclick=refresh
 refresh()
}
window.addEventListener('hashchange',()=>render(true))
render()
