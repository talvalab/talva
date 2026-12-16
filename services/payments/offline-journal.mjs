// Only the receive and submit operations write to this private, local journal.
// No signing data, re-broadcastable envelope or invoice-credit function belongs here.
import { DatabaseSync } from 'node:sqlite';
import { reconcileOffline, verifyOffline } from './offline.mjs';

export class OfflineJournal {
  #db;
  constructor(path) {
    this.#db = new DatabaseSync(path, {timeout: 3000});
    this.#db.exec(`
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS offline_intents(
        genesis TEXT NOT NULL, sender TEXT NOT NULL, nonce TEXT NOT NULL,
        tx TEXT UNIQUE NOT NULL, attempted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (genesis,sender,nonce)
      ) STRICT;
    `);
  }
  close() { this.#db.close(); }

  // First envelope for this slot wins locally. Re-signing even the same body
  // can yield another ID. Keep the original and investigate any conflict.
  receive(wire, expected) {
    const p = verifyOffline(wire, expected);
    const slot = [p.genesis, p.sender, p.nonce];
    const result = this.#db.prepare(
      'INSERT INTO offline_intents(genesis,sender,nonce,tx) VALUES(?,?,?,?) ON CONFLICT DO NOTHING'
    ).run(...slot, p.txId);
    const saved = this.#db.prepare(
      'SELECT tx,attempted FROM offline_intents WHERE genesis=? AND sender=? AND nonce=?'
    ).get(...slot);
    if (saved?.tx !== p.txId) throw Error('Conflicting transfer for this sender and nonce. Check the original ID.');
    return {...p, recordedNow: result.changes === 1, attempted: saved.attempted === 1};
  }

  async submit(client, wire, expected, confirmedId) {
    // The UPDATE is the single durable commit before any network write.
    // A receipt found by ID is a read-only result, even after a restart.
    return reconcileOffline(client, wire, expected, {
      txId: confirmedId,
      reserve: tx => {
        const result = this.#db.prepare(
          'UPDATE offline_intents SET attempted=1 WHERE tx=? AND attempted=0'
        ).run(tx);
        if (result.changes !== 1) {
          throw Error('Transfer was never recorded or was already attempted. Use status with the original file.');
        }
        return true;
      }
    });
  }
}
