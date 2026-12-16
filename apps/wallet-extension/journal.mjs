import {constants,closeSync,fsyncSync,fstatSync,openSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';

const id=/^[a-f0-9]{64}$/;
function valid(record,account,genesis){
  return record&&Object.keys(record).join(',')==='genesis,account,hash,to,value,expiry,gas'&&
    Object.values(record).every(v=>typeof v==='string')&&
    record.genesis===genesis&&record.account===account&&id.test(record.hash)&&
    id.test(record.to)&&record.to!==account&&/^[1-9][0-9]{0,77}$/.test(record.value)&&BigInt(record.value)<2n**256n&&
    /^[1-9][0-9]{0,19}$/.test(record.expiry)&&BigInt(record.expiry)<2n**64n&&
    /^[1-9][0-9]{4,5}$/.test(record.gas)&&BigInt(record.gas)>=21000n&&BigInt(record.gas)<=100000n;
}
// Operator-local sidecar; never stores a signature, key, passphrase or browser credential.
export function pendingJournal(path,account,genesis){
  const flushDir=()=>{
    if(process.platform==='win32')return; // Directory durability remains unverified on Windows.
    const fd=openSync(dirname(path),'r');
    try{fsyncSync(fd)}finally{closeSync(fd)}
  };
  function read(){
    let fd;
    try{fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0))}
    catch(e){if(e.code==='ENOENT')return null;throw e}
    try{
      const s=fstatSync(fd);
      if(!s.isFile()||s.size<1||s.size>1024||(process.platform!=='win32'&&((s.mode&0o077)!==0||s.uid!==process.getuid())))throw Error('Unsafe pending journal');
      const r=JSON.parse(readFileSync(fd,'utf8'));
      if(!valid(r,account,genesis))throw Error('Invalid pending journal');
      return r;
    }finally{closeSync(fd)}
  }
  return {read,
    write(record){
      if(!valid(record,account,genesis))throw Error('Invalid pending journal');
      const fd=openSync(path,'wx',0o600);
      try{writeFileSync(fd,JSON.stringify(record));fsyncSync(fd)}finally{closeSync(fd)}
      flushDir();
    },
    clear(record){
      if(JSON.stringify(read())!==JSON.stringify(record))throw Error('Pending journal changed');
      unlinkSync(path);
      flushDir();
    }};
}
