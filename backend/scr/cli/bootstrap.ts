import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout } from 'node:process';
import { bootstrapAdmin } from '../services/usersService.js';
import { db } from '../config/database.js';
import { isInitialized } from '../auth/sessions.js';
import { usernameAccessReady, usernameValue } from '../auth/usernames.js';

export async function runBootstrapAdmin() {
  if (!stdin.isTTY || process.argv.length > 2) {
    console.error('Run this command in an interactive terminal; credentials are never accepted as command arguments.');
    process.exitCode = 1; return;
  }
  let muted = false;
  const output = new Writable({ write(chunk, _encoding, callback) { if (!muted) stdout.write(chunk); callback(); } });
  const terminal = createInterface({ input: stdin, output, terminal: true });
  const secret = async (prompt: string) => {
    stdout.write(prompt); muted = true;
    try { return await terminal.question(''); } finally { muted = false; stdout.write('\n'); }
  };
  try {
    if (await isInitialized()) throw new Error('FIRST_ADMIN_ALREADY_EXISTS');
    const username = await usernameAccessReady() ? usernameValue(await terminal.question('Unique administrator username: ')) : undefined;
    const email = await terminal.question('Administrator contact email: ');
    const full_name = await terminal.question('Full name: ');
    const password = await secret('Password (12-128 characters, hidden): ');
    if (password !== await secret('Repeat password (hidden): ')) throw new Error('PASSWORDS_DO_NOT_MATCH');
    await bootstrapAdmin({ ...(username ? { username } : {}), email, full_name, password });
    console.log('First administrator created for this installation. Sign in with the credentials you chose.');
  } catch (error: any) {
    console.error(error.message === 'FIRST_ADMIN_ALREADY_EXISTS' ? 'An administrator already exists; use authenticated account management.'
      : error.message === 'PASSWORDS_DO_NOT_MATCH' ? 'Passwords do not match.'
        : error.status && error.status < 500 ? error.message : 'Setup failed. Verify private database configuration and initialize an empty client database first.');
    process.exitCode = 1;
  } finally { terminal.close(); await db.close(); }
}
