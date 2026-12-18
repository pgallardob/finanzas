import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, realpath, open, readdir, readFile, mkdir, copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyRelease } from '../../deploy/verify-release.mjs';
import { fixedCopies, runtimeInputs } from './client-release-inputs.mjs';

const run = promisify(execFile);
const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const forbiddenDirectory = new Set(['node_modules', 'uploads', 'private', 'client-data', 'coverage', 'test-results', 'backups']);
const symlinkError = 'Symbolic links are not allowed in a client release.';
const metadataPath = 'backend/package.json';
const expectedPaths = [...runtimeInputs, ...fixedCopies.map(([, destination]) => destination), metadataPath];

export async function packageClient(sourceRoot, outputDirectory, { archive = true } = {}) {
  const sourcePath = path.resolve(sourceRoot);
  if ((await lstat(sourcePath)).isSymbolicLink()) throw new Error(symlinkError);
  const source = await realpath(sourcePath);
  const output = path.join(await realpath(path.dirname(path.resolve(outputDirectory))), path.basename(outputDirectory));
  const relative = path.relative(source, output);
  if (relative === '' || !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)) throw new Error('Output must be outside the working source tree.');
  await mkdir(output, { mode: 0o700 }); // Never overwrite or delete an existing user's directory.
  async function sourceStat(relativeSource) {
    try { return await lstat(path.join(source, relativeSource)); }
    catch (error) {
      if (error.code === 'ENOENT') throw new Error(`Missing release input: ${relativeSource}`);
      throw error;
    }
  }
  function requireDirectory(stat, relativeSource) {
    if (stat.isSymbolicLink()) throw new Error(symlinkError);
    if (!stat.isDirectory()) throw new Error(`Release input ancestor is not a directory: ${relativeSource}`);
  }
  for (const directory of ['backend', 'deploy']) requireDirectory(await sourceStat(directory), directory);

  // Inspect the same source trees for links as before, but never read unlisted files.
  const missing = new Set(runtimeInputs);
  async function inspectTree(relativeSource, directoryRequired = false) {
    const stat = await sourceStat(relativeSource);
    if (stat.isSymbolicLink()) throw new Error(symlinkError);
    if (directoryRequired) requireDirectory(stat, relativeSource);
    if (missing.has(relativeSource)) {
      if (!stat.isFile()) throw new Error(`Release input is not a regular file: ${relativeSource}`);
      missing.delete(relativeSource);
    }
    if (stat.isDirectory()) {
      for (const item of (await readdir(path.join(source, relativeSource))).sort()) {
        if (item.startsWith('.') || forbiddenDirectory.has(item.toLowerCase())) continue;
        await inspectTree(`${relativeSource}/${item}`);
      }
    }
  }
  for (const directory of ['backend/dist', 'backend/assets', 'frontend']) await inspectTree(directory, true);
  if (missing.size) throw new Error(`Missing release input: ${missing.values().next().value}`);

  const files = [];
  async function record(destination) {
    const bytes = await readFile(path.join(output, destination));
    files.push({ path: destination, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  async function copy(input, destination) {
    const outputFile = path.join(output, destination);
    await mkdir(path.dirname(outputFile), { recursive: true });
    await copyFile(path.join(source, input), outputFile);
    await record(destination);
  }
  for (const file of runtimeInputs) await copy(file, file);
  for (const [input, destination] of fixedCopies) {
    if (!(await sourceStat(input)).isFile()) throw new Error('A required release input is not a regular file.');
    await copy(input, destination);
  }
  if (!(await sourceStat(metadataPath)).isFile()) throw new Error('Release metadata must be a regular file.');
  const metadata = JSON.parse(await readFile(path.join(source, metadataPath), 'utf8'));
  metadata.main = 'dist/client-server.js';
  metadata.scripts = { start: 'node dist/client-server.js', 'auth:bootstrap': 'node dist/client-admin.js',
    'client:check': 'node dist/client-check.js', 'db:migrate:usernames': 'node dist/client-migrate.js', 'db:migrate:unit-states-catalog': 'node dist/client-unit-states.js', 'auth:usernames': 'node dist/client-usernames.js' };
  await writeFile(path.join(output, metadataPath), JSON.stringify(metadata, null, 2) + '\n');
  await record(metadataPath);
  const manifest = { product: 'Administrador Condominio', version: metadata.version, schemaVersion: 10,
    model: 'independent-client-installation', status: 'candidate', requiresEnvironmentValidation: true,
    includesClientData: false, files: files.sort((a, b) => a.path.localeCompare(b.path)) };
  await writeFile(path.join(output, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await verifyRelease(output, { expectedPaths });
  let archivePath;
  if (archive) {
    archivePath = output + '.tar.gz';
    const reserved = await open(archivePath, 'wx', 0o600); await reserved.close();
    // Archive only the reviewed inventory, never an extra file added later.
    // Use a relative archive path so tar does not interpret a Windows drive as a remote host.
    await run(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-czf', `../${path.basename(archivePath)}`, '--',
      ...manifest.files.map(file => file.path), 'release-manifest.json'], { cwd: output });
  }
  return { output, archive: archivePath, version: metadata.version, files: files.length, includesClientData: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 4 || process.argv[2] !== '--out') throw new Error('Use --out with a new directory outside the repository.');
    console.log(JSON.stringify(await packageClient(projectRoot, process.argv[3])));
  } catch { console.error('Client packaging failed. Output may be incomplete; no existing directory was overwritten.'); process.exitCode = 1; }
}
