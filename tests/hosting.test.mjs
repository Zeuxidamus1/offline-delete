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
  assert.deepEqual((await fs.readdir(r.upload)).sort(),['_headers','about.html','contact.html','index.html','portfolio-photos.webp','services.html','site.css']);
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

import {restoreRelease} from '../scripts/restore-release.mjs';
import {createServer} from 'node:http';
test('all six independent fictional sites build, stage and contain valid local links', async t => {
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'parish-examples-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const builds=path.join(dir,'builds'),packages=path.join(dir,'packages');
 execFileSync(process.execPath,['scripts/build-portfolio.mjs',builds,'2']);
 const ids=await fs.readdir(builds);
 assert.equal(ids.length,6);
 for(const id of ids){
  const source=path.join(builds,id,'v2');
  const staged=await prepareHosting(source,packages);
  for(const page of ['index.html','about.html','services.html','contact.html']){
   const html=await fs.readFile(path.join(staged.upload,page),'utf8');
   assert.match(html,/Fictional website example/);
   assert.doesNotMatch(html,/<form\b/);
   for(const m of html.matchAll(/href="\.\/([a-z.-]+)"/g))await fs.access(path.join(staged.upload,m[1]));
  }
  assert.match(await fs.readFile(path.join(staged.upload,'index.html'),'utf8'),/hero-photo/);
 }
});
test('restore a staged backup to a separate directory and smoke-test its served files',async t=>{
 const f=await fixture(t);
 const staged=await prepareHosting(f.source,f.output);
 const destination=path.join(f.dir,'restore');
 await restoreRelease(staged.output,destination);
 await assert.rejects(restoreRelease(staged.output,destination),{code:'EEXIST'});
 const allowed=new Set(['index.html','services.html','about.html','contact.html','site.css','portfolio-photos.webp']);
 const server=createServer(async(req,res)=>{
  const name=req.url.slice(1)||'index.html';
  if(!allowed.has(name)){res.writeHead(404).end();return}
  try{res.writeHead(200).end(await fs.readFile(path.join(destination,name)))}catch{res.writeHead(500).end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 for(const name of allowed){
  const response=await fetch(base+'/'+name);
  assert.equal(response.status,200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),await fs.readFile(path.join(destination,name)));
 }
 assert.equal((await fetch(base+'/release.json')).status,404);
 await fs.appendFile(path.join(staged.upload,'index.html'),'tampered');
 await assert.rejects(restoreRelease(staged.output,path.join(f.dir,'bad-restore')),/integrity mismatch/);
});
