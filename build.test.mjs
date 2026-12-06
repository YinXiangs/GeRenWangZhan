import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import {buildCloud} from './build-cloud.mjs';
import {exportStatic} from './export-static.mjs';

function fixture(){
 const root=mkdtempSync(join(tmpdir(),'journal-build-'));
 for(const folder of ['public','backend','static-site','data/uploads'])mkdirSync(join(root,folder),{recursive:true});
 writeFileSync(join(root,'public/app.js'),"async function api(){}\nfunction mediaKind(){}\nfunction firstImage(){}\nfunction modal(){}\nfunction renderTimeline(){}\n// APP_BOOTSTRAP\n(async()=>{})();");
 writeFileSync(join(root,'backend/cloud-api.js'),'async function api(){return {cloud:true}}');
 writeFileSync(join(root,'public/index.html'),'<link href="/timeline.css"><script src="/app.js"></script><button id="account">管理登录</button>');
 for(const file of ['style.css','journal.css','journal-dark.css','timeline.css'])writeFileSync(join(root,'public',file),'body{background:url("/hero.png")}');
 for(const file of ['hero.png','avatar.jpg'])writeFileSync(join(root,'public',file),'image fixture');
 writeFileSync(join(root,'static-site/posts.json'),'[{"id":"preserved-snapshot"}]');
 return root;
}

test('cloud build retains existing published snapshots and emits shared, cache-busted styles',()=>{
 const root=fixture();try{
  const output=join(root,'static-site');buildCloud({root,output});
  assert.equal(readFileSync(join(output,'posts.json'),'utf8'),'[{"id":"preserved-snapshot"}]');
  const app=readFileSync(join(output,'app.js'),'utf8'),html=readFileSync(join(output,'index.html'),'utf8');
  assert.doesNotThrow(()=>new vm.Script(app));assert.match(app,/return \{cloud:true\}/);assert.equal((app.match(/function renderTimeline\(/g)||[]).length,1);
  for(const fn of ['mediaKind','firstImage','modal'])assert.match(app,new RegExp('function '+fn+'\\('));
  assert.match(html,/href="\.\/timeline.css\?v=[a-f0-9]{12}"/);assert.match(html,/src="\.\/app.js\?v=[a-f0-9]{12}"/);
  assert.match(readFileSync(join(output,'timeline.css'),'utf8'),/url\("\.\/hero.png"\)/);
  assert.equal(existsSync(join(root,'outputs')),false);
 }finally{rmSync(root,{recursive:true,force:true})}
});

test('static export includes published video attachments in order and excludes drafts',()=>{
 const root=fixture();try{
  const db=new DatabaseSync(join(root,'data/journal.db'));
  db.exec('CREATE TABLE posts(id TEXT,title TEXT,category TEXT,body TEXT,images TEXT,status TEXT,date TEXT)');
  const video='a'.repeat(32)+'.mp4',image='b'.repeat(32)+'.png';
  writeFileSync(join(root,'data/uploads',video),'video fixture');writeFileSync(join(root,'data/uploads',image),'image fixture');
  const insert=db.prepare('INSERT INTO posts VALUES(?,?,?,?,?,?,?)');
  insert.run('published','一次成长','timeline','正文',JSON.stringify(['/media/'+video,'/media/'+image]),'published','2026-11-20T04:00:00Z');
  insert.run('draft','私密草稿','timeline','不导出','[]','draft','2026-11-21T04:00:00Z');db.close();
  const output=join(root,'exported'),result=exportStatic({root,output,data:join(root,'data')});
  assert.equal(result.publishedPosts,1);assert.equal(result.attachments,2);
  const posts=JSON.parse(readFileSync(join(output,'posts.json'),'utf8'));assert.deepEqual(posts[0].images,['./media/'+video,'./media/'+image]);
  assert.equal(readFileSync(join(output,'media',video),'utf8'),'video fixture');assert.doesNotMatch(JSON.stringify(posts),/私密草稿/);
  assert.match(readFileSync(join(output,'index.html'),'utf8'),/id="account" hidden/);
  assert.doesNotThrow(()=>new vm.Script(readFileSync(join(output,'app.js'),'utf8')));
 }finally{rmSync(root,{recursive:true,force:true})}
});

test('cloud bootstrap displays live published records before a stalled or failing permission check',async()=>{
 const root=fixture();try{
  const output=join(root,'static-site');buildCloud({root,output});
  const app=readFileSync(join(output,'app.js'),'utf8'),startup=app.slice(app.lastIndexOf('// APP_BOOTSTRAP'));
  let failSession,sessionStarted;
  const sessionReady=new Promise(resolve=>sessionStarted=resolve),blockedSession=new Promise((_,reject)=>failSession=reject);
  const live={id:'public-live',status:'published'},rendered=[];
  const grid={innerHTML:''},dialog={open:false};
  const context={posts:[],admin:false,dirty:false,fetch:async()=>({ok:true,json:async()=>[{id:'snapshot-draft',status:'draft'}]}),
   render:()=>rendered.push(Array.from(context.posts,p=>p.id)),currentPostId:()=>null,openPost:()=>assert.fail('No shared post was requested'),toast:()=>{},
   $:selector=>selector==='#grid'?grid:selector==='#dialog'?dialog:null,
   refresh:async()=>{context.posts=[live];context.render()},
   api:async path=>{assert.equal(path,'session');sessionStarted();return blockedSession}
  };
  const completed=vm.runInNewContext(startup,context);await sessionReady;
  assert.ok(rendered.some(ids=>ids.includes('public-live')),'public data is visible before authentication resolves');
  assert.ok(rendered.every(ids=>!ids.includes('snapshot-draft')),'bootstrap snapshots cannot expose draft rows');
  failSession(Error('Permission RPC unavailable'));await completed;
  assert.equal(context.admin,false);assert.equal(context.posts[0].id,'public-live');assert.equal(grid.innerHTML,'');
 }finally{rmSync(root,{recursive:true,force:true})}
});
