import test from 'node:test';
import assert from 'node:assert/strict';
import { matchIndexedCandidate } from '../supabase/functions/_shared/candidate-match.js';
const site={slug:'fastpeoplesearch',domain:'fastpeoplesearch.com'};
const profile={first_name:'Jacob',last_name:'Russo',city:'New Iberia',state:'LA'};
const match=(url,title,content='',which=site,p=profile)=>
  matchIndexedCandidate({url,title,content},p,which);

test('never use unrelated people whose snippet mentions the customer',()=>{
 const unrelated=match(
  'https://www.fastpeoplesearch.com/people/megan-picard',
  "Research Megan Picard's Public Records, We are 100% Free!",
  'RELATIVES: Jacob Russo; somewhere in Louisiana');
 assert.equal(unrelated,null);
 assert.equal(match('https://www.fastpeoplesearch.com/people/megan-picard',
   'Megan Picard, 37, Wisconsin','Jacob Russo is mentioned in the page'),null);
 assert.equal(match('https://www.fastpeoplesearch.com/people/megan-picard',
   'Public Records for Megan Picard','Jacob Russo is a relative'),null);
});

test('full adjacent name is required in listing identity, not unrelated text',()=>{
 assert.equal(match('https://www.fastpeoplesearch.com/person/45873',
   'Records about relatives','Jacob is a relative of Russo'),null);
 assert.equal(match('https://www.fastpeoplesearch.com/person/45873',
   'Jacob Russom - People Search',''),null);
 assert.equal(match('https://www.fastpeoplesearch.com/person/45873',
   'News about Jacob and nearby Russo neighbors',''),null);
});

test('accept primary title identity as possible candidate only',()=>{
 const candidate=match('https://www.fastpeoplesearch.com/person/4348318',
  'Jacob Russo - Phone and Address');
 assert.deepEqual(candidate,{
  url:'https://www.fastpeoplesearch.com/person/4348318',
  match_evidence:'primary_title'
 });
 assert.equal(match('https://www.fastpeoplesearch.com/person/4348318',
  "Research Jacob Russo's Public Records").match_evidence,'primary_title');
});

test('profile URL name can support a candidate when title is generic',()=>{
 const m=match('https://www.fastpeoplesearch.com/people/jacob-russo/ab12?src=index#t',
  'People records and directory');
 assert.equal(m.match_evidence,'profile_url');
 assert.equal(m.url,'https://www.fastpeoplesearch.com/people/jacob-russo/ab12?src=index');
 assert.equal(match('https://www.fastpeoplesearch.com/people/jacob-russo',
  'Megan Picard - Public Records'),null);
 assert.equal(match('https://www.fastpeoplesearch.com/people/jacob-russo',
  'Public Records','NAME: Megan Picard\\nBORN: Aug 1989'),null);
});

test('accept single initial only between first and last name',()=>{
 assert.equal(match('https://www.fastpeoplesearch.com/people/jacob-a-russo',
 'Unknown records').match_evidence,'profile_url');
 assert.equal(match('https://www.fastpeoplesearch.com/people/jacob-russom',
 'Unknown records'),null);
});

test('reject off-domain, general search pages, invalid URL and credential URLs',()=>{
 assert.equal(match('https://unrelated.com/people/jacob-russo','Jacob Russo'),null);
 assert.equal(match('https://fastpeoplesearch.com.evil.org/people/jacob-russo','Jacob Russo'),null);
 assert.equal(match('http://fastpeoplesearch.com/people/jacob-russo','Jacob Russo'),null);
 assert.equal(match('https://user:password@fastpeoplesearch.com/people/jacob-russo','Jacob Russo'),null);
 assert.equal(match('https://www.fastpeoplesearch.com/search/jacob-russo','Jacob Russo'),null);
 assert.equal(match('broken','Jacob Russo'),null);
});

test('Whitepages requires its specific profile URL shape',()=>{
 const whitepages={slug:'whitepages',domain:'whitepages.com'};
 assert.equal(match('https://www.whitepages.com/name/Jacob-Russo/LA','Jacob Russo','',whitepages),null);
 assert.equal(match('https://www.whitepages.com/name/Jacob-Russo/LA/a12b34c56','Jacob Russo','',whitepages)?.match_evidence,'primary_title');
});
