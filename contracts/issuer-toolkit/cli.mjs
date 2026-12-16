import { openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { planDeployment, checkToken, previewMint } from './plan.mjs';

const MAX_INPUT_BYTES = 262144;
function read(path) {
  if (!path) throw Error('missing JSON path');
  const fd = openSync(path,'r');
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > MAX_INPUT_BYTES) throw Error('bounded regular JSON file required');
    const bytes = Buffer.alloc(st.size + 1);
    const count = readSync(fd,bytes,0,bytes.length,null);
    if (count !== st.size) throw Error('input size changed while reading');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,count)));
  } finally { closeSync(fd); }
}

try {
  const [command,genesis,...paths] = process.argv.slice(2);
  let output;
  if (command === 'plan' && paths.length === 1) {
    output = planDeployment(read(paths[0]),genesis);
  } else if (command === 'check' && paths.length === 2) {
    const {checked} = checkToken(read(paths[0]),read(paths[1]),genesis);
    output = {state:'identity-match', assurance:'matches-supplied-trusted-node-snapshot-only',
      independentFinalityProof:false, network:checked.network,chainId:checked.chainId,genesis:checked.genesis,
      token:checked.token,runtimeSha256:checked.runtimeSha256,metadata:checked.metadata};
  } else if (command === 'mint-preview' && paths.length === 3) {
    output = previewMint(read(paths[0]),read(paths[1]),read(paths[2]),genesis);
  } else {
    throw Error('usage: cli.mjs plan GENESIS REQUEST.json | check GENESIS PLAN.json SNAPSHOT.json | mint-preview GENESIS PLAN.json SNAPSHOT.json MINT.json');
  }
  console.log(JSON.stringify(output,null,2));
} catch (err) {
  console.error(err instanceof SyntaxError ? 'invalid input JSON' : err.message);
  process.exitCode = 2;
}
