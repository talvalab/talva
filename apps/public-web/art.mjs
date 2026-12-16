// All paths are local. The angled lines use the same projection as the stack.
const diamond='M-201 -9 -18 -104Q0 -113 18 -104L201 -9Q219 0 201 9L18 104Q0 113 -18 104L-201 9Q-219 0 -201 -9Z'
const side='M-210 0Q-210 5 -201 9L-18 104Q0 113 18 104L201 9Q210 5 210 0V23Q210 28 201 32L18 127Q0 136 -18 127L-201 32Q-210 28 -210 23Z'
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const gradient=(id,colors,attr='')=>`<linearGradient id="${id}" ${attr}>${colors.split(' ').map(stop=>{
  const [offset,color,opacity=1]=stop.split(':')
  return `<stop offset="${offset}%" stop-color="#${color}" stop-opacity="${opacity}"/>`
}).join('')}</linearGradient>`

export function stack(icon){
  const logo=icon.slice(icon.indexOf('<g '),icon.lastIndexOf('</svg>')).replace(/#FF7300/g,'url(#tangerine)')
  const layer=(y,hot=false,top=false)=>`<g transform="translate(0 ${y})">
    <path d="${side}" fill="url(#${hot?'ember':'edge'})" stroke="${hot?'#ff791e':'url(#silk)'}"/>
    ${repeat(6,i=>`<path d="${side.split('V')[0]}" transform="translate(0 ${4*i+2})" fill="none" stroke="url(#silk)" stroke-opacity=".32" stroke-width=".6"/>`)}
    <path d="${diamond}" fill="url(#${hot?'heat':'glass'})" stroke="url(#silk)" stroke-width="1.6"/>
    <path d="${diamond}" transform="scale(.96)" fill="none" stroke="url(#silk)" opacity=".48"/>
    ${hot?'<path d="'+diamond+'" fill="url(#fire)"/>':''}
    ${top? `<g transform="matrix(1 -.52 1 .52 0 0)">
      <rect x="-98" y="-98" width="196" height="196" rx="9" opacity=".18" fill="url(#dots)"/>
      ${repeat(4,i=>`<path d="M-71 -84H-80Q-84 -84 -84 -80V-71" transform="rotate(${90*i})" fill="none" stroke="#fff" stroke-opacity=".48"/>`)}
      <g transform="scale(1.83) translate(-30 -30)">${logo}</g>
    </g>`:`<path d="${diamond}" fill="none" transform="scale(.9)" stroke="#ff7100" stroke-width="1.3" opacity=".8"/>`}
    ${repeat(12,i=>`<path d="M${112+i*5} ${69-i*2.6}v7" stroke="${hot?'#661d00':'#fff'}" opacity=".58" stroke-width="1.65"/>`)}
    ${repeat(4,i=>`<circle cx="${-163+i*10}" cy="${41+i*5.2}" r="2.1" fill="${hot?'#fff':'#ff7300'}"/>`)}
  </g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="740" height="610" viewBox="-370 -305 740 610">
    <defs>
      <radialGradient id="fade"><stop offset=".42" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
      <radialGradient id="fire"><stop stop-color="#ff4100"/><stop offset=".72" stop-color="#ff7000" stop-opacity=".58"/><stop offset="1" stop-color="#ff8720" stop-opacity="0"/></radialGradient>
      <pattern id="dots" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".84" fill="#fff"/></pattern>
      <mask id="fall"><rect x="-370" y="-305" width="740" height="610" fill="url(#fade)"/></mask>
      ${gradient('glass','0:131313 23:333333 32:424242 52:232323 76:0e0e0e 100:343434','x2=".7" y2="1"')}
      ${gradient('edge','0:171717 1:777777 3:292929 9:151515 29:4a4a4a 38:202020 47:101010 49:d6d6d6 50:494949 52:171717 81:090909 95:606060 99:303030 100:999999')}
      ${gradient('ember','0:ff9b00 3:ffdf8c 9:fb3000 41:a31f00 49:ff5400 50:ffdf8c 52:f66000 74:ac1e00 98:ff7300 100:fff3aa')}
      ${gradient('silk','0:ffffff 7:aaaaaa 24:ffffff 32:ffffff:.18 48:fff0cd 76:ffffff:.25 98:ffffff 100:aaaaaa')}
      ${gradient('heat','0:ffc24b 5:ff8f00 43:fe2300 67:ff6700 97:ff8600 100:ffe99e')}
      ${gradient('tangerine','0:ff8a14 65:ff6500 100:ff4000','x2=".7" y2="1"')}
    </defs>
    <g mask="url(#fall)" fill="none" stroke="#848484" stroke-width=".8" stroke-opacity=".55">
      ${repeat(2,i=>`<g transform="scale(${i?-1:1} 1)">${repeat(23,j=>`<path d="M-370 ${j*34-567} l740 385"/>`)}</g>`)}
    </g>
    <g stroke="#959595" fill="none" stroke-dasharray="2 6">
      <path d="M-210 -198v359M210 -198v359M0 -290v580"/>
    </g>
    ${repeat(2,i=>`<g transform="scale(${i?-1:1} 1)">
      <path d="M299 -103V75L167 143M255 -79V-137L125 -205" fill="none" stroke="#999" opacity=".56"/>
      <circle cx="299" cy="-103" r="4" fill="#ff7300"/><circle cx="299" cy="-103" r="10" stroke="#ff7300" fill="none" opacity=".56"/>
      <circle cx="125" cy="-205" r="2" fill="#ff7300"/>
      <path d="M280 150h10m-5 -5v10M-267 -170h10m-5 -5v10" stroke="#999"/>
    </g>`)}
    <ellipse cy="132" rx="270" ry="127" fill="url(#fire)" opacity=".22"/>
    ${layer(105)}
    <ellipse cy="36" rx="291" ry="119" fill="url(#fire)" opacity=".8"/>
    ${layer(-9,true)}
    <ellipse cy="-59" rx="250" ry="119" fill="url(#fire)" opacity=".5"/>
    ${layer(-121,false,true)}
  </svg>`
}
