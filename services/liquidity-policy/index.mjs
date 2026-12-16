// Deliberately read-only. This module has no network, credentials, approval or execution path.
import {createHash, createPublicKey, verify} from 'node:crypto';
import {canonical, fields, hex, publicID, requireThat} from '../control-plane/policy.mjs';

const CHAIN = 'talva-devnet-1';
const DAY = 86_400_000;
const SNAPSHOT_MAX_AGE = 60_000;
const PREVIEW_TTL = 30_000;
const units = (value, label) => {
  requireThat(typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value), 'invalid ' + label);
  const int = BigInt(value);
  requireThat(int < 2n**256n, 'out-of-range ' + label);
  return int;
};
const safeTime = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER - SNAPSHOT_MAX_AGE;
const alias = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(value);
const digest = data => createHash('sha256').update(data).digest('hex');

function venue(v) {
  fields(v, 'id recipient');
  requireThat(alias(v.id) && hex(v.recipient), 'invalid venue');
  return {id: v.id, recipient: v.recipient};
}

function terms(p) {
  fields(p, 'genesis source asset snapshotPublicKey minReserve maxPerMove maxPerDay venues revision');
  requireThat(hex(p.genesis) && hex(p.source) && hex(p.revision) && p.asset === 'TLV', 'invalid policy identity');
  const min = units(p.minReserve, 'reserve');
  const moveMax = units(p.maxPerMove, 'per move');
  const dayMax = units(p.maxPerDay, 'per day');
  requireThat(min > 0n && moveMax > 0n && moveMax <= dayMax, 'invalid policy cap');
  publicID(p.snapshotPublicKey);
  requireThat(Array.isArray(p.venues) && p.venues.length >= 1 && p.venues.length <= 16, 'invalid venues');
  const approved = p.venues.map(venue);
  requireThat(new Set(approved.map(v => v.id)).size === approved.length &&
    new Set(approved.map(v => v.recipient)).size === approved.length &&
    approved.every(v => v.recipient !== p.source), 'duplicate or self venue');
  return {...p, venues: approved};
}

export function snapshotMessage(s) {
  fields(s, 'type network genesis asset source revision height block observed utcDay balance pendingOutflow usedOrReserved');
  requireThat(s.type === 'talva-devnet-operator-attested' && s.network === CHAIN && s.asset === 'TLV' &&
    [s.genesis, s.source, s.revision, s.block].every(hex) &&
    safeTime(s.observed) && Number.isSafeInteger(s.utcDay) && s.utcDay === Math.floor(s.observed / DAY) &&
    Number.isSafeInteger(s.height) && s.height > 0, 'invalid snapshot identity');
  for (const name of ['balance', 'pendingOutflow', 'usedOrReserved']) units(s[name], name);
  return Buffer.from('TALVA/LIQUIDITY-SNAPSHOT/v1/ML-DSA-65\0' + canonical(s));
}

export function createLiquidityPreview(policy) {
  // Copy all configuration into the closure; input mutation cannot change trusted venues or caps.
  const p = terms(policy);
  const key = createPublicKey({key: Buffer.from(p.snapshotPublicKey, 'base64url'), type: 'spki', format: 'der'});
  const allowed = new Map(p.venues.map(v => [v.id, v.recipient]));
  const policyDigest = digest(canonical(p));
  return function preview(input, attestation, now = Date.now()) {
    requireThat(safeTime(now), 'bad clock');
    fields(input, 'asset genesis network venue recipient amount maxFee');
    requireThat(input.network === CHAIN && input.genesis === p.genesis && input.asset === p.asset &&
      alias(input.venue) && hex(input.recipient) && input.recipient === allowed.get(input.venue), 'unapproved route');
    const amount = units(input.amount, 'amount'), maxFee = units(input.maxFee, 'fee');
    const debit = amount + maxFee;
    requireThat(amount > 0n && debit <= units(p.maxPerMove, 'per move'), 'per-move limit');
    fields(attestation, 'snapshot signature');
    const s = attestation.snapshot;
    const message = snapshotMessage(s);
    requireThat(s.genesis === p.genesis && s.source === p.source && s.revision === p.revision &&
      s.utcDay === Math.floor(now / DAY) && s.observed <= now && now - s.observed < SNAPSHOT_MAX_AGE,
    'wrong or stale snapshot');
    const sig = attestation.signature;
    requireThat(typeof sig === 'string' && /^[A-Za-z0-9_-]{4412}$/.test(sig) &&
      verify(null, message, key, Buffer.from(sig, 'base64url')), 'unverified snapshot');
    const used = units(s.usedOrReserved, 'daily usage');
    const pending = units(s.pendingOutflow, 'pending outflow');
    const after = units(s.balance, 'balance') - pending - debit;
    requireThat(used + debit <= units(p.maxPerDay, 'daily cap'), 'daily limit');
    requireThat(after >= units(p.minReserve, 'reserve'), 'reserve floor');
    const result = {
      type: 'talva-liquidity-preview-v1', mode: 'preview-only',
      finality: 'operator-attestation-not-independent-proof',
      executable: false, source: p.source, policyDigest, snapshotDigest: digest(message),
      height: s.height, block: s.block, utcDay: s.utcDay,
      issuedAt: now,
      expiresAt: Math.min(now + PREVIEW_TTL, s.observed + SNAPSHOT_MAX_AGE, (s.utcDay + 1) * DAY),
      route: {...input}, grossDebit: debit.toString(), projectedReserve: after.toString(),
      projectedUsedOrReserved: (used + debit).toString(),
    };
    return {...result, previewDigest: digest(canonical(result))};
  };
}
