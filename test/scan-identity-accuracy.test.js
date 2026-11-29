import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('both manual and scheduled indexed scans require primary-name evidence',()=>{
  for(const path of ['supabase/functions/privacy-scan/index.ts',
    'supabase/functions/monitoring-run/index.ts']){
    const source=read(path);
    assert.ok(source.includes('matchIndexedCandidate(result,profile,site)'),path);
    assert.ok(source.includes('match_evidence:candidate.match_evidence'),path);
    assert.ok(!source.includes('snippet.includes(profile.first_name'),path);
    assert.ok(source.includes('match_version:2'),path);
    assert.ok(source.includes('legacy_unverified'),path);
    assert.ok(source.includes('update({match_evidence:candidate.match_evidence})'),path);
  }
});

test('old unreviewed results are not counted as current exposures',()=>{
  const src=read('pages/auth.js');
  assert.ok(src.includes("match_evidence,detected_at"));
  assert.ok(src.includes("older-scan-results"));
  assert.ok(src.includes("legacy_unverified"));
  assert.ok(src.includes("latest?.match_version===2"));
  assert.ok(src.includes("No current possible matches"));
  const build=read('build-pages.mjs');
  const match=build.match(/const appPages = (\{.*\});\n/);
  assert.ok(match);
  const scan=JSON.parse(match[1])['scan-results'];
  assert.ok(scan.includes('id="older-scan-results"'));
  assert.ok(scan.includes('id="older-findings-list"'));
  assert.ok(scan.includes('Possible Listings'));
});

test('user-supplied links are not treated as indexed name matches',()=>{
  const manual=read('supabase/functions/add-manual-listing/index.ts');
  assert.ok(manual.includes('match_evidence:"customer_link"'));
});
