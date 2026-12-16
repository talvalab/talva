const paths={
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  split:'M12 21v-5c0-5 6-4 6-9V3m-4 4 4-4 4 4M12 16c0-5-6-4-6-9V3M2 7l4-4 4 4',
  calc:'M7 2.5h10a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 19V5A2.5 2.5 0 0 1 7 2.5ZM8 7h8M8 11h.2m3.8 0h.2m3.8 0h.2M8 14.5h.2m3.8 0h.2m3.8 0V18M8 18h.2m3.8 0h.2',
  sun:'M16.2 12a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19',
  moon:'M20.5 14.7A9 9 0 0 1 9.3 3.5a9.1 9.1 0 1 0 11.2 11.2Z',
  box:'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
  down:'m6 9 6 6 6-6',
  eye:'M1.8 12Q12-4.5 22.2 12 12 28.5 1.8 12Zm13.2 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hidden:'M3 3l18 18M9 5.5q7.2-2 13 6.5-1.5 2.8-3.6 4.3M5.6 7.7Q3.5 9 2 12q6 9 14 6M10 10a3 3 0 0 0 4 4',
  shield:'M12 2q5 3 8 3v6q0 7-8 11-8-4-8-11V5q3 0 8-3ZM8.5 11.5l2.5 2.6 4.8-5',
  edit:'M14.5 5.5l4 4M4 20l4.4-.8L21 6.5a1.4 1.4 0 0 0 0-2l-1.5-1.6a1.4 1.4 0 0 0-2 0L4.8 15.6ZM13 20h8',
  route:'M8 4H5a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm11 9h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2ZM6.5 14.5v2H10M14 7h3.5v2',
  right:'M4 12h16m-6-6 6 6-6 6',
  reset:'M3 4v6h6M3.6 10a8.5 8.5 0 1 1 1.8 7.2',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.35',
  database:'M4 6c0-4.8 16-4.8 16 0S4 10.8 4 6Zm0 0v12c0 4.8 16 4.8 16 0V6M4 12c0 4.8 16 4.8 16 0',
  x:'M6 6l12 12M6 18 18 6',
  chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  wallet:'M20 10V8a2 2 0 0 0-2-2H5a2 2 0 0 1 0-4h11v4M3 4v14a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-2M21 10h-5a3 3 0 0 0 0 6h5zM16.5 13h.1',
  layers:'m12 2 10 5.5L12 13 2 7.5ZM2 12l10 5.5L22 12M2 16.5 12 22l10-5.5',
  vault:'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm9 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-3-3V6m0 9v3m3-6h3M9 12H6',
  users:'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2.5 20v-1a4 4 0 0 1 4-4h7a4 4 0 0 1 4 4v1m.25-16a4 4 0 0 1 0 8m1.5 3.5q2.5 1 2.5 4.5',
  download:'M12 3v12M7 10l5 5 5-5M3 16v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3'
}
function icon(id){
  return '<i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="'+paths[id]+'"/></svg></i>'
}
function drawMesh(canvas){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height
  // A fan of pinpoints around the token. Deterministic so printouts match.
  for(let row=0;row<48;row++){
    const k=row/47
    ctx.beginPath()
    for(let j=0;j<=205;j++){
      const t=j/205
      const x=t*w+Math.sin(k*4+t*8)*10+k*32-16
      const y=h*(.77-.44*t+.17*Math.sin(t*8.6-1.25+k*1.5)+.13*Math.cos(t*5.4+.25-k*1.34)+(k-.4)*(.28+.28*Math.sin(t*8.3-.2)))
      const r=(.82+1.15*k)*(.84+.30*Math.cos(t*13-.4))
      ctx.moveTo(x+r,y)
      ctx.arc(x,y,r,0,Math.PI*2)
    }
    ctx.fillStyle='rgba(255,'+Math.floor(85+k*65)+',20,'+(.20+.62*Math.sin(k*Math.PI))+')'
    ctx.fill()
  }
}
function drawRing(el,parts,title,label){
  let start=0
  const strokes=parts.map((part,i)=>{
    const width=Math.min(part,100-start),gap=part===100?0:Math.min(width*.18,.86)
    const mark=width>0?'<circle r="43" cx="50" cy="50" pathLength="100" stroke="var(--route'+i+')" stroke-dasharray="'+(width-gap)+' 100" stroke-dashoffset="-'+(start+gap/2)+'"/>':''
    start+=width
    return mark
  })
  el.innerHTML='<svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke-width="13.3"><circle cx="50" cy="50" r="43" stroke="var(--edge)"/>'+strokes.join('')+'</svg><div><strong>'+title+'</strong><small>'+label+'</small></div>'
}
