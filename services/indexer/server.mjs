import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { chmodSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Store, heightOf, parseBlock } from './store.mjs';

const MAX_RESPONSE = 16 * 1024 * 1024;
export function rpcOrigin(value) {
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || !['127.0.0.1', '[::1]'].includes(u.hostname) ||
      u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw new Error('Use a numeric loopback RPC origin');
  return u.origin;
}
function ordered(obj) {
  if (Array.isArray(obj)) return obj.map(ordered);
  if (obj && typeof obj === 'object') return Object.fromEntries(Object.keys(obj).sort().map(k => [k, ordered(obj[k])]));
  return obj;
}
export function genesisId(genesis) {
  if (!genesis || typeof genesis.chain_id !== 'string') throw new Error('Missing genesis identity');
  return createHash('sha256').update(JSON.stringify(ordered(genesis))).digest('hex');
}
function exactHex(got, expected) {
  if (!/^[0-9a-f]{64}$/i.test(expected ?? '')) throw new Error('TALVA_GENESIS_SHA256 must be the expected canonical RPC genesis fingerprint');
  return timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(expected, 'hex'));
}
export function fetchRpc(origin) {
  const url = rpcOrigin(origin);
  return async function(path, height) {
    if (!['status', 'genesis', 'commit', 'block'].includes(path)) throw new Error('Unsupported RPC route');
    const target = new URL('/' + path, url);
    if (height != null) target.searchParams.set('height', String(height));
    const response = await fetch(target, { redirect:'error', signal:AbortSignal.timeout(4000) });
    if (!response.ok || !response.body) throw new Error('Node RPC unavailable');
    const reader = response.body.getReader();
    let size = 0;
    const chunks = [];
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > MAX_RESPONSE) throw new Error('Node RPC response too large');
        chunks.push(Buffer.from(part.value));
      }
    } finally { await reader.cancel().catch(() => {}); }
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value.error || !value.result) throw new Error('Node did not return a usable result');
    return value.result;
  };
}
export async function synchronize({store, rpc, chain, expected, batch = 16}) {
  if (!Number.isSafeInteger(batch) || batch < 1 || batch > 64) throw new Error('Invalid batch');
  const g = (await rpc('genesis')).genesis;
  if (g?.chain_id !== chain || !exactHex(genesisId(g), expected)) throw new Error('Connected node genesis does not match configured network');
  const status = await rpc('status');
  if (status.node_info?.network !== chain) throw new Error('Wrong chain');
  if (status.sync_info?.catching_up !== false) throw new Error('Node is not synchronized');
  const tip = heightOf(status.sync_info.latest_block_height, true);
  const last = store.last();
  if (last && tip < last.height) throw new Error('Node tip is behind indexed finalized history');
  async function read(h) {
    const row = parseBlock(chain, ...(await Promise.all([rpc('block', h), rpc('commit', h)])));
    if (row.height !== h) throw new Error('Requested and returned block heights disagree');
    return row;
  }
  // The current tip need not have a canonical commit available on every RPC.
  const available = Math.max(0, tip - 1);
  if (last && last.height <= available) store.apply(await read(last.height));
  for (let h = (last?.height ?? 0) + 1; h <= Math.min(available, (last?.height ?? 0) + batch); h++) store.apply(await read(h));
  return {tip, indexed:store.last()?.height ?? 0};
}
async function main() {
  process.umask(0o077);
  const origin = process.env.TALVA_NODE_URL || 'http://127.0.0.1:26657';
  const chain = process.env.TALVA_CHAIN_ID || 'talva-devnet-1';
  const rpc = fetchRpc(origin);
  if (process.argv[2] === '--show-genesis') {
    const g = (await rpc('genesis')).genesis;
    console.log(JSON.stringify({chain_id:g.chain_id, canonical_rpc_genesis_sha256:genesisId(g)}));
    return;
  }
  if (process.argv.length !== 3) throw new Error('Run: node services/indexer/server.mjs <private database file>');
  const expected = process.env.TALVA_GENESIS_SHA256 || '';
  const store = new Store(process.argv[2], chain, expected);
  chmodSync(process.argv[2], 0o600);
  const port = Number(process.env.TALVA_INDEXER_PORT ?? 19414);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid indexer port');
  let last = {state:'starting'}, stop = false, alarm = null;
  const timer = setInterval(poll, 5000);
  let running = false;
  async function poll() {
    if (running || stop || alarm) return;
    running = true;
    try { last = {state:'ok', ...(await synchronize({store,rpc,chain,expected})), checked_at:new Date().toISOString()}; }
    catch (err) {
      const issue = String(err?.message ?? '');
      if (/contradict|disagree/i.test(issue)) { alarm = 'conflicting_finality_observation'; console.error('[indexer] ' + issue); }
      last = {state:alarm ? 'halted':'unavailable', indexed:store.last()?.height ?? 0, checked_at:new Date().toISOString()};
    } finally { running = false; }
  }
  const server = http.createServer((req,res) => {
    function reply(status,payload) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(payload));
    }
    if (req.method !== 'GET') return reply(405,{error:'method_not_allowed'});
    try {
      if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.length > 300) return reply(400,{error:'invalid_url'});
      const u = new URL(req.url, 'http://localhost');
      if (u.pathname === '/health') return reply(last.state === 'ok' ? 200 : 503,{...last,chain,alarm,source:'local CometBFT RPC; not an independent light client'});
      if (u.pathname !== '/v1/blocks') return reply(404,{error:'not_found'});
      if (last.state !== 'ok') return reply(503,{error:'index_unavailable',state:last.state});
      const limit = heightOf(u.searchParams.get('limit') ?? '20');
      const before = u.searchParams.has('before') ? heightOf(u.searchParams.get('before')) : Number.MAX_SAFE_INTEGER;
      const items = store.page(before, limit);
      return reply(200,{chain,coverage:last,items,next_before:items.length === limit ? items.at(-1).height : null});
    } catch { return reply(400,{error:'invalid_request'}); }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 3000;
  server.once('error', e => { clearInterval(timer); console.error('[indexer] ' + e.code); process.exitCode = 1; });
  server.listen(port,'127.0.0.1',() => console.log('TALVA indexer: http://127.0.0.1:' + port));
  void poll();
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => {
    stop=true; clearInterval(timer); server.close(() => { if (!running) store.close(); });
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exitCode=1; });
