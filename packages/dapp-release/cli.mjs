import { createRelease, verifyRelease } from './index.mjs';
try {
  const [mode, dir, origin, genesis, pin, ...extra] = process.argv.slice(2);
  if (!dir || !origin || !genesis || extra.length || !(mode === 'plan' && pin === undefined || mode === 'verify' && pin)) {
    throw Error('Usage: node packages/dapp-release/cli.mjs plan DIRECTORY ORIGIN GENESIS\n' +
      '       node packages/dapp-release/cli.mjs verify DIRECTORY ORIGIN GENESIS REVIEWED_FINGERPRINT');
  }
  const result = await (mode === 'plan' ? createRelease(dir, origin, genesis) : verifyRelease(dir, origin, genesis, pin));
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} catch (error) {
  process.stderr.write('DApp release: ' + error.message + '\n');
  process.exitCode = 2;
}
