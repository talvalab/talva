// All paths are local. The angled lines use the same projection as the stack.
const diamond='M-201 -9 -18 -104Q0 -113 18 -104L201 -9Q219 0 201 9L18 104Q0 113 -18 104L-201 9Q-219 0 -201 -9Z'
const side='M-210 0Q-210 5 -201 9L-18 104Q0 113 18 104L201 9Q210 5 210 0V23Q210 28 201 32L18 127Q0 136 -18 127L-201 32Q-210 28 -210 23Z'
const rim=side.split('V')[0]
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const gradient=(id,colors,attr='')=>`<linearGradient id="${id}" ${attr}>${colors.split(' ').map(stop=>{
  const [offset,color,opacity=1]=stop.split(':')
  return `<stop offset="${offset}%" stop-color="#${color}" stop-opacity="${opacity}"/>`
}).join('')}</linearGradient>`

// Keep the same projection and materials across the product illustrations.
const glow=(x,y,w,h,opacity)=>`<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="url(#fire)" opacity="${opacity}"/>`
const mark=(logo,x,y,size)=>`<g transform="translate(${x} ${y}) scale(${size/60}) translate(-30 -30)">${logo}</g>`
const vertical='x2="0" y2="1"'

function network({layer}){
  return `<ellipse cy="132" rx="270" ry="127" fill="url(#fire)" opacity=".22"/>
    ${layer(105)}
    <ellipse cy="36" rx="291" ry="119" fill="url(#fire)" opacity=".8"/>
    ${layer(-9,true)}
    <ellipse cy="-59" rx="250" ry="119" fill="url(#fire)" opacity=".5"/>
    ${layer(-121,false,true)}`
}

function scan({logo,layer}){
  // A block passes through the reader. The front half of the rim overlays the block.
  const block=(y,cap)=>`<g transform="translate(0 ${y})">
    <path d="M-142 0 0 74 142 0V57L0 131 -142 57Z" fill="url(#graphite)" stroke="url(#silk)"/>
    ${repeat(2,i=>`<g transform="matrix(${i?-1:1} -.52 0 1 0 74)">
      <rect width="142" height="57" fill="url(#reflection)" opacity="${i ? .64 : .32}"/>
      <path d="M6 0V55M136 0V55M11 7H131V50H11Z" stroke="#eee" stroke-opacity=".25" fill="none"/>
      <path d="M22 20H66M22 28H51M22 36H82" stroke="#ddd" stroke-opacity=".58" stroke-width="2"/>
      <path d="M99 22V35M106 22V35M113 22V35M120 22V35" stroke="#ff7300" stroke-width="3"/>
    </g>`)}
    <path d="M-142 0 0 -74 142 0 0 74Z" fill="url(#${cap?'glass':'heat'})" stroke="url(#silk)" stroke-width="1.6"/>
    ${cap?`<g transform="matrix(1 -.52 1 .52 0 0)">
      <rect x="-66" y="-66" width="132" height="132" fill="url(#dots)" fill-opacity=".22" stroke="url(#silk)" stroke-opacity=".5"/>
      ${mark(logo,0,0,120)}
    </g>`:''}
  </g>`
  return `<defs>
      ${gradient('graphite','0:424242 8:262626 45:111 49:292929 50:a1a1a1 51:141414 86:444 100:191919')}
      ${gradient('reflection','0:fff:.04 56:fff:0 84:ff7300:.18 100:ff6600:.7',vertical)}
    </defs>
    ${glow(0,142,256,103,.32)}
    ${layer(114)}
    ${glow(0,97,218,84,.62)}
    ${block(-5,false)}
    ${block(-70,false)}
    <path d="${diamond}" transform="translate(0 -79)" stroke="#ff7300" stroke-width="2" fill="url(#heat)" fill-opacity=".75"/>
    ${glow(0,-79,276,128,.72)}
    ${block(-148,true)}
    <g transform="translate(0 -79)" fill="none">
      <path d="${rim}" stroke="#ff6100" stroke-width="9" opacity=".42"/>
      <path d="${rim}" stroke="#ff7300" stroke-width="4"/>
      <path d="${rim}" stroke="#fff5d4" stroke-width="1.5"/>
    </g>
    ${repeat(2,i=>`<path transform="scale(${i?-1:1} 1)" d="M189 -116V-147L146 -169M189 -41V-10L146 12" stroke="#ff7300" stroke-width="4" fill="none"/>`)}`
}

// Upright panels in the same coordinate system. Offsets are measured on the face.
function panel(x,y,w,h,fill,details=''){
  return `<g transform="translate(${x} ${y})">
    <rect width="${w}" height="${h}" rx="20" fill="url(#${fill})" stroke="url(#silk)" stroke-width="1.5"/>
    <rect x="5" y="5" width="${w-10}" height="${h-10}" rx="15" fill="none" stroke="url(#silk)" stroke-opacity=".5"/>
    ${details}
  </g>`
}

function wallet({logo}){
  return `${glow(0,85,305,170,.38)}
    <g transform="matrix(1 -.52 0 1 0 0)">
      ${panel(-211,-138,350,216,'glass')}
      ${panel(-184,-170,311,184,'heat',`
        <path d="M20 22H49M20 30H40M254 22H290" stroke="#fff" stroke-width="3"/>
        <path d="M10 43H301V70H10Z" fill="#121212" opacity=".84"/>`)}
      ${panel(-157,-122,311,184,'glass',`
        <path d="M22 22H76M257 24H282" stroke="#aaa" stroke-width="3"/>
        ${repeat(3,i=>`<circle cx="${24+i*10}" cy="35" r="2.5" fill="#ff7300"/>`)}`)}
      <path d="M-211 -118Q-211 -84 -144 -76L-125 -45V139Q-190 136 -205 97Q-211 85 -211 61Z" fill="url(#edge)" stroke="url(#silk)"/>
      ${panel(-148,-78,350,216,'glass',`
        <rect x="13" y="13" width="324" height="190" rx="12" fill="none" stroke="#eee" stroke-dasharray="5 5" stroke-opacity=".56"/>
        <rect x="20" y="20" width="310" height="176" rx="8" fill="url(#dots)" opacity=".10"/>
        ${mark(logo,114,108,126)}
        <path d="M242 176H307" stroke="#999" stroke-width="2"/>
      `)}
      <path d="M205 -12H119A44 44 0 0 0 119 76H205Z" fill="#090909" opacity=".84"/>
      <path d="M202 -22H127A43 43 0 0 0 127 64H212V-9Z" fill="url(#glass)" stroke="url(#silk)"/>
      <path d="M212 -14H124A36 36 0 0 0 124 58H212Z" fill="url(#glass)" stroke="url(#silk)"/>
      <circle cx="124" cy="22" r="24" fill="#121212" stroke="url(#silk)"/>
      <circle cx="124" cy="22" r="18" fill="url(#tangerine)" stroke="#ffbf77"/>
      <path d="M170 10V34M176 10V34M182 10V34M188 10V34" stroke="#8f8f8f" stroke-width="2"/>
    </g>`
}

function pay({layer}){
  const route='M0 -81V-19M0 -19 -192 81M0 -19 192 81M0 -19V166'
  return `<defs>
    <g id="base">${layer(0)}</g>
    <g id="core">${layer(0,true)}</g>
    <g id="output" transform="scale(.44)">
      ${glow(0,65,316,159,.52)}
      <use href="#base" y="54"/>
      <use href="#core" y="26"/>
      <use href="#base"/>
      <g transform="matrix(1 -.52 1 .52 0 0)" fill="#fff">
        <circle cy="-31" r="28"/><path d="M-59 56V43C-59 -6 59 -6 59 43V56Z"/>
      </g>
    </g></defs>
    <g fill="none" stroke-linejoin="round" stroke-linecap="round">
      <path d="${route}" stroke="#777" stroke-width="16" opacity=".38"/>
      <path d="${route}" stroke="#181818" stroke-width="13"/>
      <path d="${route}" stroke="#ff6500" stroke-width="7"/>
      <path d="${route}" stroke="#ffc97b" stroke-width="1.5"/>
      ${repeat(3,i=>`<circle cx="${(i-1)*116}" cy="${i===1?86:41.3}" r="6" fill="#fff" stroke="#ff7300" stroke-width="4"/>`)}
    </g>
    ${glow(0,-101,196,83,.72)}
    <g transform="translate(0 -155) scale(.72)">
      <use href="#base" y="76"/>
      <use href="#core" y="38"/>
      ${layer(0,false,true)}
    </g>
    <use href="#output" x="-192" y="81"/>
    <use href="#output" x="192" y="81"/>
    <use href="#output" y="166"/>`
}

function finance({logo,layer}){
  // Stepped depth on either side of a spread. These are abstract volumes, with no quotes or scale.
  const depth=(heights,orange)=>`<g transform="scale(${orange?1:-1} 1)">
    ${heights.map((h,i)=>{
      const x=188-26*i
      return `<g transform="translate(${x} ${196-x*.52})" stroke="${orange?'#ffc170':'#ddd'}" stroke-linejoin="round">
        <path d="M0 0 -25 -13V${-h-13}L0 ${-h}Z" fill="url(#${orange?'amber':'metal'})"/>
        <g transform="matrix(1 -.52 0 1 0 0)">
          <rect y="${-h}" width="23" height="${h}" fill="url(#${orange?'offer':'bid'})"/>
          <path d="M4 -6V${6-h}M18 -6V${6-h}" stroke="#fff" stroke-opacity=".29"/>
        </g>
        <path d="M0 0 23 -12 -2 -25 -25 -13Z" transform="translate(0 -${h})" fill="${orange?'#ffb543':'#fff'}"/>
      </g>`
    }).join('')}
  </g>`
  return `<defs>
      ${gradient('offer','0:ff9b13 31:ff5c00 64:ff7300 100:9c2800',vertical)}
      ${gradient('amber','0:692000 60:bd3900 100:ff6400',vertical)}
      ${gradient('bid','0:fff 38:9c9c9c 61:d8d8d8 100:565656',vertical)}
      ${gradient('metal','0:353535 66:737373 100:202020',vertical)}
    </defs>
    ${glow(0,129,278,132,.4)}
    <g transform="translate(0 88) scale(1.12)">
      ${layer(0)}
    </g>
    ${glow(114,88,144,114,.54)}
    <path d="M0 -118V138" stroke="#999" stroke-dasharray="4 5"/>
    <ellipse cy="138" rx="13" ry="6.75" fill="#ff7300" stroke="#ffcf8a"/>
    <circle cy="-118" r="47" fill="url(#glass)" stroke="url(#silk)"/>
    ${mark(logo,0,-118,76)}
    ${depth([295,265,218,158,141,88,58],false)}
    ${depth([316,264,248,188,135,108,54],true)}`
}

function developers({logo,layer}){
  return `<g transform="translate(0 152) scale(1.12 .74)">
      ${glow(0,8,278,114,.53)}${layer(0)}
    </g>
    ${glow(0,95,254,124,.66)}
    <g transform="matrix(1 .52 0 1 0 0)">
      ${panel(-100,-208,312,213,'glass',`
        <path d="M0 41H312M235 22H290" stroke="url(#silk)"/>
        <rect x="16" y="55" width="280" height="142" fill="url(#dots)" opacity=".3"/>`)}
      ${panel(-153,-153,312,213,'heat',`
        <path d="M0 41H312M235 22H290" stroke="#fff" stroke-opacity=".68"/>`)}
      ${panel(-214,-90,312,213,'glass',`
        <path d="M1 41H311" stroke="url(#silk)" stroke-opacity=".7"/>
        ${repeat(3,i=>`<circle cx="${24+i*15}" cy="22" r="4" fill="${i?'#aaa':'#ff7300'}"/>`)}
        ${mark(logo,279,21,30)}
        <rect x="17" y="55" width="278" height="143" rx="7" fill="#0b0b0c" opacity=".52"/>
        <rect x="17" y="55" width="278" height="143" rx="7" fill="url(#dots)" opacity=".11"/>
        <path d="M44 79 79 110 44 141" stroke="#ff7300" stroke-width="13" fill="none"/>
        <path d="M94 141H139" stroke="#fff" stroke-width="11"/>
        <path d="M44 174H88M98 174H113M126 174H177" stroke="#888" stroke-width="4"/>
        <path d="M190 174H258" stroke="#ff7300" stroke-width="4"/>
      `)}
    </g>`
}

export function stack(icon,label='Network'){
  const logo=icon.slice(icon.indexOf('<g '),icon.lastIndexOf('</svg>')).replace(/#FF7300/g,'url(#tangerine)')
  const layer=(y,hot=false,top=false)=>`<g transform="translate(0 ${y})">
    <path d="${side}" fill="url(#${hot?'ember':'edge'})" stroke="${hot?'#ff791e':'url(#silk)'}"/>
    ${repeat(6,i=>`<path d="${rim}" transform="translate(0 ${4*i+2})" fill="none" stroke="url(#silk)" stroke-opacity=".32" stroke-width=".6"/>`)}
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
  const scene={Network:network,Scan:scan,Wallet:wallet,Pay:pay,Finance:finance,Developers:developers}[label]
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
    ${scene({logo,layer})}
  </svg>`
}
