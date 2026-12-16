import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

const digest = value => createHash('sha256').update(value).digest('hex');
const hex32 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) && !/^0+$/.test(value);
const token = /^[a-z0-9][a-z0-9._-]{0,59}$/;
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/;
const extension = /\.(?:html|css|js|mjs|json|png|jpg|jpeg|webp|avif|ico|woff2)$/;
const perFile = 4 * 1024 * 1024;
const perApp = 24 * 1024 * 1024;
function requireThat(condition, message) { if (!condition) throw Error(message); }
export function validateOrigin(origin) {
  requireThat(typeof origin === 'string' && origin.length <= 256, 'Expected one exact application origin');
  const url = new URL(origin);
  requireThat(url.origin === origin && !url.username && !url.password &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) >= 1024)),
  'Use an exact HTTPS origin or an explicit numeric loopback development port');
  return origin;
}
function hashValue(body) { return digest('TALVA/dapp-release/v1\0' + JSON.stringify(body)); }
export async function createRelease(bundleDir, origin, genesis) {
  validateOrigin(origin);
  requireThat(hex32(genesis), 'Expected an independently obtained devnet genesis fingerprint');
  const root = resolve(bundleDir);
  requireThat((await lstat(root)).isDirectory() && await realpath(root) === root, 'Expected a real bundle directory without symbolic links');
  requireThat(typeof constants.O_NOFOLLOW === 'number', 'This platform does not provide the required no-follow file open');
  const files = [];
  let entries = 0, total = 0;
  async function collect(dir, prefix, depth) {
    requireThat(depth <= 6, 'Bundle nesting limit exceeded');
    const names = (await readdir(dir)).sort();
    for (const name of names) {
      requireThat(++entries <= 192 && token.test(name) && !reserved.test(name) && !name.endsWith('.'),
        'Bundle entry is unsupported or entry limit exceeded');
      const full = resolve(dir, name), path = prefix + name, stat = await lstat(full);
      if (stat.isDirectory()) {
        requireThat(await realpath(full) === full, 'Directory link not permitted');
        await collect(full, path + '/', depth + 1);
        continue;
      }
      requireThat(stat.isFile() && stat.nlink === 1 && extension.test(name) && stat.size <= perFile && total + stat.size <= perApp,
        'Unsupported static file or size limit exceeded');
      const handle = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const opened = await handle.stat();
        requireThat(opened.isFile() && opened.nlink === 1 && opened.ino === stat.ino && opened.dev === stat.dev && opened.size === stat.size,
          'File changed during bundle scan');
        const bytes = Buffer.alloc(opened.size + 1);
        let read = 0;
        while (read < bytes.length) {
          const count = (await handle.read(bytes, read, bytes.length - read, read)).bytesRead;
          if (!count) break;
          read += count;
        }
        const end = await handle.stat();
        requireThat(read === opened.size && end.size === opened.size && end.mtimeMs === opened.mtimeMs &&
          end.ctimeMs === opened.ctimeMs, 'File changed during bundle scan');
        total += read;
        files.push({ path, size: read, sha256: digest(bytes.subarray(0, read)) });
      } finally { await handle.close(); }
    }
  }
  await collect(root, '', 0);
  requireThat(files.some(file => file.path === 'index.html' && file.size), 'Expected nonempty root index.html');
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const body = { version:1, purpose:'devnet-static-app-integrity-only', network:'talva-devnet-1', chainId:771811,
    genesis, origin, files, totalBytes:total, authorized:false, published:false };
  return { ...body, fingerprint:hashValue(body) };
}
export async function verifyRelease(dir, origin, genesis, trustedFingerprint) {
  requireThat(hex32(trustedFingerprint), 'Expected a separately retained release fingerprint');
  const release = await createRelease(dir, origin, genesis);
  requireThat(release.fingerprint === trustedFingerprint, 'Bundle, genesis or origin differs from the reviewed release');
  return release;
}
