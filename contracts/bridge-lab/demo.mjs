import assert from 'node:assert/strict';
import {createLab,quoteFee} from './lab.mjs';

assert.deepEqual(process.argv.slice(2),['--simulation'],'Use --simulation to run the local accounting exercise.');
const lab=createLab(),frames=[];
function record(step){
  const s=lab.snapshot();
  frames.push({step,alice:s.source.balances.alice,bobWrapped:s.destination.balances.bob,fees:s.fees,
    escrow:s.locked,pendingMint:s.pendingMint,pendingRelease:s.pendingRelease});
}
record('start');
const lock=lab.submit(lab.prepare('lock','alice','bob','1000000',quoteFee('lock','1000000')));
record('lock');
lab.advance('source',2);
const proof=lab.attest('lock',lock);
lab.consume('lock',proof);
assert.throws(()=>lab.consume('lock',proof),/already consumed/);
record('mint');
const burn=lab.submit(lab.prepare('burn','bob','alice','1000000','0'));
record('burn');
lab.advance('destination',8);
const receipt=lab.attest('burn',burn);
lab.pause();
assert.throws(()=>lab.consume('burn',receipt),/paused/);
lab.advance('source',12);
lab.advance('destination',12);
lab.resume();
lab.consume('burn',receipt);
assert.throws(()=>lab.consume('burn',receipt),/already consumed/);
record('release');
const final=lab.snapshot();
assert.equal(final.locked,'0');
assert.equal(final.wrapped,'0');
assert.equal(final.source.balances.alice,'99997500');
console.log(JSON.stringify({mode:final.mode,executionAvailable:final.executionAvailable,
  independentVerification:final.independentVerification,route:final.routeIdentity,
  sourceSupply:final.supply,decimals:final.decimals,duplicateMintDenied:true,duplicateReleaseDenied:true,
  pausedReleaseDenied:true,frames},null,2));
