import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import solc from 'solc';

export function buildAutomation(){
  const names=['TalvaDAO','TalvaIntent'];
  const files=['consumer/DevnetAccounts.sol',...names.map(name=>'automation/'+name+'.sol')];
  const sources=Object.fromEntries(files.map(file=>[file,{
    content:readFileSync(new URL('../'+file,import.meta.url),'utf8')
  }]));
  const settings={
    optimizer:{enabled:true,runs:200},evmVersion:'shanghai',metadata:{bytecodeHash:'none'},
    outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}
  };
  const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings})));
  if(result.errors?.length)throw Error(result.errors.map(e=>e.formattedMessage).join('\n'));
  return Object.fromEntries(names.map(name=>{
    const {abi,evm}=result.contracts['automation/'+name+'.sol'][name];
    const bytecode=evm.bytecode.object;
    return [name,{abi,bytecode,runtime:evm.deployedBytecode.object,compiler:solc.version(),
      initCodeHash:createHash('sha256').update(bytecode,'hex').digest('hex'),chainId:771811,devnetOnly:true}];
  }));
}
