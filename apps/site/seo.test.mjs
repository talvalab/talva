import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {previews} from '../../scripts/site_preview_seo.mjs'
import {sites} from './sites.mjs'

const pages=previews()

test('all eight product roots have distinct, stable private previews',()=>{
  assert.equal(pages.length,8)
  assert.deepEqual(previews(),pages)
  assert.equal(new Set(pages.map(p=>p.url)).size,8)
  for(const tag of [/<title>([^<]+)<\/title>/, /<meta name="description" content="([^"]+)">/, /<h1>([^<]+)<\/h1>/]){
    const fields=pages.map(p=>tag.exec(p.html)[1])
    assert.equal(new Set(fields).size,8)
  }
})

for(const {key,url,html,robots,sitemap} of pages){
  test(key+' static metadata, schema and private crawler policy agree',()=>{
    assert.equal(url,'https://'+sites[key].domain+'/')
    const header=html.split('<head>')[1].split('</head>')[0]
    const single=rule=>{
      const matches=Array.from(header.matchAll(rule))
      assert.equal(matches.length,1)
      return matches[0][1]
    }
    assert.equal(single(/<meta name="robots" content="([^"]+)">/g),'noindex,nofollow')
    const title=single(/<title>([^<]+)<\/title>/g)
    const description=single(/<meta name="description" content="([^"]+)">/g)
    assert(title.includes('Talva') && title.length<=68)
    assert(description.length>=90 && description.length<=180)
    assert.equal(single(/<link rel="canonical" href="([^"]+)">/g),url)
    assert.equal(single(/<meta property="og:url" content="([^"]+)">/g),url)
    assert.equal(single(/<meta property="og:title" content="([^"]+)">/g),title)
    assert.equal(single(/<meta property="og:description" content="([^"]+)">/g),description)
    const json=JSON.parse(single(/<script type="application\/ld\+json">([^<]+)<\/script>/g))
    assert.deepEqual(json,{'@context':'https://schema.org','@type':'WebPage',inLanguage:'en',name:title,description,url})
    assert(html.includes('<p class="lead">'+description+'</p>'))
    assert(html.includes('Proposed address only. Domain control is unverified.'))
    assert(html.includes("default-src 'none'"))
    assert.equal((html.match(/<script\b/g)??[]).length,1)
    assert.doesNotMatch(html,/\bsrc=|<a\b|<form\b|<iframe\b|<base\b|url\(|http-equiv="refresh"|127\.0\.0\.1/i)
    assert.equal(robots,'User-agent: *\nDisallow: /\n')
    assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]),[url])
    assert.doesNotMatch(sitemap,/<lastmod>|<priority>|<changefreq>|#|localhost|127\.0\.0\.1/)
  })
}

test('exporter rejects arbitrary destinations and publication flags',()=>{
  const script=resolve(import.meta.dirname,'../../scripts/site_preview_seo.mjs')
  for(const args of [[],['--publish'],['--preview','--index'],['--preview','../../']]){
    const child=spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:5000})
    assert.equal(child.status,2)
    assert.equal(child.stdout,'')
  }
})

test('active HTML sources remain local and excluded from indexing',async()=>{
  for(const file of ['index.html','../explorer/index.html','../market/index.html','talva-pass/index.html','asset-studio/index.html']){
    const html=await readFile(resolve(import.meta.dirname,file),'utf8')
    assert.match(html,/<meta name="robots" content="noindex,nofollow">/)
    assert.doesNotMatch(html,/<link rel="canonical"/)
  }
})
