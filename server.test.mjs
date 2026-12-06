import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import http from 'node:http';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {IMAGE_LIMIT,VIDEO_LIMIT} from './backend/media-validation.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1cAAAAASUVORK5CYII=','base64');
const box=(type,payload)=>{const size=Buffer.alloc(4);size.writeUInt32BE(payload.length+8);return Buffer.concat([size,Buffer.from(type),payload])};
// Container-only fixtures exercise validation/transport; browser playback uses a
// real encoded file in the UI checks, since codec support is separate.
const mp4=Buffer.concat([box('ftyp',Buffer.from('69736f6d0000020069736f6d6d703432','hex')),box('moov',box('mvhd',Buffer.alloc(100))),box('mdat',Buffer.from([0,1,2,3,4,5,6,7]))]);
const webm=Buffer.from('1a45dfa3874282847765626d18538067881f43b67583e78100','hex');

async function startServer(t) {
  const dir=mkdtempSync(join(tmpdir(),'journal-test-'));
  const child=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,ADMIN_PASSWORD:'integration-test-password',DATA_DIR:dir,PORT:'0'},stdio:['ignore','pipe','pipe']});
  let errors='';child.stderr.on('data',b=>errors+=b);
  t.after(async()=>{child.kill();if(child.exitCode===null)await new Promise(resolve=>child.once('exit',resolve));rmSync(dir,{recursive:true,force:true})});
  const origin=await new Promise((resolve,reject)=>{
    let output='';const timeout=setTimeout(()=>reject(Error('服务器启动超时 '+errors)),10000);
    child.stdout.on('data',b=>{output+=b;const match=output.match(/http:\/\/localhost:(\d+)/);if(match){clearTimeout(timeout);resolve(match[0])}});
    child.once('exit',code=>{clearTimeout(timeout);reject(Error('服务器启动失败 '+code+' '+errors))});
  });
  const request=(path,method='GET',value,cookie='',requestOrigin)=>fetch(origin+'/api/'+path,{method,headers:{'Content-Type':'application/json',...(cookie?{cookie}:{}),...(requestOrigin?{origin:requestOrigin}:{})},body:value===undefined?undefined:JSON.stringify(value)});
  const login=async()=>{const r=await request('login','POST',{email:'yin2164933041@outlook.com',password:'integration-test-password'});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]};
  const upload=(bytes,type,cookie='')=>fetch(origin+'/api/uploads',{method:'POST',headers:{'Content-Type':type,...(cookie?{cookie}:{})},body:bytes});
  return {dir,origin,request,login,upload};
}

test('管理登录、草稿隔离、公开发布和权限',async t=>{
  const {origin,request,login}=await startServer(t);
  assert.equal((await request('posts','POST',{})).status,401);
  assert.equal((await request('login','POST',{username:'admin',password:'wrong'})).status,401);
  assert.equal((await request('auth/request-code','POST',{email:'yin2164933041@outlook.com'})).status,401);
  assert.equal((await request('login','POST',{email:'other@example.com',password:'integration-test-password'})).status,401);
  const cookie=await login();
  const p={title:'测试记录',category:'life',body:'今天的记录',images:[],status:'draft'};
  const {id}=await (await request('posts','POST',p,cookie)).json();assert.ok(id);
  assert.equal((await(await request('posts')).json()).length,0);
  assert.equal((await(await request('posts','GET',undefined,cookie)).json()).length,1);
  assert.equal((await request('posts','POST',{...p,id,status:'published'},cookie,'https://attacker.example')).status,403);
  assert.equal((await request('posts','POST',{...p,id,status:'published'},cookie)).status,200);
  assert.equal((await(await request('posts')).json())[0].title,p.title);
  assert.equal((await request('uploads','POST',{content:Buffer.from('<svg/>').toString('base64')},cookie)).status,400);
  assert.equal((await fetch(origin+'/post/'+id)).status,200);
  assert.equal((await request('posts/'+id,'DELETE',undefined,cookie)).status,200);
  assert.equal((await request('logout','POST',{},cookie)).status,200);
  assert.equal((await request('posts','POST',p,cookie)).status,401);
});

test('轨迹节点混合图文视频、时间编辑与旧图片格式兼容',async t=>{
  const {request,login,upload}=await startServer(t),cookie=await login();
  const legacy=await request('uploads','POST',{content:png.toString('base64')},cookie);
  assert.equal(legacy.status,200);const image=(await legacy.json()).url;
  assert.match(image,/^\/media\/[a-f0-9]{32}\.png$/);
  const r=await upload(mp4,'video/mp4',cookie);assert.equal(r.status,200);const video=(await r.json()).url;
  const w=await upload(webm,'video/webm',cookie);assert.equal(w.status,200);const otherVideo=(await w.json()).url;
  const date='2020-09-01T04:00:00.000Z';
  const p={title:'第一段旅程',category:'timeline',body:'# 一段成长\n文字、照片和视频都留在这里。',images:[video,image,otherVideo],status:'draft',date};
  const saved=await request('posts','POST',p,cookie);assert.equal(saved.status,200);const {id}=await saved.json();
  assert.equal((await(await request('posts')).json()).length,0);
  let row=(await(await request('posts','GET',undefined,cookie)).json())[0];
  assert.equal(row.date,date);assert.deepEqual(row.images,p.images);assert.equal(row.body,p.body);
  const edited={...p,id,date:'2021-06-25T04:00:00.000Z',status:'published',images:[image,video]};
  assert.equal((await request('posts','POST',edited,cookie)).status,200);
  row=(await(await request('posts')).json())[0];assert.equal(row.date,edited.date);assert.deepEqual(row.images,edited.images);
  const {date:omitted,...withoutDate}=edited;
  assert.equal((await request('posts','POST',{...withoutDate,title:'只修改文字'},cookie)).status,200);
  row=(await(await request('posts')).json())[0];assert.equal(row.date,edited.date);
  assert.equal((await request('posts','POST',{...p,id,date:'不是日期'},cookie)).status,400);
  assert.equal((await request('posts','POST',{...p,id,images:['javascript:alert(1)']},cookie)).status,400);
  assert.equal((await request('posts','POST',{...p,id,images:Array(31).fill(image)},cookie)).status,400);
  assert.equal((await request('posts','POST',{...p,id,images:['/media/../../app.js']},cookie)).status,400);
  assert.equal((await request('posts','POST',{...p,id,category:'travel',images:[]},cookie)).status,200);
});

test('上传校验、身份限制与大小上限',async t=>{
  const {dir,origin,request,login,upload}=await startServer(t),cookie=await login();
  assert.equal((await upload(mp4,'video/mp4')).status,401);
  assert.equal((await upload(Buffer.from('<svg onload="alert(1)"/>'),'image/svg+xml',cookie)).status,415);
  assert.equal((await upload(Buffer.from('<html><script>alert(1)</script></html>'),'video/mp4',cookie)).status,400);
  assert.equal((await upload(png,'video/mp4',cookie)).status,400);
  assert.equal((await upload(mp4.subarray(0,20),'video/mp4',cookie)).status,400);
  assert.equal((await upload(Buffer.from('1a45dfa3','hex'),'video/webm',cookie)).status,400);
  assert.equal((await request('uploads','POST',{content:'!!!!'},cookie)).status,400);
  assert.equal((await fetch(origin+'/api/uploads',{method:'POST',headers:{cookie,Origin:'https://attacker.example','Content-Type':'video/mp4'},body:mp4})).status,403);
  const largeImage=Buffer.alloc(IMAGE_LIMIT+1);png.copy(largeImage);
  assert.equal((await upload(largeImage,'image/png',cookie)).status,413);
  // Check the advertised length guard without sending a 50MB fixture.
  const status=await new Promise((resolve,reject)=>{
    const r=http.request(origin+'/api/uploads',{method:'POST',headers:{cookie,'Content-Type':'video/mp4','Content-Length':VIDEO_LIMIT+1,Connection:'close'}},response=>{response.resume();response.once('end',()=>resolve(response.statusCode))});
    r.on('error',reject);r.end();
  });
  assert.equal(status,413);assert.equal(readdirSync(join(dir,'uploads')).length,0);
  const fallback=await upload(png,'application/octet-stream',cookie);assert.equal(fallback.status,200);
});

test('视频 MIME、完整读取、HEAD 与浏览器跳转播放所需字节范围',async t=>{
  const {origin,login,upload}=await startServer(t),cookie=await login();
  const uploaded=await upload(mp4,'video/mp4',cookie),{url}=await uploaded.json();
  let r=await fetch(origin+url);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'video/mp4');
  assert.equal(r.headers.get('accept-ranges'),'bytes');assert.equal(Number(r.headers.get('content-length')),mp4.length);
  assert.match(r.headers.get('content-security-policy'),/media-src 'self' blob:/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),mp4);
  r=await fetch(origin+url,{headers:{Range:'bytes=4-15'}});
  assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),`bytes 4-15/${mp4.length}`);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),mp4.subarray(4,16));
  r=await fetch(origin+url,{headers:{Range:'bytes=-5'}});assert.equal(r.status,206);assert.deepEqual(Buffer.from(await r.arrayBuffer()),mp4.subarray(-5));
  r=await fetch(origin+url,{headers:{Range:`bytes=${mp4.length-3}-99999`}});assert.equal(r.status,206);assert.deepEqual(Buffer.from(await r.arrayBuffer()),mp4.subarray(-3));
  r=await fetch(origin+url,{method:'HEAD',headers:{Range:'bytes=4-15'}});assert.equal(r.status,200);assert.equal(Number(r.headers.get('content-length')),mp4.length);assert.equal((await r.arrayBuffer()).byteLength,0);
  for(const range of ['bytes=99999-','bytes=20-2','bytes=-0','bytes=0-1,4-5','garbage']) {
    r=await fetch(origin+url,{headers:{Range:range}});assert.equal(r.status,416);assert.equal(r.headers.get('content-range'),`bytes */${mp4.length}`);
  }
  assert.equal((await fetch(origin+'/media/nope.mp4')).status,404);
  assert.equal((await fetch(origin+url,{method:'POST'})).status,405);
});
