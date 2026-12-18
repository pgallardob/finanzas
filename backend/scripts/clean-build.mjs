import { rmSync } from 'node:fs';

// Only generated output in this package; never resolve a caller-supplied path.
rmSync(new URL('../dist/', import.meta.url), { recursive: true, force: true });
