import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import solc from 'solc';

const name = 'TalvaPass.sol';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
let cached;
export function compileTalvaPass() {
  if (cached) return cached;
  const source = readFileSync(new URL(name, import.meta.url), 'utf8');
  const result = JSON.parse(solc.compile(JSON.stringify({
    language:'Solidity', sources:{[name]:{content:source}},
    settings:{optimizer:{enabled:true,runs:200},evmVersion:'shanghai',metadata:{bytecodeHash:'none'},
      outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences']}}},
  })));
  const errors = result.errors?.filter(e=>e.severity==='error')??[];
  if (errors.length) throw new Error(errors.map(e=>e.formattedMessage).join('\n'));
  const {abi,evm}=result.contracts[name].TalvaPass;
  const [refs,...others]=Object.values(evm.deployedBytecode.immutableReferences);
  if (!refs?.length || others.length || refs.some(r=>r.length!==32)) {
    throw new Error('Unexpected issuer immutable layout');
  }
  const issuerOffsets=Object.freeze(refs.map(ref=>ref.start));
  cached=Object.freeze({id:'talva-pass',devnetOnly:true,chainId:771811,compiler:solc.version(),
    sourceHash:sha256(source),initCodeHash:sha256(Buffer.from(evm.bytecode.object,'hex')),
    abi,bytecode:evm.bytecode.object,runtimeTemplate:evm.deployedBytecode.object,issuerOffsets});
  return cached;
}
// Pin the exact deployed runtime, not the placeholder runtime or a claimed label.
export function expectedTalvaPassRuntime(issuer) {
  if (typeof issuer!=='string' || !/^0x[0-9a-f]{40}$/i.test(issuer) || /^0x0+$/i.test(issuer)) {
    throw new Error('Expected a nonzero TALVA issuer handle');
  }
  const {runtimeTemplate,issuerOffsets}=compileTalvaPass();
  const bytes=Buffer.from(runtimeTemplate,'hex'), word=Buffer.from(issuer.slice(2).padStart(64,'0'),'hex');
  for(const offset of issuerOffsets){
    if (offset<0 || offset+32>bytes.length || bytes.subarray(offset,offset+32).some(n=>n!==0)) {
      throw new Error('Invalid issuer immutable offset');
    }
    word.copy(bytes,offset);
  }
  return '0x'+bytes.toString('hex');
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  if(process.argv.length!==2){
    process.stderr.write('Usage: node contracts/talva-pass/compile.mjs\n');process.exitCode=2;
  } else console.log(JSON.stringify(compileTalvaPass(),null,2));
}
