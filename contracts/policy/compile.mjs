import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import solc from 'solc';

export function compileSpendPass() {
  const sourceName = 'policy/SpendPass.sol';
  const source = readFileSync(new URL('./SpendPass.sol', import.meta.url), 'utf8');
  const output = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity',
    sources: {[sourceName]: {content: source}},
    settings: {
      optimizer: {enabled: true, runs: 200},
      evmVersion: 'shanghai',
      metadata: {bytecodeHash: 'none'},
      outputSelection: {'*': {'*': ['abi', 'evm.bytecode.object']}},
    },
  })));
  if (output.errors?.length) throw new Error(output.errors.map(e => e.formattedMessage).join('\n'));
  const {abi, evm} = output.contracts[sourceName].SpendPass;
  const bytecode = evm.bytecode.object;
  return {
    abi, bytecode, compiler: solc.version(), devnetOnly: true,
    initCodeHash: createHash('sha256').update(Buffer.from(bytecode, 'hex')).digest('hex'),
  };
}
