import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const NETWORK = 'talva-devnet-1';
const CHAIN_ID = 771811;
const MAX_RESPONSE = 256 * 1024;
const MAX_CONFIG = 16 * 1024;
const MAX_SOURCES = 4;
const REQUEST_MS = 2500;
const FUTURE_MS = 5000;
const ROOT = /^[0-9a-f]{64}$/;
const IDENT = /^[a-z0-9][a-z0-9-]{0,31}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const UTF8 = new TextDecoder('utf-8', { fatal: true });
const NOTE = 'Endpoint-reported observation only; not independent finality verification.';

class ObservationError extends Error {}
const requireThat = (ok, code) => { if (!ok) throw new ObservationError(code); };
const integer = (v, min, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= min && v <= max;
const isRecord = v => !!v && typeof v === 'object' && !Array.isArray(v);
const digest = b => createHash('sha256').update(b).digest('hex');
const pin = v => typeof v === 'string' && ROOT.test(v);

function exactKeys(value, keys) {
  return isRecord(value) && Object.keys(value).every(k => keys.includes(k));
}
function ordered(value, depth = 0) {
  requireThat(depth <= 32, 'genesis_document_too_deep');
  if (Array.isArray(value)) return value.map(v => ordered(v, depth + 1));
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map(k => [k, ordered(value[k], depth + 1)]));
  return value;
}

export function cometGenesisPin(genesis) {
  requireThat(isRecord(genesis) && genesis.chain_id === NETWORK, 'wrong_comet_chain');
  return digest(JSON.stringify(ordered(genesis)));
}

export function localGenesisPins(bytes) {
  requireThat(Buffer.isBuffer(bytes) && bytes.length <= MAX_RESPONSE, 'invalid_genesis_file');
  return {network: NETWORK, appGenesisSha256: digest(bytes), cometGenesisSha256: cometGenesisPin(JSON.parse(UTF8.decode(bytes)))};
}

function origin(input, loopbackOnly) {
  requireThat(typeof input === 'string' && input.length <= 260, 'invalid_origin');
  let url;
  try { url = new URL(input); } catch { throw new ObservationError('invalid_origin'); }
  const local = ['127.0.0.1', '[::1]'].includes(url.hostname);
  requireThat(input === url.origin || input === url.origin + '/', 'invalid_origin');
  requireThat(url.protocol === 'https:' || (local && url.protocol === 'http:'), 'origin_requires_https');
  requireThat(!loopbackOnly || local, 'local_source_requires_numeric_loopback');
  return {origin: url.origin, loopback: local};
}

export function validateConfig(c) {
  requireThat(exactKeys(c, ['network','appGenesisSha256','cometGenesisSha256','minHeight','maxAgeMs','sources']), 'invalid_config');
  requireThat(c.network === NETWORK && pin(c.appGenesisSha256) && pin(c.cometGenesisSha256), 'explicit_genesis_pins_required');
  const minHeight = c.minHeight ?? 1;
  const maxAgeMs = c.maxAgeMs ?? 30000;
  requireThat(integer(minHeight, 1) && integer(maxAgeMs, 1000, 120000), 'invalid_freshness_policy');
  requireThat(Array.isArray(c.sources) && c.sources.length >= 1 && c.sources.length <= MAX_SOURCES, 'invalid_source_count');
  const names = new Set(), locations = new Set();
  let localCount = 0;
  const sources = c.sources.map(s => {
    requireThat(exactKeys(s, ['label','kind','app','comet']) && typeof s.label === 'string' && IDENT.test(s.label) &&
      ['endpoint','local-node'].includes(s.kind) && !names.has(s.label), 'invalid_source');
    names.add(s.label);
    if (s.kind === 'local-node') localCount++;
    const app = origin(s.app,s.kind === 'local-node');
    const comet = origin(s.comet,s.kind === 'local-node');
    requireThat(app.loopback === comet.loopback && app.origin !== comet.origin &&
      !locations.has(app.origin) && !locations.has(comet.origin), 'duplicate_or_mixed_endpoints');
    locations.add(app.origin);
    locations.add(comet.origin);
    return Object.freeze({label:s.label,kind:s.kind,app:app.origin,comet:comet.origin});
  });
  requireThat(localCount <= 1, 'multiple_local_fallbacks');
  return Object.freeze({network:NETWORK,appGenesisSha256:c.appGenesisSha256,cometGenesisSha256:c.cometGenesisSha256,
    minHeight,maxAgeMs,sources:Object.freeze(sources)});
}

async function getJSON(base, route) {
  const url = new URL(route, base);
  const response = await fetch(url, {method:'GET',redirect:'error',signal:AbortSignal.timeout(REQUEST_MS),
    headers:{'Accept':'application/json'}});
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new ObservationError('endpoint_unavailable');
  }
  const advertised = response.headers.get('content-length');
  if (advertised != null && (!/^\d+$/.test(advertised) || Number(advertised) > MAX_RESPONSE)) {
    await response.body.cancel().catch(() => {});
    throw new ObservationError('response_too_large');
  }
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      requireThat(size <= MAX_RESPONSE, 'response_too_large');
      chunks.push(Buffer.from(part.value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  const value = JSON.parse(UTF8.decode(Buffer.concat(chunks,size)));
  requireThat(isRecord(value), 'invalid_response');
  return value;
}

function result(envelope) {
  requireThat(!envelope.error && isRecord(envelope.result), 'invalid_rpc_result');
  return envelope.result;
}

function readHeight(v) {
  requireThat(typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) && integer(Number(v),1), 'invalid_comet_height');
  return Number(v);
}

async function readPair(source, policy, prior) {
  try {
    const report = await Promise.allSettled([
      getJSON(source.app,'/v1/status'),
      getJSON(source.comet,'/genesis'),
      getJSON(source.comet,'/status'),
    ]);
    const [app, genesisReply, statusReply] = report.map(r => { if (r.status === 'rejected') throw r.reason; return r.value; });
    const genesis = result(genesisReply).genesis;
    const status = result(statusReply);
    const sync = status.sync_info;
    requireThat(app.network === NETWORK && app.chainId === CHAIN_ID &&
      app.genesis === policy.appGenesisSha256, 'wrong_app_genesis');
    requireThat(cometGenesisPin(genesis) === policy.cometGenesisSha256, 'wrong_comet_genesis');
    requireThat(status.node_info?.network === NETWORK, 'wrong_comet_chain');
    requireThat(sync?.catching_up === false, 'node_catching_up');
    const tip = readHeight(sync.latest_block_height);
    requireThat(integer(app.height, policy.minHeight) && tip >= policy.minHeight, 'below_minimum_height');
    requireThat(Math.abs(tip-app.height) <= 2, 'app_comet_height_disagreement');
    requireThat(typeof sync.latest_block_hash === 'string' && /^[0-9a-f]{64}$/i.test(sync.latest_block_hash) &&
      pin(app.stateRoot), 'invalid_observed_hash');
    const block = sync.latest_block_hash.toLowerCase();
    requireThat(typeof sync.latest_block_time === 'string' && TIMESTAMP.test(sync.latest_block_time), 'invalid_block_time');
    const blockMs = Date.parse(sync.latest_block_time);
    const now = Date.now();
    requireThat(Number.isFinite(blockMs) && blockMs <= now + FUTURE_MS, 'future_block_time');
    requireThat(now - blockMs <= policy.maxAgeMs, 'stale_tip');
    requireThat(!prior || (app.height >= prior.appHeight && tip >= prior.cometHeight), 'behind_previous_observation');
    const data = {appHeight:app.height,appRoot:app.stateRoot,cometHeight:tip,cometBlock:block,cometTime:sync.latest_block_time};
    return {label:source.label,kind:source.kind,status:'usable',...data};
  } catch (err) {
    return {label:source.label,kind:source.kind,status:'rejected',
      reason:err instanceof ObservationError ? err.message : 'unavailable_or_unparseable'};
  }
}

function disagrees(a,b) {
  return (a.appHeight === b.appHeight && a.appRoot !== b.appRoot) ||
    (a.cometHeight === b.cometHeight && a.cometBlock !== b.cometBlock);
}

export class Observer {
  #policy;
  #previous = null;
  #inflight;
  #halted = false;
  constructor(config) { this.#policy = validateConfig(config); }
  observe() {
    if (this.#inflight) return this.#inflight;
    this.#inflight = this.#observe().finally(() => { this.#inflight = undefined; });
    return this.#inflight;
  }
  async #observe() {
    const policy = this.#policy;
    const baseReport = () => ({network:NETWORK,checkedAt:new Date().toISOString(),independentlyVerified:false,note:NOTE});
    if (this.#halted) return {...baseReport(),state:'conflict',selected:null,sources:[]};
    const sources = await Promise.all(policy.sources.map(s => readPair(s,policy,this.#previous)));
    const base = baseReport();
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      if (s.status === 'usable' && Date.parse(base.checkedAt) - Date.parse(s.cometTime) > policy.maxAgeMs) {
        sources[i] = {label:s.label,kind:s.kind,status:'rejected',reason:'stale_tip'};
      }
    }
    const usable = sources.filter(s => s.status === 'usable');
    for (let i=0; i<usable.length; i++) {
      if ((this.#previous && disagrees(usable[i],this.#previous)) ||
          usable.slice(i+1).some(b => disagrees(usable[i],b))) {
        this.#halted = true;
        return {...base,state:'conflict',selected:null,sources:sources.map(({appRoot,cometBlock,...s})=>s)};
      }
    }
    // Prefer a configured non-local source. Treat every route, including local, as only an observation.
    const selected = usable.find(s=>s.kind==='endpoint') ?? usable.find(s=>s.kind==='local-node');
    if (!selected) return {...base,state:'unavailable',selected:null,sources};
    this.#previous = {...selected};
    return {...base,state:'observed',degraded:usable.length !== sources.length || selected !== sources[0],
      selected:{...selected},sources};
  }
}

async function loadFile(path, cap) {
  const file = await open(path,'r');
  try {
    const stat = await file.stat();
    requireThat(stat.isFile() && integer(stat.size,1,cap), 'input_not_regular_or_too_large');
    const bytes = Buffer.alloc(cap + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const {bytesRead} = await file.read(bytes,offset,bytes.length - offset,offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    requireThat(integer(offset,1,cap), 'input_too_large_or_empty');
    return bytes.subarray(0,offset);
  } finally { await file.close(); }
}

async function main(args) {
  if (args.length === 2 && args[0] === '--pins') {
    console.log(JSON.stringify(localGenesisPins(await loadFile(args[1],MAX_RESPONSE)),null,2));
    return;
  }
  requireThat(args.length === 1, 'Usage: node services/network-observer/observer.mjs <private config.json> | --pins <trusted genesis.json>');
  const config = JSON.parse(UTF8.decode(await loadFile(args[0], MAX_CONFIG)));
  const observation = await new Observer(config).observe();
  console.log(JSON.stringify(observation,null,2));
  if (observation.state !== 'observed') process.exitCode = 2;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(err => {
    console.error(err instanceof ObservationError ? err.message : 'observer_config_unreadable');
    process.exitCode = 2;
  });
}
