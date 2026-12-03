import assert from "node:assert/strict";
import {chromium} from "playwright";
// Synthetic only: third-party restrictions must block automated preparation.
const URL="https://fixture.privacyducks.invalid/review-only";
const browser=await chromium.launch({headless:true});
try{
 const ctx=await browser.newContext({serviceWorkers:"block",acceptDownloads:false,permissions:[]});
 let served=0,blocked=0;
 await ctx.route("**/*",async route=>{if(route.request().url()===URL&&route.request().method()==="GET"){served++;return route.fulfill({status:200,contentType:"text/html",body:'<form action="/submit" method="post"><label>Fictional name<input id="name"></label><label><input type="checkbox">I am the consumer</label><button>Submit</button></form>'});}blocked++;return route.abort();});
 const page=await ctx.newPage();await page.goto(URL);
 // Never fill or submit if the reviewed policy limits third-party operation.
 const result=await prepareReviewOnly(page,{fixtureOnly:true,thirdPartyRestricted:true,operatorApproved:true});
 assert.deepEqual(result,{status:"customer_action",submitted:false,fieldsFilled:0});
 assert.equal(await page.locator("#name").inputValue(),"");
 assert.equal(await page.getByRole("checkbox").isChecked(),false);
 assert.equal(served,1);assert.equal(blocked,0);
 console.log("PASS: policy-restricted synthetic route left entirely untouched");
 await ctx.close();
}finally{await browser.close();}
async function prepareReviewOnly(page,opts){
 if(page.url()!==URL||opts?.fixtureOnly!==true||opts?.thirdPartyRestricted!==true)return {status:"blocked",submitted:false,fieldsFilled:0};
 return {status:"customer_action",submitted:false,fieldsFilled:0};
}
