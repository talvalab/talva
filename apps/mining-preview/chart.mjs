// All chart coordinates are based on public proof nonces in each recorded round.
let intervalMode=false
const number=n=>n.toLocaleString('en-US')
const workerName=i=>'Worker 0'+(i+1)
const palette=['#ff7300','var(--route1)','var(--route3)']
function drawChart(){
  const box=$('chart')
  if(!box.clientWidth||!verified)return
  const w=box.clientWidth,h=box.clientHeight,mobile=w<460
  const sets=sample.round.proofs
  const span=intervalMode?500:150,points=sample.attempts/span
  const bins=sets.map(row=>Array.from({length:points+1},(_,i)=>
    row.filter(n=>n<span*i&&(!intervalMode||n>=span*(i-1))).length))
  const highest=intervalMode?Math.ceil(Math.max(...bins.flat())/4)*4:40
  const x=i=>26+i*(w-50)/points, y=v=>h-24-v*(h-33)/highest
  const color=i=>palette[(i-selected+3)%3]
  let s='<svg aria-hidden="true" viewBox="0 0 '+w+' '+h+'"><defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#ff7300" stop-opacity=".32"/><stop offset="1" stop-color="#ff7300" stop-opacity=".012"/></linearGradient></defs>'
  const label=(a,b,value,anchor='middle')=>'<text fill="var(--weak)" font-size="'+(mobile?10:11)+'" x="'+a+'" y="'+b+'" text-anchor="'+anchor+'">'+value+'</text>'
  for(let i=0;i<=4;i++){
    const v=i*highest/4,pos=y(v)
    s+='<path d="M26 '+pos+'H'+(w-24)+'" stroke="var(--edge)" stroke-dasharray="3 4"/>'+label(14,pos+3,v,'end')
  }
  const tickCount=mobile?3:5
  for(let i=0;i<=tickCount;i++)s+=label(x(points*i/tickCount),h-1,number(sample.attempts*i/tickCount))
  function curve(row){
    let line='M'+x(0)+' '+y(row[0])
    for(let i=1;i<=points;i++){
      const mid=(x(i-1)+x(i))/2
      line+=' C'+mid+' '+y(row[i-1])+' '+mid+' '+y(row[i])+' '+x(i)+' '+y(row[i])
    }
    return line
  }
  const lines=bins.map(curve)
  s+='<path fill="url(#area)" d="'+lines[selected]+' L'+x(points)+' '+y(0)+' H'+x(0)+' Z"/>'
  for(const i of [(selected+2)%3,(selected+1)%3,selected]){
    const active=selected===i
    s+='<path fill="none" d="'+lines[i]+'" stroke="'+color(i)+'" stroke-width="'+(active?2.7:1.65)+'" opacity="'+(active?1:.85)+'"/>'
    s+='<circle cx="'+x(points)+'" cy="'+y(bins[i][points])+'" r="'+(active?4:3)+'" fill="'+color(i)+'" stroke="var(--panel)" stroke-width="1.3"/>'
  }
  box.innerHTML=s+'<line id="cursor" visibility="hidden" y1="6" y2="'+y(0)+'" stroke="var(--weak)" stroke-dasharray="3 3"/></svg><div id="tooltip" class="tip" hidden></div>'
  $('chartMeta').innerHTML=bins.map((_,i)=>'<span>'+dot(color(i))+workerName(i)+'</span>').join('')
  document.querySelector('.chartAxis span').textContent=intervalMode?'Accepted shares per 500 attempts':'Hash attempts per worker'
  const tip=$('tooltip'),cursor=$('cursor')
  let idx=points
  function move(i){
    idx=Math.max(intervalMode?1:0,Math.min(points,i))
    tip.hidden=false
    tip.innerHTML='<b>'+number(idx*span)+' attempts</b>'+bins.map((v,j)=>line(workerName(j),v[idx],color(j))).join('')
    tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x(idx)+(idx>points*.5?-tip.offsetWidth-9:9)))+'px'
    tip.style.top='4px'
    cursor.setAttribute('x1',x(idx));cursor.setAttribute('x2',x(idx));cursor.setAttribute('visibility','visible')
  }
  const hide=()=>{tip.hidden=true;cursor.setAttribute('visibility','hidden')}
  box.onpointermove=e=>move(Math.round((e.clientX-box.getBoundingClientRect().left-26)/((w-50)/points)))
  box.onpointerleave=box.onblur=hide
  box.onkeydown=e=>{
    if(e.key==='Escape')hide()
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(idx+(e.key==='ArrowRight'?1:-1))}
  }
}
