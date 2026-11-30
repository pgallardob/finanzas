import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { testTemporaryRoot } from './temporaryDirectory.js';

test('fixture scratch storage has a project-owned parent and unique directories ready for use', async () => {
  assert.equal(path.basename(testTemporaryRoot), 'condominio-tests');
  const first = await mkdtemp(path.join(testTemporaryRoot, 'directory-check-'));
  const second = await mkdtemp(path.join(testTemporaryRoot, 'directory-check-'));
  try {
    assert.notEqual(first, second);
    assert.equal(path.dirname(first), testTemporaryRoot);
    await writeFile(path.join(first, 'fixture.txt'), 'Isolated temporary fixture');
    assert.equal(await readFile(path.join(first, 'fixture.txt'), 'utf8'), 'Isolated temporary fixture');
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});
