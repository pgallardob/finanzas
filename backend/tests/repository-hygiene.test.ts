import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('private configuration paths are ignored without hiding distributable templates or reading their contents',()=>{
  const privatePaths=['conecnueva.txt','backend/client.env','backend/render.env','backend/.env','backend/private/render/runtime.env'];
  const paths=[...privatePaths,'deploy/client.env.example','deploy/render.env.example','frontend/login.html'];
  const result=spawnSync('git',['check-ignore','--no-index','--stdin'],{
    cwd:fileURLToPath(new URL('../../',import.meta.url)),encoding:'utf8',input:paths.join('\n')+'\n',windowsHide:true
  });
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/).sort(),privatePaths.sort());
});
