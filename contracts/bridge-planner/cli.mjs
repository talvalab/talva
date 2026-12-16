import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { planRoute, reviewRoute } from './plan.mjs';

const MAX_INPUT_BYTES = 32768;
function read(path) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_INPUT_BYTES) throw new Error('bounded regular JSON file required');
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (offset !== stat.size) throw new Error('input size changed while reading');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset)));
  } finally {
    closeSync(fd);
  }
}

try {
  const [command, pinPath, requestPath, fingerprint, ...extra] = process.argv.slice(2);
  if (!pinPath || !requestPath || extra.length ||
      !((command === 'plan' && fingerprint === undefined) ||
        (command === 'review' && fingerprint !== undefined))) {
    throw new Error('usage: cli.mjs plan PINS.json REQUEST.json | review PINS.json REQUEST.json EXPECTED_POLICY_FINGERPRINT');
  }
  const pins = read(pinPath);
  const request = read(requestPath);
  const plan = command === 'plan' ? planRoute(request, pins) : reviewRoute(request, pins, fingerprint);
  console.log(JSON.stringify(plan, null, 2));
} catch (error) {
  console.error(error instanceof SyntaxError ? 'invalid input JSON' : error.message);
  process.exitCode = 2;
}
