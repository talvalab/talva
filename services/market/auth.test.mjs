import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {PaperAuth, inspectChallenge} from './auth.mjs';
import {PaperWallet} from './paper-wallet.mjs';

const origin = 'http://127.0.0.1:4173';
const session = randomBytes(32).toString('hex');
const login = {action: 'login', terms: {}, session};
const order = {side: 'buy', type: 'ioc', price: '1.10', quantity: '2'};
const decode = challenge => JSON.parse(Buffer.from(challenge.slice(5), 'base64url').toString());
const encode = request => 'TPM1.' + Buffer.from(JSON.stringify(request)).toString('base64url');

function fixture() {
  const auth = new PaperAuth({origin});
  const wallet = new PaperWallet({origin});
  const account = wallet.account;
  const issue = terms => auth.issue({action: 'order', terms, account, session});
  return {auth, wallet, account, issue};
}

test('disposable identity proves login once and never exposes its key or session ID', () => {
  const {auth, wallet, account} = fixture();
  assert.deepEqual(JSON.parse(JSON.stringify(wallet)), {account});
  assert.notEqual(new PaperWallet({origin}).account, account);
  const challenge = auth.issue(login);
  assert.notEqual(challenge, auth.issue(login));
  assert.equal(JSON.stringify(decode(challenge)).includes(session), false);
  assert.match(wallet.describe(challenge), /CONNECT.*No spending permission/);
  const proof = wallet.approve(challenge);
  assert.match(proof, /^TPP1\.[A-Za-z0-9_-]{7015}$/);
  const args = {challenge, proof, session};
  assert.throws(() => auth.consume({...args, session: randomBytes(32).toString('hex')}));
  assert.throws(() => new PaperAuth({origin}).consume(args));
  assert.deepEqual(auth.consume(args), {action:'login', account, terms:{}});
  assert.throws(() => auth.consume(args));
});

test('order and cancellation are distinct, immutable and bound to the designated account', () => {
  const {auth, wallet, account, issue} = fixture();
  const terms = {...order};
  const challenge = issue(terms);
  terms.price = '4';
  const proof = wallet.approve(challenge);
  assert.throws(() => new PaperWallet({origin}).approve(challenge));
  assert.match(wallet.describe(challenge), /BUY 2 TLV at most 1\.10 TTUSD.*\nCancel any unfilled/);
  for (const change of [{side:'sell'}, {type:'limit'}, {quantity:'3'}, {price:'1.11'}]) {
    const other = issue({...order, ...change});
    assert.throws(() => auth.consume({challenge:other, proof, session}));
  }
  const sell = issue({...order, side:'sell', type:'limit'});
  assert.match(wallet.describe(sell), /SELL 2 TLV at least 1\.10 TTUSD.*\nLeave any unfilled/);
  const verified = auth.consume({challenge, proof, session});
  assert.deepEqual(verified, {action:'order', account, terms:order});
  assert.throws(() => { verified.terms.quantity = '200'; });
  const cancel = auth.issue({action:'cancel', terms:{id:'o9'}, account, session});
  const other = auth.issue({action:'cancel', terms:{id:'o8'}, account, session});
  assert.match(wallet.describe(cancel), /CANCEL paper order o9 on TLV\/TTUSD/);
  const answer = wallet.approve(cancel);
  assert.throws(() => auth.consume({challenge:other, proof:answer, session}));
  assert.deepEqual(auth.consume({challenge:cancel, proof:answer, session}),
    {action:'cancel', account, terms:{id:'o9'}});
});

test('canonical domain, network, market, local audience, fields and validity window are mandatory', () => {
  const {auth, wallet, issue} = fixture();
  for (const bad of ['https://example.org', 'http://127.0.0.1.evil:4173', 'http://0.0.0.0:4173',
    'http://localhost:4173/path', origin + '/', origin + '?q', 'http://127.0.0.1:65536']) {
    assert.throws(() => new PaperAuth({origin:bad}));
    assert.throws(() => new PaperWallet({origin:bad}));
  }
  const challenge = issue(order);
  const raw = decode(challenge);
  for (const patch of [{domain:'talva-tx'}, {network:'mainnet'}, {chain:'1'}, {pair:'TLV/USDT'},
    {feeBps:10}, {origin:'http://localhost:4173'}, {expiresAt:raw.expiresAt + 1}, {nonce:''},
    {action:'transfer'}, {asset:'TLV'}, {terms:{...order, data:'00'}}, {terms:{...order, quantity:'1e5'}}]) {
    assert.throws(() => wallet.approve(encode({...raw, ...patch})));
  }
  for (const v of ['talva-tx', 'transfer', 'sign message', 'TPM1.Zm9v', challenge + '=', 'x'.repeat(8000)]) {
    assert.throws(() => wallet.approve(v));
  }
  const duplicate = JSON.stringify(raw).replace('{"domain":', '{"domain":"other","domain":');
  assert.throws(() => wallet.approve('TPM1.' + Buffer.from(duplicate).toString('base64url')));
  const tampered = encode({...raw, terms:{...order, price:'1.11'}});
  assert.throws(() => auth.consume({challenge:tampered, proof:wallet.approve(tampered), session}));
});

test('invalid commands, numeric coercion, unexpected terms and invalid cancel IDs fail closed', () => {
  const {auth, account, issue} = fixture();
  for (const p of ['-1', '+1', '0', '0.00', '00.1', '1.', '.01', '1.001', '1e3', '10000000', '1\n', 2, null]) {
    assert.throws(() => issue({...order, price:p}));
    assert.throws(() => issue({...order, quantity:p}));
  }
  for (const patch of [{side:'BUY'}, {type:'market'}, {to:account}, {data:'0x123'}]) {
    assert.throws(() => issue({...order, ...patch}));
  }
  for (const action of ['evm-call','withdraw','register','swap','sign','transfer','mint']) {
    assert.throws(() => auth.issue({action, account, terms:order, session}));
  }
  for (const id of ['o0', 'o01', 'o100001', 'o-1', 'o1\n', 1]) {
    assert.throws(() => auth.issue({action:'cancel', account, terms:{id}, session}));
  }
  assert.throws(() => auth.issue({...login, terms:{recipient:account}}));
  assert.throws(() => auth.issue({...login, account}));
  assert.throws(() => auth.issue({...login, session:''}));
  assert.throws(() => auth.issue({action:'order', terms:order, session}));
});

test('altered key, altered signature and noncanonical proof rejected before any account is trusted', () => {
  const {auth, wallet} = fixture();
  const challenge = auth.issue(login);
  const proof = wallet.approve(challenge);
  for (const offset of [0, 1952, 5260]) {
    const bytes = Buffer.from(proof.slice(5), 'base64url');
    bytes[offset] ^= 1;
    assert.throws(() => auth.consume({challenge, session, proof:'TPP1.' + bytes.toString('base64url')}));
  }
  for (const bad of [proof + '=', proof.slice(0,-1), 'TPP1.A', proof.replace('TPP1.', 'TPM1.'), {}]) {
    assert.throws(() => auth.consume({challenge, session, proof:bad}));
  }
  assert.equal(auth.consume({challenge, session, proof}).account, wallet.account);
});

test('expiry is exclusive, review is not approval, future and stale challenges rejected; quota recovers', t => {
  const {auth, wallet} = fixture();
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  const challenge = auth.issue(login);
  const {expiresAt} = inspectChallenge(challenge, origin);
  assert.equal(expiresAt, now + 120000);
  const proof = wallet.approve(challenge);
  wallet.describe(challenge);
  for (let i = 1; i < 32; i++) auth.issue(login);
  assert.throws(() => auth.issue(login), /Too many/);
  auth.issue({...login, session:randomBytes(32).toString('hex')});
  clock.mock.mockImplementation(() => now - 1);
  assert.throws(() => wallet.approve(challenge));
  clock.mock.mockImplementation(() => expiresAt);
  assert.throws(() => wallet.approve(challenge));
  assert.throws(() => auth.consume({challenge, proof, session}));
  assert.doesNotThrow(() => auth.issue(login));
});

test('terminal does not accept a piped approval script', () => {
  const cli = fileURLToPath(new URL('./paper-wallet.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli], {encoding:'utf8', input:'APPROVE\n', timeout:5000});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /interactive terminal/);
  assert.doesNotMatch(result.stdout, /TPP1\./);
});
