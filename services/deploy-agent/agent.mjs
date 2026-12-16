// Offline, isolated STAGING ONLY. No arbitrary paths, URLs, scripts, shell or network.
import {mkdirSync, writeFileSync, readFileSync, existsSync, lstatSync, renameSync, openSync, closeSync, unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {binding, canonical, fields, hex, id, publicID, requireThat, sha, threshold, validatePolicy} from '../control-plane/policy.mjs';

export function quorumAfterRemoval(validators,remove) {
  requireThat(Array.isArray(validators) && validators.length>0 && Array.isArray(remove));
  const wanted=new Set(remove);
  requireThat(wanted.size===remove.length);
  let total=0n, after=0n; const seen=new Set();
  for (const v of validators) {
    fields(v,'name power online');
    requireThat(typeof v.name==='string' && !!v.name && !seen.has(v.name) && typeof v.online==='boolean'
      && typeof v.power==='string' && /^[1-9][0-9]{0,30}$/.test(v.power));
    seen.add(v.name); total+=BigInt(v.power);
    if (v.online && !wanted.has(v.name)) after+=BigInt(v.power);
  }
  requireThat(remove.every(x=>seen.has(x)));
  requireThat(3n*after>2n*total,'quorum at risk');
  return {total:total.toString(),remaining:after.toString()};
}

export function releasePlan(policy,metadata,artifact,configuration,now=Date.now()) {
  validatePolicy(policy); fields(metadata,'commit revision');
  return {...binding(policy),target:'staging',resource:'local-status-canary',operation:id(),
    allowedAction:'promote-static-status',serviceName:'talva-status',migration:'none',
    issued:now,expires:now+300000,commit:metadata.commit,revision:metadata.revision,
    artifactDigest:sha(artifact),configDigest:sha(configuration),
    owner:publicID(policy.owner),releaseKeys:policy.release.map(publicID).sort(),
    releaseRequired:3,ownerRequired:1,limits:{maxArtifactBytes:8192,maxTargets:1,maxUnavailableVotingPower:'0'}};
}

export function validatePlan(policy,signed,artifact,configuration,now=Date.now()) {
  const {plan,releases,owner}=signed;
  fields(signed,'plan releases owner');
  requireThat(Buffer.isBuffer(artifact) && artifact.length>0 && artifact.length<=8192
    && Buffer.isBuffer(configuration) && configuration.length>0 && configuration.length<=256,'artifact limits');
  const {issued,operation,commit,revision}=plan;
  requireThat(Number.isSafeInteger(issued) && hex(operation) && issued<=now && now<issued+300000,'expired');
  requireThat(typeof commit==='string' && /^[a-f0-9]{40}$/.test(commit) && Number.isSafeInteger(revision) && revision>0);
  const expected=releasePlan(policy,{commit,revision},artifact,configuration,issued);
  expected.operation=operation;
  requireThat(canonical(plan)===canonical(expected),'manifest mismatch');
  const data=JSON.parse(artifact.toString('utf8')),cfg=JSON.parse(configuration.toString('utf8'));
  fields(data,'message schema'); fields(cfg,'audience refreshSeconds');
  requireThat(data.schema===1 && typeof data.message==='string' && /^[\p{L}\p{N} .,!:()_-]{1,150}$/u.test(data.message));
  requireThat(cfg.audience==='staging' && Number.isSafeInteger(cfg.refreshSeconds) && cfg.refreshSeconds>=5 && cfg.refreshSeconds<=300);
  requireThat(artifact.equals(Buffer.from(canonical(data))) && configuration.equals(Buffer.from(canonical(cfg))),'noncanonical artifact');
  threshold('release',plan,releases,policy.release,3);
  threshold('deploy',plan,[owner],[policy.owner],1);
  return {data,cfg};
}

export function activeStatus(dir,policy) {
  const envelope=JSON.parse(readFileSync(join(dir,'active.json'),'utf8'));
  const {signed,artifact,config}=envelope;
  // A historical signature remains evidence after the promotion window closes.
  const result=validatePlan(policy,signed,Buffer.from(artifact),Buffer.from(config),signed.plan.issued);
  return {revision:signed.plan.revision,...result};
}

export function promote(dir,policy,signed,artifact,config,checks,now=Date.now()) {
  // The offline administrator pins this directory, local trust policy and preflight checks.
  const s=lstatSync(dir); requireThat(s.isDirectory() && !(s.mode&0o077));
  const {plan}=signed;
  const staged=validatePlan(policy,signed,artifact,config,now);
  const lock=join(dir,'rollout.lock'), fd=openSync(lock,'wx',0o600);
  try {
    fields(checks,'backup capacity compatible healthy');
    requireThat(Object.values(checks).every(v=>v===true),'preflight');
    const active=join(dir,'active.json');
    if (existsSync(active)) requireThat(activeStatus(dir,policy).revision<plan.revision,'rollback or replay');
    const journal=join(dir,'receipts'); mkdirSync(journal,{mode:0o700,recursive:true});
    requireThat(lstatSync(journal).isDirectory());
    // Reserve the operation before promotion. An interrupted rollout requires a new plan.
    const receipt=join(journal,plan.operation);
    writeFileSync(receipt+'.authorized',canonical(signed),{mode:0o600,flag:'wx',flush:true});
    const tmp=join(dir,'.candidate-'+plan.operation);
    writeFileSync(tmp,canonical({signed,artifact:artifact.toString(),config:config.toString()}),{mode:0o600,flag:'wx',flush:true});
    const stagedBytes=JSON.parse(readFileSync(tmp,'utf8'));
    requireThat(canonical(staged)===canonical(validatePlan(policy,stagedBytes.signed,
      Buffer.from(stagedBytes.artifact),Buffer.from(stagedBytes.config),now)));
    renameSync(tmp,active);
    const outcome=activeStatus(dir,policy);
    requireThat(outcome.revision===plan.revision,'health mismatch');
    writeFileSync(receipt+'.applied',canonical({digest:sha(canonical(signed)),revision:plan.revision,at:now}),{mode:0o600,flag:'wx',flush:true});
    return outcome;
  } finally {closeSync(fd);unlinkSync(lock)}
}
