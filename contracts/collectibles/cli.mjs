import {openSync,fstatSync,closeSync,readSync} from 'node:fs';
import {compileCollectible,planCollectibleDeployment} from './compile.mjs';

function load(file) {
  const fd = openSync(file,'r');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size>16384) throw new Error('A bounded regular JSON file is required.');
    const bytes = Buffer.alloc(stat.size+1);
    const length = readSync(fd,bytes,0,bytes.length,null);
    if (length!==stat.size) throw new Error('Request file size changed.');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length)));
  } finally { closeSync(fd); }
}

try {
  const [action,trustedGenesis,file,...rest] = process.argv.slice(2);
  let output;
  if (action==='artifact' && trustedGenesis===undefined) output=compileCollectible();
  else if (action==='plan' && trustedGenesis && file && !rest.length) output=planCollectibleDeployment(load(file),trustedGenesis);
  else throw new Error('Usage: node contracts/collectibles/cli.mjs artifact | plan TRUSTED_GENESIS REQUEST.json');
  console.log(JSON.stringify(output,null,2));
} catch(err) {
  console.error(err instanceof SyntaxError ? 'Invalid request JSON.' : err.message);
  process.exitCode=2;
}
