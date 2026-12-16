import {openSync,fstatSync,readSync,closeSync} from 'node:fs';
import {planDeployment} from './plan.mjs';

function read(path) {
  const fd = openSync(path,'r');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 16_384) throw new Error('A bounded regular JSON file is required.');
    const bytes = Buffer.alloc(stat.size+1);
    const read = readSync(fd,bytes,0,bytes.length,null);
    if (read !== stat.size) throw new Error('Request file size changed.');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,read)));
  } finally { closeSync(fd); }
}

try {
  const [command,genesis,file,...rest] = process.argv.slice(2);
  if (command !== 'plan' || !genesis || !file || rest.length) {
    throw new Error('Usage: node contracts/asset-templates/cli.mjs plan TRUSTED_GENESIS REQUEST.json');
  }
  console.log(JSON.stringify(planDeployment(read(file),genesis),null,2));
} catch (err) {
  console.error(err instanceof SyntaxError ? 'Invalid request JSON.' : err.message);
  process.exitCode = 2;
}
