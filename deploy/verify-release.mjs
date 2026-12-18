import { createHash } from 'node:crypto';
import { lstat, realpath, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const manifestName = 'release-manifest.json';

async function verifyFreshInventory(root, expected, entries) {
  if (entries.length !== expected.size || entries.some(file => !expected.has(file.path))
    || new Set(entries.map(file => file.path)).size !== expected.size) {
    throw new Error('Fresh release manifest does not match the approved inventory.');
  }
  const missing = new Set([...expected, manifestName]);
  const directories = new Set();
  for (const file of expected) {
    for (let i = file.lastIndexOf('/'); i > 0; i = file.lastIndexOf('/', i - 1)) {
      directories.add(file.slice(0, i));
    }
  }
  async function inspect(relativeDirectory) {
    for (const name of await readdir(path.join(root, relativeDirectory))) {
      const relative = relativeDirectory ? `${relativeDirectory}/${name}` : name;
      const stat = await lstat(path.join(root, relative));
      if (stat.isSymbolicLink()) throw new Error('Unexpected link in fresh release.');
      if (stat.isDirectory()) {
        if (!directories.has(relative)) throw new Error('Unexpected directory in fresh release.');
        await inspect(relative);
      } else if (!stat.isFile() || !missing.delete(relative)) {
        throw new Error('Unexpected file in fresh release.');
      }
    }
  }
  await inspect('');
  if (missing.size) throw new Error('Fresh release is missing an approved file.');
}

export async function verifyRelease(directory, { expectedPaths } = {}) {
  const expected = expectedPaths === undefined ? null : new Set(expectedPaths);
  if (expected && !(await lstat(path.resolve(directory))).isDirectory()) {
    throw new Error('Fresh release root must be a directory.');
  }
  const root = await realpath(directory);
  const manifestFile = path.join(root, manifestName);
  const manifestStat = await lstat(manifestFile);
  if (manifestStat.isSymbolicLink()) throw new Error('Manifest must not be a link.');
  if (expected && !manifestStat.isFile()) throw new Error('Manifest must be a regular file.');
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  if (manifest.model !== 'independent-client-installation' || manifest.includesClientData !== false || ![9,10].includes(manifest.schemaVersion)
    || !Array.isArray(manifest.files) || !manifest.files.length) throw new Error('Unsupported release manifest.');
  if (expected) await verifyFreshInventory(root, expected, manifest.files);
  const seen = new Set();
  for (const file of manifest.files) {
    if (typeof file.path !== 'string' || /[\\\x00-\x1f]/.test(file.path) || file.path.startsWith('/')
      || file.path.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.'))
      || !/^(backend\/(dist\/|assets\/|package\.json$|pnpm-lock\.yaml$|client\.env\.example$)|frontend\/|schema\.sql$|INSTALL\.md$|verify-release\.mjs$)/.test(file.path)
      || /(^|\/)(node_modules|uploads|private|client-data|tests|backups)(\/|$)/i.test(file.path)
      || /\.(p12|pfx|pem|key|log|dump|zip)$/i.test(file.path) || seen.has(file.path)) throw new Error('Unsafe release inventory.');
    seen.add(file.path);
    const target = path.join(root, ...file.path.split('/'));
    const stat = await lstat(target); const actual = await realpath(target);
    const relative = path.relative(root, actual);
    if (!stat.isFile() || stat.isSymbolicLink() || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)
      || stat.size !== file.bytes || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error('Invalid release file.');
    const digest = createHash('sha256').update(await readFile(target)).digest('hex');
    if (digest !== file.sha256) throw new Error('Release integrity check failed.');
  }
  for (const required of ['backend/package.json', 'backend/pnpm-lock.yaml', 'backend/dist/client-server.js',
    'backend/dist/client-admin.js', 'backend/dist/client-check.js', 'backend/dist/client-migrate.js', 'backend/dist/client-usernames.js',
    ...(manifest.schemaVersion >= 10 ? ['backend/dist/client-unit-states.js'] : []), 'frontend/login.html', 'schema.sql']) {
    if (!seen.has(required)) throw new Error('Release is missing a required component.');
  }
  return { verified: true, version: manifest.version, files: manifest.files.length, includesClientData: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await verifyRelease(process.argv[2] || path.dirname(fileURLToPath(import.meta.url))))); }
  catch { console.error('Release verification failed. Do not install or run this package.'); process.exitCode = 1; }
}
