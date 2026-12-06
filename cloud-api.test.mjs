import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const source=readFileSync(new URL('./backend/cloud-api.js',import.meta.url),'utf8');
const testSession={access_token:'test-access-token',refresh_token:'test-refresh-token',expires_at:4102444800};
function cloudHarness(handler,{storedSession=null,editPermission=true}={}){
 const requests=[],notices=[];
 const context={Blob,Uint8Array,AbortSignal,atob,crypto:webcrypto,posts:[],admin:false,sessionStorage:{getItem:()=>storedSession?JSON.stringify(storedSession):null,setItem(){},removeItem(){}},toast:value=>notices.push(value),fetch:async(url,options={})=>{
  requests.push({url,options});
  const reply=url.includes('/auth/v1/token?grant_type=password')?{data:testSession}:url.includes('/rpc/can_edit_journal')&&editPermission!=='handler'?{data:editPermission}:await handler(url,options);
  return {ok:(reply.status||200)<400,status:reply.status||200,text:async()=>JSON.stringify(reply.data??{}),json:async()=>reply.data};
 }};
 vm.runInNewContext(source+'\nglobalThis.cloudAPI=api;globalThis.expireTestSession=()=>cloudSession.expires_at=0;',context);
 return {api:context.cloudAPI,requests,notices,context,expire:context.expireTestSession,authenticate:async()=>{await context.cloudAPI('login','POST',{email:'test@example.com',password:'test-only'});requests.length=0}};
}
const mp4=Uint8Array.from([0,0,0,24,102,116,121,112,105,115,111,109,0,0,2,0,105,115,111,109,109,112,52,50]);

test('cloud uploads MP4 as binary with a video MIME type and a longer deadline',async()=>{
 const harness=cloudHarness(url=>url.includes('/object/sign/')?{data:{signedURL:'/object/sign/journal-media/uploads/test.mp4?token=example'}}:{data:{Key:'uploaded'}});
 await harness.authenticate();
 const result=await harness.api('uploads','POST',new Blob([mp4],{type:'video/mp4'}));
 const upload=harness.requests.find(request=>request.options.body instanceof Blob);
 assert.ok(upload);assert.match(upload.url,/\/uploads\/[a-f0-9-]+\.mp4$/);assert.equal(upload.options.headers['Content-Type'],'video/mp4');
 assert.equal(upload.options.body.size,mp4.length);assert.match(result.url,/\.mp4\?token=example$/);
});

test('cloud retains legacy base64 image uploads and rejects unsupported content',async()=>{
 const harness=cloudHarness(url=>url.includes('/object/sign/')?{data:{signedURL:'/object/sign/journal-media/uploads/test.png?token=example'}}:{data:{}});
 await harness.authenticate();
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
 await harness.authenticate();
 await harness.api('posts','POST',post);
 const saved=JSON.parse(harness.requests.find(request=>request.url.includes('on_conflict=')).options.body);
 assert.deepEqual(saved.images,[key]);assert.equal(saved.body,'[view:timeline]\n正文');assert.equal(saved.category,'life');assert.equal(harness.notices.length,1);
});

test('cloud rejects arbitrary remote attachment URLs before saving',async()=>{
 const harness=cloudHarness(()=>({data:{}}));
 await harness.authenticate();
 await assert.rejects(harness.api('posts','POST',{title:'test',category:'timeline',body:'',status:'published',images:['https://attacker.example/evil.mp4']}),/请检查/);
 assert.equal(harness.requests.length,0);
});

test('cloud article limits account for timeline and travel markers before storage',async()=>{
 for(const [category,limit,prefix] of [['timeline',99984,'[view:timeline]\n'],['travel',99985,'[album:travel]\n']]){
  const harness=cloudHarness(()=>({data:{}}));
  await harness.authenticate();
  const post={title:'长篇记录',category,body:'字'.repeat(limit),status:'draft',images:[]};
  await harness.api('posts','POST',post);
  const saved=JSON.parse(harness.requests[0].options.body);
  assert.equal(saved.body.length,100000);assert.ok(saved.body.startsWith(prefix));
  await assert.rejects(harness.api('posts','POST',{...post,body:post.body+'字'}),new RegExp(String(limit)));
  assert.equal(harness.requests.length,1);
 }
});

const record=(id,extra={})=>({id,title:'公开成长记录',category:'life',body:'[view:timeline]\n正文',status:'published',images:[],date:'2026-12-06T04:00:00.000Z',...extra});

test('anonymous viewing ignores an unverified expired login and signs published media without a bearer token',async()=>{
 const key='uploads/00000000-1111-2222-3333-444444444444.mp4';
 const h=cloudHarness((url)=>{
  if(url.includes('/rest/v1/journal_posts?'))return {data:[record('public',{images:[key]}),record('private',{status:'draft'})]};
  if(url.includes('/object/sign/'))return {data:{signedURL:'/object/sign/journal-media/'+key+'?token=public-example'}};
  if(url==='./repository-posts.json')return {data:[record('repository-private',{status:'draft'})]};
  throw Error('Public reading must not call authentication endpoints');
 },{storedSession:{...testSession,expires_at:0}});
 const result=await h.api('posts');assert.deepEqual(Array.from(result,p=>p.id),['public']);assert.equal(result[0].category,'timeline');
 assert.match(h.requests[0].url,/status=eq\.published/);
 for(const request of h.requests)assert.equal(request.options.headers?.Authorization,undefined);
 assert.ok(h.requests.some(request=>request.url.includes('/object/sign/')));
});

test('an expired login that cannot refresh still permits published reads and cannot edit anonymously',async()=>{
 const h=cloudHarness(url=>{
  if(url.includes('grant_type=refresh_token'))return {status:401,data:{message:'Refresh token expired'}};
  if(url.includes('/rest/v1/journal_posts?'))return {data:[record('public')]};
  if(url==='./repository-posts.json')return {data:[]};throw Error('Unexpected request '+url);
 },{storedSession:{...testSession,expires_at:0}});
 assert.equal((await h.api('session')).admin,false);
 assert.equal((await h.api('posts'))[0].id,'public');
 const before=h.requests.length;
 await assert.rejects(h.api('posts','POST',record('edit')),/请先登录管理/);
 await assert.rejects(h.api('uploads','POST',new Blob([mp4],{type:'video/mp4'})),/请先登录管理/);
 assert.equal(h.requests.length,before,'failed mutations must not be sent with the publishable key alone');
 assert.equal(h.requests.find(r=>r.url.includes('/journal_posts?')).options.headers.Authorization,undefined);
});

test('a failed editing-permission RPC does not become a public-read requirement',async()=>{
 const h=cloudHarness(url=>{
  if(url.includes('/rpc/can_edit_journal'))return {status:503,data:{message:'Permission check unavailable'}};
  if(url.includes('/rest/v1/journal_posts?'))return {data:[record('public')]};
  if(url==='./repository-posts.json')return {data:[]};throw Error('Unexpected request '+url);
 },{storedSession:testSession,editPermission:'handler'});
 assert.equal((await h.api('session')).admin,false);
 assert.equal((await h.api('posts'))[0].id,'public');
 assert.equal(h.requests.find(r=>r.url.includes('/journal_posts?')).options.headers.Authorization,undefined);
});

test('only a verified administrator sees drafts; logout restores the anonymous published view',async()=>{
 const h=cloudHarness(url=>url.includes('/journal_posts?')?{data:[record('public'),record('draft',{status:'draft'})]}:{data:[]});
 await h.authenticate();
 assert.deepEqual(Array.from(await h.api('posts'),p=>p.id),['public','draft']);
 assert.equal(h.requests[0].options.headers.Authorization,'Bearer '+testSession.access_token);assert.doesNotMatch(h.requests[0].url,/status=eq/);
 await h.api('logout','POST');h.requests.length=0;
 assert.deepEqual(Array.from(await h.api('posts'),p=>p.id),['public']);
 assert.equal(h.requests[0].options.headers.Authorization,undefined);assert.match(h.requests[0].url,/status=eq\.published/);
});

test('an unauthorized administrator read retries only as a published anonymous read',async()=>{
 const h=cloudHarness((url,options)=>{
  if(url.includes('/journal_posts?'))return options.headers.Authorization?{status:401,data:{message:'JWT expired'}}:{data:[record('public')]};
  return {data:[]};
 });
 await h.authenticate();h.context.admin=true;
 assert.equal((await h.api('posts'))[0].id,'public');
 const reads=h.requests.filter(r=>r.url.includes('/journal_posts?'));assert.equal(reads.length,2);
 assert.ok(reads[0].options.headers.Authorization);assert.equal(reads[1].options.headers.Authorization,undefined);assert.match(reads[1].url,/status=eq\.published/);assert.equal(h.context.admin,false);
});

test('a failed refresh during an edit never retries the edit anonymously',async()=>{
 const h=cloudHarness(url=>url.includes('grant_type=refresh_token')?{status:401,data:{message:'Refresh token expired'}}:{data:{}});
 await h.authenticate();h.expire();
 await assert.rejects(h.api('posts','POST',record('edit')),/Refresh token expired/);
 assert.equal(h.requests.length,1);assert.ok(h.requests[0].url.includes('grant_type=refresh_token'));
 assert.equal(h.requests[0].options.headers.Authorization,undefined);
});

test('public fallback snapshots never display drafts and still decode legacy timeline records',async()=>{
 const h=cloudHarness(url=>{
  if(url.includes('/journal_posts?'))return {status:503,data:{message:'Temporary outage'}};
  if(url==='./posts.json')return {data:[record('snapshot-public'),record('snapshot-private',{status:'draft'})]};
  if(url==='./repository-posts.json')return {data:[record('repository-public'),record('repository-private',{status:'draft'})]};
  throw Error('Unexpected request '+url);
 });
 const result=await h.api('posts');assert.deepEqual(Array.from(result,p=>p.id),['snapshot-public','repository-public']);
 assert.ok(result.every(p=>p.category==='timeline'&&p.body==='正文'));assert.equal(h.notices.length,1);
});
