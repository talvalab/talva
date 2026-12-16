#!/usr/bin/env node
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Devnet } from '../../packages/sdk/index.ts';
import { offlineBody, prepareOffline, reconcileOffline, verifyOffline } from './offline.mjs';
import { OfflineJournal } from './offline-journal.mjs';
import { disconnectedDemo, liveDemo } from './offline-demo.mjs';

const usage = [
  'Talva Pay | offline TLV | disposable devnet only',
  'node services/payments/offline-cli.mjs COMMAND',
  '  demo                                           disconnected example',
  '  live-demo                                      submits to four cohosted local nodes',
  '  snapshot SENDER NEW-FILE                       online, read-only',
  '  body SNAPSHOT SENDER RECIPIENT TLV NEW-FILE    offline, for native approval',
  '  inspect WIRE SENDER RECIPIENT TLV              offline, read-only',
  '  receive WIRE SENDER RECIPIENT TLV              offline, journal the pending file',
  '  status WIRE SENDER RECIPIENT TLV               online, read-only',
  '  submit WIRE SENDER RECIPIENT TLV CHECKED-ID    online, send once after receive',
  'Set TALVA_GENESIS from your trusted initializer for every command except demo.',
  'Use full tlvdev1 addresses from your authenticated checkout. Signed does not mean paid.'
].join('\n');

function read(file, limit) {
  if (!lstatSync(file).isFile()) throw Error('Expected a regular file');
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size < 1 || stat.size > limit + 2) throw Error('Invalid file size');
    const buffer = Buffer.alloc(limit + 3);
    let total = 0;
    while (total < buffer.length) {
      const n = readSync(fd, buffer, total, buffer.length - total, null);
      if (!n) break;
      total += n;
    }
    if (total !== stat.size) throw Error('File changed during read');
    return buffer.subarray(0,total).toString('utf8').replace(/\r?\n$/, '');
  } finally { closeSync(fd); }
}

function withJournal(run) {
  const dir = resolve(import.meta.dirname, '../../.local/offline-pay');
  const path = join(dir, 'journal.sqlite');
  for (const part of [resolve(dir, '..'), dir]) {
    mkdirSync(part, {mode: 0o700, recursive: true});
    if (!lstatSync(part).isDirectory()) throw Error('Expected a private directory');
  }
  try {
    if (!lstatSync(path).isFile()) throw Error('Expected a private journal file');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const journal = new OfflineJournal(path);
  return Promise.resolve().then(() => run(journal)).finally(() => journal.close());
}

async function main([cmd, ...args]) {
  if (!cmd || cmd === '--help' || cmd === 'help') return usage;
  if (cmd === 'demo' && args.length === 0) return disconnectedDemo();
  const count = new Map([['snapshot',2], ['body',5], ['inspect',4], ['receive',4], ['status',4],
    ['submit',5], ['live-demo',0]]);
  if (args.length !== count.get(cmd)) throw Error(usage);
  const genesis = process.env.TALVA_GENESIS, rpc = process.env.TALVA_RPC;
  if (!/^[a-f0-9]{64}$/.test(genesis)) throw Error('Set TALVA_GENESIS to the trusted devnet digest');
  process.umask(0o077);
  if (cmd === 'live-demo') return withJournal(journal => liveDemo(genesis, rpc, journal));
  const flags = {flag:'wx', mode:0o600, flush:true};
  if (cmd === 'snapshot') {
    const {snapshot, ...summary} = await prepareOffline(await Devnet.connect(rpc, genesis), args[0]);
    writeFileSync(args[1], snapshot, flags);
    return {state:'unsigned-context', genesis, sender:args[0], ...summary};
  }
  const [input, sender, recipient, tlv, extra] = args;
  const expected = {genesis, sender, recipient, tlv};
  if (cmd === 'body') {
    const body = offlineBody(read(input,512), expected);
    writeFileSync(extra, body, flags);
    return {state:'unsigned-transfer', ...expected, nonce:JSON.parse(body)[10], expiry:JSON.parse(body)[11]};
  }
  const wire = read(input,12000);
  const payment = verifyOffline(wire, expected);
  if (cmd === 'inspect') return payment;
  if (cmd === 'receive') return withJournal(journal => journal.receive(wire, expected));
  if (cmd === 'submit' && extra !== payment.txId) throw Error('Confirm the exact ID shown by inspect');
  const client = await Devnet.connect(rpc, genesis);
  if (cmd === 'status') return reconcileOffline(client, wire, expected);
  return withJournal(journal => journal.submit(client, wire, expected, extra));
}

main(process.argv.slice(2)).then(result => {
  console.log(typeof result === 'string' ? result : JSON.stringify(result,null,2));
  if (['submit','status'].includes(process.argv[2]) && result.state !== 'node-observed') process.exitCode = 2;
}).catch(e => {
  console.error(e instanceof SyntaxError ? 'Invalid transfer encoding' : e.message);
  process.exitCode = 1;
});
