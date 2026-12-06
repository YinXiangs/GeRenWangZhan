import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const source=readFileSync(new URL('./backend/cloud-api.js',import.meta.url),'utf8');
function cloudHarness(handler){
 const requests=[],notices=[];
 const context={Blob,Uint8Array,AbortSignal,atob,crypto:webcrypto,posts:[],sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},toast:value=>notices.push(value),fetch:async(url,options={})=>{
  requests.push({url,options});const reply=await handler(url,options);return {ok:(reply.status||200)<400,status:reply.status||200,text:async()=>JSON.stringify(reply.data??{}),json:async()=>reply.data};
 }};
 vm.runInNewContext(source+'\nglobalThis.cloudAPI=api;',context);
 return {api:context.cloudAPI,requests,notices};
}
const mp4=Uint8Array.from([0,0,0,24,102,116,121,112,105,115,111,109,0,0,2,0,105,115,111,109,109,112,52,50]);

test('cloud uploads MP4 as binary with a video MIME type and a longer deadline',async()=>{
 const harness=cloudHarness(url=>url.includes('/object/sign/')?{data:{signedURL:'/object/sign/journal-media/uploads/test.mp4?token=example'}}:{data:{Key:'uploaded'}});
 const result=await harness.api('uploads','POST',new Blob([mp4],{type:'video/mp4'}));
 const upload=harness.requests.find(request=>request.options.body instanceof Blob);
 assert.ok(upload);assert.match(upload.url,/\/uploads\/[a-f0-9-]+\.mp4$/);assert.equal(upload.options.headers['Content-Type'],'video/mp4');
 assert.equal(upload.options.body.size,mp4.length);assert.match(result.url,/\.mp4\?token=example$/);
});

test('cloud retains legacy base64 image uploads and rejects unsupported content',async()=>{
 const harness=cloudHarness(url=>url.includes('/object/sign/')?{data:{signedURL:'/object/sign/journal-media/uploads/test.png?token=example'}}:{data:{}});
 await harness.api('uploads','POST',{content:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')});
 assert.equal(harness.requests[0].options.headers['Content-Type'],'image/png');
 await assert.rejects(harness.api('uploads','POST',new Blob(['<script>alert(1)</script>'])),/仅支持/);
});

test('cloud preserves video kind and its storage key after a signing failure and edit',async()=>{
 const key='uploads/00000000-1111-2222-3333-444444444444.mp4';
 const harness=cloudHarness(url=>{
  if(url.includes('/rest/v1/journal_posts?select='))return {data:[{id:'event',title:'新旅程',category:'life',body:'[view:timeline]\n正文',images:[key],status:'published',date:'2026-11-20T04:00:00.000Z'}]};
  if(url.includes('/object/sign/'))return {status:503,data:{message:'Temporary storage outage'}};
  if(url==='./repository-posts.json')return {data:[]};return {data:{}};
 });
 const [post]=await harness.api('posts');assert.equal(post.category,'timeline');assert.equal(post.body,'正文');assert.match(post.images[0],/\.mp4$/);
 await harness.api('posts','POST',post);
 const saved=JSON.parse(harness.requests.find(request=>request.url.includes('on_conflict=')).options.body);
 assert.deepEqual(saved.images,[key]);assert.equal(saved.body,'[view:timeline]\n正文');assert.equal(saved.category,'life');assert.equal(harness.notices.length,1);
});

test('cloud rejects arbitrary remote attachment URLs before saving',async()=>{
 const harness=cloudHarness(()=>({data:{}}));
 await assert.rejects(harness.api('posts','POST',{title:'test',category:'timeline',body:'',status:'published',images:['https://attacker.example/evil.mp4']}),/请检查/);
 assert.equal(harness.requests.length,0);
});

test('cloud article limits account for timeline and travel markers before storage',async()=>{
 for(const [category,limit,prefix] of [['timeline',99984,'[view:timeline]\n'],['travel',99985,'[album:travel]\n']]){
  const harness=cloudHarness(()=>({data:{}}));
  const post={title:'长篇记录',category,body:'字'.repeat(limit),status:'draft',images:[]};
  await harness.api('posts','POST',post);
  const saved=JSON.parse(harness.requests[0].options.body);
  assert.equal(saved.body.length,100000);assert.ok(saved.body.startsWith(prefix));
  await assert.rejects(harness.api('posts','POST',{...post,body:post.body+'字'}),new RegExp(String(limit)));
  assert.equal(harness.requests.length,1);
 }
});
