import {closeSync, constants, fstatSync, openSync, readSync} from 'node:fs';
import {reviewAsset} from './review.mjs';

function readJson(path) {
  // Nonblocking open also prevents named pipes from stalling the CLI.
  const fd = openSync(path,constants.O_RDONLY|constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 32768) throw new Error('Expected a regular JSON file no larger than 32 KiB.');
    const buffer = Buffer.alloc(info.size + 1);
    let total = 0;
    while (total < buffer.length) {
      const count = readSync(fd,buffer,total,buffer.length-total,null);
      if (!count) break;
      total += count;
    }
    if (total !== info.size) throw new Error('Input size changed during reading.');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,total)));
  } finally { closeSync(fd); }
}

try {
  const [action,proposal,retained,evidence,...extra] = process.argv.slice(2);
  if (action !== 'review' || !proposal || !retained || !evidence || extra.length) {
    throw new Error('Usage: node contracts/shielded-policy/cli.mjs review PROPOSAL.json RETAINED_POLICY.json EVIDENCE.json');
  }
  const result = reviewAsset(readJson(proposal),readJson(retained),readJson(evidence));
  console.log(JSON.stringify(result,null,2));
  if (!result.referencesComplete) process.exitCode = 3;
} catch (error) {
  console.error(error instanceof SyntaxError ? 'Malformed input JSON.' : error.message);
  process.exitCode = 2;
}
