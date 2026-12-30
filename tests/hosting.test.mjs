import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {prepareHosting} from '../scripts/prepare-hosting.mjs';

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'parish-hosting-'));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  execFileSync(process.execPath,['scripts/build-client.mjs','examples/client-site.json',path.join(dir,'builds')]);
  return {dir,source:path.join(dir,'builds/fictional-cypress/v1'),output:path.join(dir,'packages')};
}
test('creates isolated staging upload without source manifest, secrets or working form', async t => {
  const f=await fixture(t);
  await fs.writeFile(path.join(f.source,'.env'),'NOT_FOR_EXPORT=example');
  const r=await prepareHosting(f.source,f.output);
  assert.deepEqual((await fs.readdir(r.upload)).sort(),['_headers','about.html','contact.html','index.html','services.html','site.css']);
  assert.match(await fs.readFile(path.join(r.upload,'_headers'),'utf8'),/form-action 'none'/);
  assert.equal(JSON.parse(await fs.readFile(path.join(r.output,'release.json'),'utf8')).publicDeploymentApproved,false);
  await assert.rejects(prepareHosting(f.source,f.output),{code:'EEXIST'});
});
test('rejects tampered builds and non-demo manifests before creating output', async t => {
  const f=await fixture(t);
  await fs.appendFile(path.join(f.source,'index.html'),'tampered');
  await assert.rejects(prepareHosting(f.source,f.output),/Integrity mismatch/);
  await assert.rejects(fs.access(f.output));
  const mpath=path.join(f.source,'manifest.json');
  const m=JSON.parse(await fs.readFile(mpath,'utf8'));m.demo=false;
  await fs.writeFile(mpath,JSON.stringify(m));
  await assert.rejects(prepareHosting(f.source,f.output),/Only a valid fictional/);
});
