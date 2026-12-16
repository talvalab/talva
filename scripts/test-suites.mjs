// Read structured test events instead of trusting a runner's exit code or formatted output.
import {run} from 'node:test'
import {resolve,relative,sep} from 'node:path'
import {statSync} from 'node:fs'

const files=process.argv.slice(2).map(p=>resolve(p))
if(!files.length||new Set(files).size!==files.length) throw Error('Expected a nonempty set of distinct test files')
const results=new Map()
for (const file of files) {
  if(!statSync(file).isFile())throw Error('Missing test file '+file)
  results.set(file,0)
}
let failed=false
// Empty files can emit an implicit pass named after the file. It is not an assertion.
for await(const {type,data} of run({files,concurrency:4})) {
  if(type==='test:fail'||(type==='test:pass'&&(data.skip||data.todo))){
    console.error(data.file,data.name,data.details?.error||'Skipped or pending test')
    failed=true
  } else if(type==='test:pass'&&data.details?.type==='test'&&data.file){
    const file=resolve(data.file)
    if(!results.has(file)||resolve(data.name)===file)continue
    results.set(file,results.get(file)+1)
  } else if(type==='test:summary'&&!data.success){
    failed=true
  }
}
const passed={}
for(const [file,count] of results) {
  const path=relative(process.cwd(),file).split(sep).join('/')
  if(!count){console.error('No explicit tests ran in '+path);failed=true}
  passed[path]=count
}
if(failed)process.exitCode=1
else console.log(JSON.stringify(passed))
