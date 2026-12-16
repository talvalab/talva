import { DatabaseSync } from 'node:sqlite';
import { sign,verify,createHash } from 'node:crypto';

const domain='TALVA/pay/webhook/v1\0';
const topic='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const hex=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const addressTopic=id=>'0x'+'0'.repeat(24)+id.slice(-40);
const height=x=>Number.isSafeInteger(x) && x>=0;
const digest=s=>createHash('sha256').update(s).digest('hex');
function check(ok){if(!ok)throw Error('payment validation failed');}

export function link({id,genesis,token,payer,recipient,amount,expiry}) {
  check([id,genesis,payer,recipient].every(hex) && payer.slice(-40)!==recipient.slice(-40));
  check(typeof token==='string' && /^0x[0-9a-f]{40}$/.test(token) && BigInt(token)>0n);
  check(typeof amount==='string' && /^[1-9][0-9]{0,77}$/.test(amount) && BigInt(amount)<2n**256n);
  check(height(expiry) && expiry>0);
  return 'talva:pay?'+new URLSearchParams({network:'talva-devnet-1',chain:'771811',id,genesis,token,payer,recipient,amount,expiry});
}
export function parse(uri) {
  check(typeof uri==='string' && uri.length<=600);
  const p=Object.fromEntries(new URL(uri).searchParams);
  p.expiry=Number(p.expiry);
  check(link(p)===uri);
  return p;
}

export function atomic(db,fn) {
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result;}
  catch(err){db.exec('ROLLBACK');throw err;}
}

// Single-merchant local devnet ledger. Never expose settle() as an HTTP handler:
// source is a trusted final node and application, never the checkout client.
export class Merchant {
  constructor(path=':memory:') {
    this.db=new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS invoices(
        id TEXT PRIMARY KEY, uri TEXT NOT NULL, opened INTEGER NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending', tx TEXT UNIQUE, settled INTEGER);
      CREATE TABLE IF NOT EXISTS signed_invoice_review(
        invoice TEXT PRIMARY KEY, body TEXT NOT NULL, merchant TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS signed_checkout(
        invoice TEXT PRIMARY KEY, tx TEXT UNIQUE NOT NULL, merchant TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox(
        event TEXT PRIMARY KEY, payload TEXT NOT NULL, next INTEGER NOT NULL DEFAULT 0,
        tries INTEGER NOT NULL DEFAULT 0,sent INTEGER NOT NULL DEFAULT 0);
    `);
  }
  close(){ this.db.close(); }
  get(id){return this.db.prepare('SELECT * FROM invoices WHERE id=?').get(id);}
  open(request,head) {
    const uri=link(request);
    check(height(head) && head<request.expiry);
    return atomic(this.db,()=>{
      this.db.prepare('INSERT INTO invoices(id,uri,opened) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING').run(request.id,uri,head);
      const row=this.get(request.id);
      check(row.uri===uri && !this.db.prepare('SELECT 1 FROM signed_invoice_review WHERE invoice=?').get(request.id));
      return row;
    });
  }
  settle(id,observation) { return this.#settle(id,observation,null); }
  settleReviewed(id,observation,review) {
    check(review && hex(review.merchant) && typeof review.body==='string');
    return this.#settle(id,observation,review);
  }
  #settle(id,{genesis,head,receipt:r},review) {
    return atomic(this.db,()=>{
      const row=this.get(id);check(row);
      const signed=this.db.prepare('SELECT merchant,body FROM signed_invoice_review WHERE invoice=?').get(id);
      const bound=this.db.prepare('SELECT merchant,tx FROM signed_checkout WHERE invoice=?').get(id);
      if (review) {
        check(signed?.merchant===review.merchant && signed.body===review.body &&
          bound?.merchant===signed.merchant && bound.tx===r?.txId &&
          JSON.parse(signed.body)[3]===row.uri);
      } else {
        check(!signed && !bound);
        if (r) check(!this.db.prepare('SELECT 1 FROM signed_checkout WHERE tx=?').get(r.txId));
      }
      const p=parse(row.uri);
      check(p.genesis===genesis && height(head) && head>=row.opened);
      let state,tx=null,block=head;
      if(r) {
        check(hex(r.txId) && height(r.height) && row.opened<r.height && r.height<=head && r.height<=p.expiry);
        check(r.sender===p.payer && r.kind==='evm-call' && r.to===p.token && r.value==='0');
        tx=r.txId;block=r.height;
        if(r.status==='success') {
          // First log only: never credit a sponsor's reimbursement as merchant payment.
          const log=r.logs?.[0];
          check(log?.address===p.token && log.topics?.length===3 && log.topics[0]===topic &&
            log.topics[1]===addressTopic(p.payer) && log.topics[2]===addressTopic(p.recipient) &&
            log.data==='0x'+BigInt(p.amount).toString(16).padStart(64,'0'));
          state='finalized';
        } else { check(r.status==='reverted');state='failed'; }
      } else {
        // Explicit expiry after the operator has scanned through the deadline.
        check(head>p.expiry);state='failed';
      }
      if(row.state!=='pending') {
        check(row.state===state && row.tx===tx);
        return row;
      }
      this.db.prepare('UPDATE invoices SET state=?,tx=?,settled=? WHERE id=?').run(state,tx,block,id);
      const payload=JSON.stringify([row.uri,state,tx,block]);
      this.db.prepare('INSERT INTO outbox(event,payload) VALUES(?,?)').run(digest(payload),payload);
      return this.get(id);
    });
  }
  async deliver(key,callback,now=Date.now()) {
    check(key.asymmetricKeyType==='ml-dsa-65' && height(now));
    const row=atomic(this.db,()=>{
      const job=this.db.prepare('SELECT * FROM outbox WHERE sent=0 AND next<=? AND tries<8 ORDER BY next,rowid LIMIT 1').get(now);
      if(job)this.db.prepare('UPDATE outbox SET tries=tries+1,next=? WHERE event=?').run(now+1000*2**job.tries,job.event);
      return job;
    });
    if(!row)return false;
    const body=JSON.stringify([row.event,now,row.payload]);
    const signature=sign(null,Buffer.from(domain+body),key).toString('hex');
    const ack=await callback({body,signature});
    if(ack!==row.event)throw Error('webhook not acknowledged');
    this.db.prepare('UPDATE outbox SET sent=1 WHERE event=?').run(ack);
    return true;
  }
}

export function receive(db,key,{body,signature},effect,now=Date.now()) {
  check(key.asymmetricKeyType==='ml-dsa-65' && typeof body==='string' && body.length<2000 &&
    typeof signature==='string' && /^[0-9a-f]{6618}$/.test(signature));
  check(verify(null,Buffer.from(domain+body),key,Buffer.from(signature,'hex')));
  const [event,stamp,payload]=JSON.parse(body);
  check(height(now) && height(stamp) && Math.abs(now-stamp)<=60000 && digest(payload)===event);
  const [uri,state,tx,block]=JSON.parse(payload);
  const request=parse(uri);
  check((state==='failed' && (tx===null || hex(tx)) || state==='finalized' && hex(tx)) && height(block));
  return atomic(db,()=>{
    db.exec('CREATE TABLE IF NOT EXISTS received(event TEXT PRIMARY KEY,invoice TEXT UNIQUE NOT NULL)');
    const fresh=db.prepare('INSERT INTO received VALUES (?,?) ON CONFLICT(event) DO NOTHING').run(event,request.id);
    // Only synchronous writes on this db participate in the idempotency transaction.
    if(fresh.changes)check(effect(db,{request,state,tx,block})===undefined);
    return event;
  });
}
