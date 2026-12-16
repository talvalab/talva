import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
const hex=/^[0-9a-f]{64}$/;
const units=/^(0|[1-9][0-9]{0,77})$/;
function requireThat(condition,message){if(!condition)throw new Error(message)}
export function reconcile(expected, receipts) {
  requireThat(hex.test(expected.genesis)&&hex.test(expected.txId)&&hex.test(expected.recipient),'Malformed receipt expectation');
  requireThat(Array.isArray(receipts)&&receipts.length===2,'Two devnet observations required');
  const canonical = receipts.map(r=>{
    requireThat(r?.txId===expected.txId && r.to===expected.recipient && r.kind==='transfer' &&
      r.status==='success' && hex.test(r.sender) && Number.isSafeInteger(r.height)&&r.height>0&&
      typeof r.value==='string' && units.test(r.value) && BigInt(r.value)>0n && BigInt(r.value)<(1n<<256n), 'Not the intended successful native payment');
    if (expected.value != null) requireThat(r.value===expected.value,'Unexpected deposit amount');
    return {chain:'talva-devnet-1',genesis:expected.genesis, id:r.txId,recipient:r.to,sender:r.sender,amount:r.value,height:r.height};
  });
  requireThat(isDeepStrictEqual(canonical[0],canonical[1]),'RPC observations disagree');
  return canonical[0];
}
export function credit(filename, item){
  const db=new DatabaseSync(filename);
  try {
    db.exec(`PRAGMA busy_timeout=2000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS deposit(
        genesis TEXT NOT NULL, tx_id TEXT NOT NULL,
        receipt TEXT NOT NULL, PRIMARY KEY(genesis,tx_id)
      ); BEGIN IMMEDIATE;`);
    const previous=db.prepare('SELECT receipt FROM deposit WHERE genesis=? AND tx_id=?').get(item.genesis,item.id);
    const json=JSON.stringify(item);
    requireThat(!previous||previous.receipt===json,'Previously credited fields disagree; manual reconciliation required');
    if(!previous) db.prepare('INSERT INTO deposit VALUES (?,?,?)').run(item.genesis,item.id,json);
    db.exec('COMMIT');
    return !previous;
  } finally { db.close(); }
}
