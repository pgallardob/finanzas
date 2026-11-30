import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const testTemporaryRoot = path.join(os.tmpdir(), 'condominio-tests');
await mkdir(testTemporaryRoot, { recursive: true, mode: 0o700 });
