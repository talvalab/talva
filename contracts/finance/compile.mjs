import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import solc from 'solc';

export const programs = ['TalvaSwap','TalvaLend','TalvaFlow','TalvaID','TalvaGrant'];

export function compileFinance() {
  const files = ['asset-templates/TalvaFixedSupply.sol','consumer/DevnetAccounts.sol',
    'finance/TestAsset.sol', ...programs.map(name => 'finance/'+name+'.sol')];
  const sources = Object.fromEntries(files.map(name => [name, {
    content: readFileSync(new URL('../'+name,import.meta.url),'utf8'),
  }]));
  const settings = {
    optimizer:{enabled:true,runs:200}, evmVersion:'shanghai', metadata:{bytecodeHash:'none'},
    outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}},
  };
  const result = JSON.parse(solc.compile(JSON.stringify({language:'Solidity', sources, settings})));
  if (result.errors?.length) throw Error(result.errors.map(e=>e.formattedMessage).join('\n'));
  const names = ['TalvaFixedSupply', ...programs];
  return Object.fromEntries(names.map((name,i) => {
    const { abi, evm } = result.contracts[(i===0?'asset-templates':'finance')+'/'+name+'.sol'][name];
    const bytecode = evm.bytecode.object;
    return [name,{ abi, bytecode, chainId:771811, devnetOnly:true, compiler:solc.version(),
      initCodeHash:createHash('sha256').update(bytecode,'hex').digest('hex') }];
  }));
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const artifacts = compileFinance();
  const name = process.argv[2];
  if (name && !Object.hasOwn(artifacts,name)) throw Error('Unknown development contract');
  const summary = Object.entries(artifacts).map(([name,{initCodeHash}])=>({name,initCodeHash}));
  console.log(JSON.stringify(name ? artifacts[name] : summary,null,2));
}
