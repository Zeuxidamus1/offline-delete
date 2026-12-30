// Restore a verified demonstration release to a new local directory, never in place.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
const files=['_headers','about.html','contact.html','index.html','portfolio-photos.webp','services.html','site.css'];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');

export async function restoreRelease(source, destination){
 const root=path.resolve(source),dest=path.resolve(destination);
 if(dest===root||dest.startsWith(root+path.sep)||root.startsWith(dest+path.sep))throw Error('Restore destination must be a separate directory.');
 const release=JSON.parse(await fs.readFile(path.join(root,'release.json'),'utf8'));
 if(release.demo!==true||release.publicDeploymentApproved!==false||JSON.stringify(Object.keys(release.files||{}).sort())!==JSON.stringify(files))throw Error('Invalid staged release manifest.');
 const data={};
 for(const file of files){
  const from=path.join(root,'upload',file);
  if(!(await fs.lstat(from)).isFile())throw Error('Invalid release file: '+file);
  data[file]=await fs.readFile(from);
  if(hash(data[file])!==release.files[file])throw Error('Release integrity mismatch: '+file);
 }
 await fs.mkdir(dest); // Fails if it exists; never overwrites a site.
 try{
  for(const file of files)await fs.writeFile(path.join(dest,file),data[file],{flag:'wx'});
  for(const file of files)if(hash(await fs.readFile(path.join(dest,file)))!==release.files[file])throw Error('Restore verification failed: '+file);
 }catch(e){await fs.rm(dest,{recursive:true,force:true});throw e}
 return dest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [source,destination]=process.argv.slice(2);
 if(!source||!destination)throw Error('Usage: node scripts/restore-release.mjs <release-directory> <new-local-directory>');
 console.log('Verified local restore:',await restoreRelease(source,destination));
}
