// The offline signer and the service check the same narrowly typed action vocabulary.
import {binding,canonical,fields,hex,publicID,requireThat} from './policy.mjs';
import {validateAction,frozen} from './ledger.mjs';
import {validatePromotion} from './staging.mjs';
import {validateMaintenance} from './operations.mjs';

export function checkAction(action,data,state) {
  if(state)requireThat(!frozen(state));
  if(action==='promote')return validatePromotion(data);
  if(action==='maintenance')return validateMaintenance(data);
  return validateAction(action,data,state);
}
export function reviewOwnerChallenge(c,policy,now=Date.now()){
  const {kid,action,issued,expires,data,sessionTag,nonce,...meta}=c;
  requireThat(canonical(meta)===canonical(binding(policy))&&kid===publicID(policy.owner)&&hex(nonce)
    &&Number.isSafeInteger(issued)&&issued<=now&&expires===issued+60000&&now<expires);
  requireThat(['login','maintenance'].includes(action)?sessionTag===null:hex(sessionTag));
  if(action==='promote')requireThat(data?.expires>now&&data.expires<=issued+300000);
  if(action==='login')requireThat(data===null);
  else if(action==='checkpoint'){fields(data,'auditRoot');requireThat(hex(data.auditRoot))}
  else checkAction(action,data,null);
  return c;
}
export function parseRequest(text){
  // The console sends compact JSON. Reject duplicate keys, ambiguous encodings and unknown material.
  let value;
  try{value=JSON.parse(text)}catch{requireThat(false)}
  requireThat(JSON.stringify(value)===text);
  return value;
}
