import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {portfolio} from '../public/portfolio.js';

const [output='client-builds',versionArg='1']=process.argv.slice(2);
const version=Number(versionArg);
if(!Number.isSafeInteger(version)||version<1)throw Error('Version must be a positive integer.');
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'parish-portfolio-'));
const ids={barber:'fictional-oak-iron',landscape:'fictional-cypress',auto:'fictional-precision',restaurant:'fictional-sunday-table',construction:'fictional-gulfline',professional:'fictional-willow'};
try{
 for(const p of portfolio){
  const c={id:ids[p.slug],version,name:p.name,tagline:p.headline,description:p.tag,industry:p.type,services:p.services,details:p.details,about:p.about,hours:p.hours,serviceArea:p.area,theme:p.slug,domain:ids[p.slug]+'.example',photo:p.photo,section:p.section,cta:p.cta,demo:true};
  const input=path.join(tmp,p.slug+'.json');
  await fs.writeFile(input,JSON.stringify(c));
  const result=spawnSync(process.execPath,['scripts/build-client.mjs',input,output],{stdio:'inherit'});
  if(result.status!==0)throw Error('Could not build '+p.slug);
 }
}finally{await fs.rm(tmp,{recursive:true,force:true})}
