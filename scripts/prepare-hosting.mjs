// Stage only. No credentials, network calls, provider mutations or publication.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const allowedFiles = ['about.html', 'contact.html', 'index.html', 'portfolio-photos.webp', 'services.html', 'site.css'];
const digest = contents => crypto.createHash('sha256').update(contents).digest('hex');

export async function prepareHosting(versionDir, outputRoot) {
  const source = path.resolve(versionDir);
  const manifest = JSON.parse(await fs.readFile(path.join(source, 'manifest.json'), 'utf8'));
  if (!/^[a-z0-9](?:[a-z0-9-]{0,68}[a-z0-9])?$/.test(manifest.client) ||
      !Number.isSafeInteger(manifest.version) || manifest.version < 1 ||
      manifest.demo !== true) {
    throw new Error('Only a valid fictional demonstration can be prepared during staging.');
  }
  const files = Object.keys(manifest.files ?? {}).sort();
  if (JSON.stringify(files) !== JSON.stringify(allowedFiles)) throw new Error('Unexpected artifact files.');
  const contents = Object.create(null);
  for (const name of files) {
    const file = path.join(source, name);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > 25 * 1024 * 1024) throw new Error('Invalid artifact file: ' + name);
    const bytes = await fs.readFile(file);
    if (digest(bytes) !== manifest.files[name]) throw new Error('Integrity mismatch: ' + name);
    if (name.endsWith('.html') && (!bytes.includes('Fictional website example') || !bytes.includes('content="noindex"'))) {
      throw new Error('Demo safety markers missing: ' + name);
    }
    contents[name] = bytes;
  }
  // Route-level headers apply to static assets only. No working contact form in this demo.
  contents._headers = Buffer.from([
    '/*',
    '  X-Robots-Tag: noindex, nofollow',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Frame-Options: DENY',
    "  Content-Security-Policy: default-src 'self'; style-src 'self'; script-src 'none'; img-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    ''
  ].join('\n'));
  const output = path.resolve(outputRoot, manifest.client, 'v' + manifest.version);
  if (output === source || output.startsWith(source + path.sep) || source.startsWith(output + path.sep)) throw new Error('Source and output must be separate.');
  await fs.mkdir(path.dirname(output), {recursive:true});
  // Never overwrite or remove an existing deployment/backup.
  await fs.mkdir(output);
  try {
    const upload = path.join(output, 'upload');
    await fs.mkdir(upload);
    const hashes = Object.fromEntries(Object.entries(contents).map(([name, bytes]) => [name, digest(bytes)]));
    for (const [name, bytes] of Object.entries(contents)) await fs.writeFile(path.join(upload, name), bytes, {flag:'wx'});
    // Metadata stays outside the browser-served directory.
    await fs.writeFile(path.join(output, 'release.json'), JSON.stringify({
      provider:'cloudflare-pages', projectSuggestion:'pd-demo-' + manifest.client.slice(0,45),
      version:manifest.version, demo:true, publicDeploymentApproved:false, files:hashes
    }, null, 2), {flag:'wx'});
    for (const [name, hash] of Object.entries(hashes)) {
      if (digest(await fs.readFile(path.join(upload,name))) !== hash) throw new Error('Copy verification failed: ' + name);
    }
    return {output, upload, hashes};
  } catch (err) {
    // Only our newly-created directory may be removed on failure.
    await fs.rm(output, {recursive:true, force:true});
    throw err;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [versionDir, outputRoot='hosting-artifacts'] = process.argv.slice(2);
  if (!versionDir) throw new Error('Usage: node scripts/prepare-hosting.mjs <demo-version-directory> [output-root]');
  const result = await prepareHosting(versionDir, outputRoot);
  console.log('Verified staging upload folder:', result.upload);
  console.log('No network requests, DNS changes or deployments performed.');
}
