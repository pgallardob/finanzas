import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, realpath, open, readdir, readFile, mkdir, copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyRelease } from '../../deploy/verify-release.mjs';

const run = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const forbiddenDirectory = new Set(['node_modules', 'uploads', 'private', 'client-data', 'coverage', 'test-results', 'backups']);
const allowedExtensions = new Set(['.html', '.js', '.json', '.css', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.ico', '.ttf', '.woff', '.woff2', '.ofl']);
const privateExtensions = new Set(['.p12', '.pfx', '.pem', '.key', '.jks', '.p8', '.keystore', '.dump', '.log']);

export async function packageClient(sourceRoot, outputDirectory, { archive = true } = {}) {
  const source = await realpath(path.resolve(sourceRoot));
  const output = path.join(await realpath(path.dirname(path.resolve(outputDirectory))), path.basename(outputDirectory));
  const relative = path.relative(source, output);
  if (relative === '' || !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)) throw new Error('Output must be outside the working source tree.');
  await mkdir(output, { mode: 0o700 }); // Never overwrite or delete an existing user's directory.
  const files = [];
  async function copy(relativeSource, relativeDestination) {
    const input = path.join(source, relativeSource); const stat = await lstat(input);
    if (stat.isSymbolicLink()) throw new Error('Symbolic links are not allowed in a client release.');
    if (stat.isDirectory()) {
      for (const item of (await readdir(input)).sort()) {
        if (item.startsWith('.') || forbiddenDirectory.has(item.toLowerCase())) continue;
        await copy(path.join(relativeSource, item), path.join(relativeDestination, item));
      }
    } else if (stat.isFile()) {
      const filename = path.basename(input);
      const extension = path.extname(filename).toLowerCase();
      if (privateExtensions.has(extension)) return;
      const license = /LICENSE|COPYING|OFL/i.test(filename) && ['', '.txt', '.md', '.ofl'].includes(extension);
      const publicManual = relativeSource.split(path.sep).join('/') === 'frontend/manual/condominio-manual-de-uso.pdf';
      if (filename.startsWith('.') || !(allowedExtensions.has(extension) || license || publicManual)) return;
      if (relativeSource.startsWith(path.join('backend', 'assets') + path.sep) && ['.js', '.json', '.html', '.css'].includes(extension)) return;
      if (extension === '.json' && filename !== 'package.json') return;
      const destination = path.join(output, relativeDestination);
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(input, destination);
      const bytes = await readFile(destination);
      files.push({ path: relativeDestination.split(path.sep).join('/'), bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex') });
    }
  }
  for (const directory of ['backend/dist', 'backend/assets', 'frontend']) await copy(directory, directory);
  for (const [input, destination] of [['schema.sql', 'schema.sql'], ['backend/pnpm-lock.yaml', 'backend/pnpm-lock.yaml'],
    ['deploy/INSTALL.md', 'INSTALL.md'], ['deploy/client.env.example', 'backend/client.env.example'],
    ['deploy/verify-release.mjs', 'verify-release.mjs']]) {
    const stat = await lstat(path.join(source, input));
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('A required release input is not a regular file.');
    await mkdir(path.dirname(path.join(output, destination)), { recursive: true });
    await copyFile(path.join(source, input), path.join(output, destination));
    const bytes = await readFile(path.join(output, destination));
    files.push({ path: destination, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  const packageStat = await lstat(path.join(source, 'backend/package.json'));
  if (!packageStat.isFile() || packageStat.isSymbolicLink()) throw new Error('Release metadata must be a regular file.');
  const metadata = JSON.parse(await readFile(path.join(source, 'backend/package.json'), 'utf8'));
  metadata.main = 'dist/client-server.js';
  metadata.scripts = { start: 'node dist/client-server.js', 'auth:bootstrap': 'node dist/client-admin.js',
    'client:check': 'node dist/client-check.js', 'db:migrate:usernames': 'node dist/client-migrate.js', 'db:migrate:unit-states-catalog': 'node dist/client-unit-states.js', 'auth:usernames': 'node dist/client-usernames.js' };
  await writeFile(path.join(output, 'backend/package.json'), JSON.stringify(metadata, null, 2) + '\n');
  const packageBytes = await readFile(path.join(output, 'backend/package.json'));
  files.push({ path: 'backend/package.json', bytes: packageBytes.length, sha256: createHash('sha256').update(packageBytes).digest('hex') });
  const manifest = { product: 'Administrador Condominio', version: metadata.version, schemaVersion: 10,
    model: 'independent-client-installation', status: 'candidate', requiresEnvironmentValidation: true,
    includesClientData: false, files: files.sort((a, b) => a.path.localeCompare(b.path)) };
  await writeFile(path.join(output, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await verifyRelease(output);
  let archivePath;
  if (archive) {
    archivePath = output + '.tar.gz';
    const reserved = await open(archivePath, 'wx', 0o600); await reserved.close();
    // Archive only the reviewed inventory, never an extra file added later.
    await run(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-czf', archivePath, '-C', output, '--',
      ...manifest.files.map(file => file.path), 'release-manifest.json']);
  }
  return { output, archive: archivePath, version: metadata.version, files: files.length, includesClientData: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 4 || process.argv[2] !== '--out') throw new Error('Use --out with a new directory outside the repository.');
    console.log(JSON.stringify(await packageClient(projectRoot, process.argv[3])));
  } catch { console.error('Client packaging failed. Output may be incomplete; no existing directory was overwritten.'); process.exitCode = 1; }
}
