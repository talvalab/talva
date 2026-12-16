import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, mkdir, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRelease, verifyRelease, validateOrigin} from './index.mjs';

const genesis = 'a'.repeat(64), origin = 'https://app.example.test';
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'talva-dapp-review-'));
  t.after(() => rm(root, {force:true, recursive:true}));
  await writeFile(join(root, 'index.html'), '<!doctype html><title>Dev app</title>');
  return root;
}
test('stable manifest covers exactly named static bytes and explicitly authorizes nothing', async t => {
  const root = await fixture(t);
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'assets', 'style.css'), 'body{color:black}');
  const a = await createRelease(root, origin, genesis);
  assert.deepEqual(a.files.map(x => x.path), ['assets/style.css','index.html']);
  assert.equal(a.authorized, false);
  assert.equal(a.published, false);
  assert.deepEqual(await verifyRelease(root, origin, genesis, a.fingerprint), a);
});
test('different bytes, app origins or genesis do not inherit approval', async t => {
  const root = await fixture(t);
  const {fingerprint} = await createRelease(root, origin, genesis);
  await assert.rejects(verifyRelease(root, origin, 'b'.repeat(64), fingerprint), /differs/);
  await assert.rejects(verifyRelease(root, 'https://another.example.test', genesis, fingerprint), /differs/);
  await writeFile(join(root, 'index.html'), 'other bytes');
  await assert.rejects(verifyRelease(root, origin, genesis, fingerprint), /differs/);
});
test('no HTTP over network, credentials, paths, origin aliases or null origins', () => {
  assert.equal(validateOrigin('http://127.0.0.1:4173'), 'http://127.0.0.1:4173');
  for (const url of ['http://app.example.test','https://u:p@app.example.test',
    'https://app.example.test/','http://localhost:4173','http://127.0.0.1','https://app.example.test:443',
    'file:///test','null']) assert.throws(() => validateOrigin(url));
});
test('no symlinks or unrelated secret/config file formats', async t => {
  const root = await fixture(t);
  await symlink('index.html', join(root,'other.html'));
  await assert.rejects(createRelease(root, origin, genesis), /Unsupported/);
  await rm(join(root,'other.html'));
  await writeFile(join(root,'.env'),'example');
  await assert.rejects(createRelease(root, origin, genesis), /unsupported/);
});
test('memory bound and canonical nonzero genesis are enforced', async t => {
  const root = await fixture(t);
  await assert.rejects(createRelease(root, origin, '0'.repeat(64)), /genesis/);
  await writeFile(join(root, 'asset.png'), Buffer.alloc(4 * 1024 * 1024 + 1));
  await assert.rejects(createRelease(root, origin, genesis), /size limit/);
});
