import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import solc from 'solc';


export const metadata = 'TALVA|talva-devnet-1|Talva Test USD|TTUSD|6|test-only|no-backing|immutable|2-of-3|v1';
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function compile(vault = false) {
  const sourceName = vault ? 'vaults/TimedVault.sol' : 'issuer/TalvaTestUSD.sol';
  const source = readFileSync(new URL(sourceName, import.meta.url), 'utf8');
  const settings = {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'shanghai', metadata: { bytecodeHash: 'none' },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences'] } }
  };
  const result = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity', sources: { [sourceName]: { content: source } }, settings
  })));
  if (result.errors?.length) throw Error(result.errors.map(e => e.formattedMessage).join('\n'));
  const { abi, evm } = result.contracts[sourceName][vault ? 'TimedVault' : 'TalvaTestUSD'];
  const bytecode = evm.bytecode.object;
  return { abi, bytecode, sourceName, compiler: solc.version(), settings,
    initCodeHash: hash(Buffer.from(bytecode, 'hex')), sourceHash: hash(source),
    ...(vault ? {defaultEnabled:false} : {metadata, metadataHash:hash(metadata)}), devnetOnly: true,
    runtimeTemplate: evm.deployedBytecode.object, immutableReferences: evm.deployedBytecode.immutableReferences };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const artifact = compile();
  const dest = new URL('build/', import.meta.url);
  mkdirSync(dest, { recursive: true });
  writeFileSync(new URL('TTUSD.json', dest), JSON.stringify(artifact, null, 2) + '\n');
  writeFileSync(new URL('TimedVault.json',dest),JSON.stringify(compile(true),null,2)+'\n');
  console.log(JSON.stringify({ compiler: artifact.compiler, sha256InitCode: artifact.initCodeHash }));
}
