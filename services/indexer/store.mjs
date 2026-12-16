import { DatabaseSync } from 'node:sqlite';

const hash = /^[A-Fa-f0-9]{64}$/;
const id = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,63}$/;
export function heightOf(raw, allowZero = false) {
  if (typeof raw !== 'string' || !/^(0|[1-9][0-9]{0,15})$/.test(raw)) throw new Error('Malformed height');
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < (allowZero ? 0 : 1)) throw new Error('Height outside supported range');
  return n;
}
function digest(raw, allowEmpty = false) {
  if (allowEmpty && raw === '') return '';
  if (typeof raw !== 'string' || !hash.test(raw)) throw new Error('Malformed CometBFT block hash');
  return raw.toUpperCase();
}
export function parseBlock(chain, block, commit) {
  const h = block?.block?.header;
  const sh = commit?.signed_header;
  const height = heightOf(h?.height);
  const blockHash = digest(block?.block_id?.hash);
  if (h.chain_id !== chain || sh?.header?.chain_id !== chain ||
      sh.header.height !== h.height || sh.commit?.height !== h.height ||
      digest(sh.commit?.block_id?.hash) !== blockHash || commit?.canonical !== true)
    throw new Error('Block and canonical commit disagree');
  const time = h.time;
  if (typeof time !== 'string' || !Number.isFinite(Date.parse(time)) || time.length > 40) throw new Error('Malformed block time');
  const txs = block.block.data?.txs ?? [];
  if (!Array.isArray(txs) || txs.length > 100000) throw new Error('Malformed block transaction list');
  return { height, blockHash, previousHash: digest(h.last_block_id?.hash ?? '', height === 1), time, txCount: txs.length };
}
export class Store {
  constructor(path, chain, genesisFingerprint) {
    if (!id.test(chain) || typeof genesisFingerprint !== 'string' || !hash.test(genesisFingerprint)) throw new Error('Invalid network identity');
    this.chain = chain;
    this.db = new DatabaseSync(path);
    try {
      this.db.exec('PRAGMA busy_timeout = 1000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
      const version = this.db.prepare('PRAGMA user_version').get().user_version;
      if (version > 1) throw new Error('Unsupported database schema');
      this.db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS network (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          chain TEXT NOT NULL, genesis TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS blocks (
          height INTEGER PRIMARY KEY CHECK(height >= 1),
          hash TEXT NOT NULL UNIQUE, previous_hash TEXT NOT NULL,
          block_time TEXT NOT NULL, tx_count INTEGER NOT NULL CHECK(tx_count >= 0),
          observed_at TEXT NOT NULL
        );
        PRAGMA user_version = 1;`);
      this.db.prepare('INSERT OR IGNORE INTO network VALUES(1,?,?)').run(chain, genesisFingerprint.toUpperCase());
      const n = this.db.prepare('SELECT chain, genesis FROM network').get();
      if (n.chain !== chain || n.genesis !== genesisFingerprint.toUpperCase()) throw new Error('Database belongs to another network/genesis');
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.close();
      throw e;
    }
  }
  last() { return this.db.prepare('SELECT height, hash FROM blocks ORDER BY height DESC LIMIT 1').get() ?? null; }
  apply(b) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db.prepare('SELECT hash, previous_hash, block_time, tx_count FROM blocks WHERE height=?').get(b.height);
      if (existing) {
        if (existing.hash !== b.blockHash || existing.previous_hash !== b.previousHash ||
            existing.block_time !== b.time || existing.tx_count !== b.txCount) {
          throw new Error('Finalized contradiction at height ' + b.height);
        }
        this.db.exec('COMMIT');
        return false;
      }
      const last = this.last();
      if (b.height !== (last?.height ?? 0) + 1 || b.previousHash !== (last?.hash ?? '')) throw new Error('Noncontiguous or contradictory finalized history');
      this.db.prepare('INSERT INTO blocks VALUES(?,?,?,?,?,?)').run(b.height, b.blockHash, b.previousHash, b.time, b.txCount, new Date().toISOString());
      this.db.exec('COMMIT');
      return true;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  page(before, limit) {
    if (!Number.isSafeInteger(before) || before < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid page');
    return this.db.prepare('SELECT * FROM blocks WHERE height < ? ORDER BY height DESC LIMIT ?').all(before, limit);
  }
  close() { this.db.close(); }
}
