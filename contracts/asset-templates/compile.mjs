import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Interface, getAddress, ZeroAddress } from 'ethers';
import solc from 'solc';
import { compile as compileIssuer } from '../compile.mjs';

const sourceName = 'TalvaFixedSupply.sol';
const digest = (data) => createHash('sha256').update(data).digest('hex');
export function compileFixedSupply() {
  const source = readFileSync(new URL(sourceName, import.meta.url), 'utf8');
  const result = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity', sources: { [sourceName]: { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 }, evmVersion: 'shanghai', metadata: { bytecodeHash: 'none' },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
    },
  })));
  const errors = result.errors?.filter(e => e.severity === 'error') ?? [];
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join('\n'));
  const { abi, evm } = result.contracts[sourceName].TalvaFixedSupply;
  return Object.freeze({
    id: 'public-fixed', chainId: 771811, devnetOnly: true, compiler: solc.version(),
    sourceHash: digest(source), initCodeHash: digest(Buffer.from(evm.bytecode.object, 'hex')),
    abi, bytecode: evm.bytecode.object, runtimeTemplate: evm.deployedBytecode.object,
  });
}

export function compileGovernedTestUSD() {
  return { id: 'stable-governed', chainId: 771811, ...compileIssuer() };
}

export function fixedSupplyInitCode(artifact, request) {
  const fields = ['name','symbol','decimals','supplyBaseUnits','recipient'];
  if (!request || typeof request !== 'object' || Array.isArray(request) ||
    Object.keys(request).length !== fields.length || !fields.every(f => Object.hasOwn(request, f))) {
    throw new Error('Use only name, symbol, decimals, supplyBaseUnits and recipient.');
  }
  const { name,symbol,decimals,supplyBaseUnits,recipient } = request;
  if (typeof name !== 'string' || !/^[ -~]{1,64}$/.test(name) || name !== name.trim() ||
    typeof symbol !== 'string' || !/^[A-Z][A-Z0-9]{1,9}$(?![\s\S])/.test(symbol) ||
    !Number.isInteger(decimals) || decimals < 0 || decimals > 18 ||
    typeof supplyBaseUnits !== 'string' || !/^[1-9][0-9]{0,38}$(?![\s\S])/.test(supplyBaseUnits) ||
    BigInt(supplyBaseUnits) >= (1n << 128n) ||
    typeof recipient !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(recipient) ||
    getAddress(recipient) === ZeroAddress) throw new Error('Invalid fixed-supply token configuration.');
  return '0x' + artifact.bytecode + new Interface(artifact.abi).encodeDeploy(
    [name,symbol,decimals,BigInt(supplyBaseUnits),getAddress(recipient)]).slice(2);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, file, ...rest] = process.argv.slice(2);
  if (rest.length || !['public-fixed','stable-governed'].includes(mode) || (mode === 'stable-governed' && file)) {
    process.stderr.write('Usage: node contracts/asset-templates/compile.mjs public-fixed [REQUEST.json] | stable-governed\n');
    process.exitCode = 2;
  } else {
    try {
      const artifact = mode === 'public-fixed' ? compileFixedSupply() : compileGovernedTestUSD();
      if (file) {
        const initCode = fixedSupplyInitCode(artifact, JSON.parse(readFileSync(file, 'utf8')));
        console.log(JSON.stringify({id:artifact.id, chainId:artifact.chainId, devnetOnly:true,
          status:'unsigned-init-code', initCodeHash:digest(Buffer.from(initCode.slice(2),'hex')), initCode},null,2));
      } else console.log(JSON.stringify(artifact,null,2));
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
