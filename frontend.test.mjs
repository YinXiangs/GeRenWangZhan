import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

// Exercise real shared source, including the browser build boundaries, without
// duplicating its implementation in a test fixture.
const source=readFileSync(new URL('./public/app.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('function mediaKind('),source.indexOf('let returnFocus='));
function harness(){
 const context={escape:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),URL,URLSearchParams,Intl,Date,location:{href:'https://example.com/blog/?view=timeline',search:'?view=timeline',pathname:'/blog/'}};
 vm.createContext(context);vm.runInContext(helpers,context);return context;
}
test('first image is the cover even when videos come first; video/text-only entries have no broken image',()=>{
 const c=harness(),video='https://storage.example/uploads/123.mp4?token=abc',image='./media/456.png';
 assert.equal(c.firstImage([video,image,'./media/789.webp']),image);
 assert.equal(c.firstImage([video]),'');assert.equal(c.firstImage([]),'');
 assert.equal(c.mediaSummary([video,image]),'1 张图片 · 1 段视频');
 const markup=c.mediaMarkup([video,image],'成长');assert.match(markup,/<video controls playsinline preload="metadata"/);assert.match(markup,/type="video\/mp4"/);assert.doesNotMatch(markup,/autoplay/);
});
test('article renderer preserves headings and tables, escaping HTML and executable URLs',()=>{
 const c=harness(),html=c.articleMarkup('# 小标题\n<script>alert(1)</script>\n[危险](javascript:alert(1))\n[安全](https://example.com/?q="x")\n| 项目 | 收获 |\n| --- | --- |\n| A | B |');
 assert.match(html,/<h2>小标题<\/h2>/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script|href="javascript:/);assert.match(html,/&quot;x&quot;/);assert.match(html,/<table>/);
});
test('timeline dates use China time and share links preserve GitHub Pages subpaths and selected view',()=>{
 const c=harness();assert.equal(c.eventDateValue('2026-11-20T18:00:00Z'),'2026-11-21');
 assert.equal(c.postURL('abc').href,'https://example.com/blog/?view=timeline&post=abc');
 c.location.search='?view=timeline&post=abc';assert.equal(c.currentPostId(),'abc');
 c.location.search='';c.location.pathname='/post/legacy';assert.equal(c.currentPostId(),'legacy');
});

test('image-free timeline and unknown categories have readable archive covers',()=>{
 const c=harness();assert.equal(c.coverLetter('timeline'),'程');assert.equal(c.coverLetter('unknown'),'记');
});

const editorSource=source.slice(source.indexOf('function editor('),source.indexOf("$('#new').onclick="));
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}

// These narrow DOM stubs exercise the real asynchronous editor handlers. Each
// modal gets a distinct form, so an unscoped query can expose the old request
// accidentally writing into a replacement editor, just as it would in a browser.
function editorHarness(api){
 const context=harness(),forms=[],requests=[],opened=[],notices=[],dialog={open:false};
 let current=null,refreshCount=0,refreshImpl=async()=>{};
 const node=()=>({innerHTML:'',textContent:'',hidden:false,disabled:false,value:'',querySelectorAll:()=>[]});
 function makeForm(){
  const nodes=Object.fromEntries(['#event-date-field','#body-help','#thumbs','#files','#upload-status','#preview','#save-error'].map(key=>[key,node()]));
  const buttons=[node(),node(),node()];
  return {isConnected:true,nodes,buttons,elements:{category:{value:'timeline'},eventDate:{value:'2026-11-23',required:false},title:{value:'当前记录'},body:{value:'当前正文'}},
   querySelector:selector=>nodes[selector]||null,querySelectorAll:selector=>selector==='button'||selector==='.actions button'?buttons:[]};
 }
 Object.assign(context,{
  names:{life:'日常生活',timeline:'轨迹图'},dirty:false,
  $:selector=>selector==='#dialog'?dialog:selector==='#editor'?current:current?.querySelector(selector)||null,
  modal:()=>{if(current)current.isConnected=false;current=makeForm();forms.push(current);dialog.open=true},
  api:async(...args)=>{requests.push(args);return api(...args)},
  refresh:async()=>{refreshCount++;return refreshImpl()},
  openPost:id=>opened.push(id),toast:text=>notices.push(text),
 });
 vm.runInContext(editorSource,context);
 return {context,forms,requests,opened,notices,get form(){return current},get refreshCount(){return refreshCount},
  edit(){context.editor({title:'',category:'timeline',body:'',images:[]});return current},
  // Native dialog.close() hides it but leaves its form in the document.
  close(){dialog.open=false;context.dirty=false},
  setRefresh(fn){refreshImpl=fn}};
}
const imageFile={name:'memory.png',type:'image/png',size:100};
function upload(form,files=[imageFile]){return form.nodes['#files'].onchange({target:Object.assign(form.nodes['#files'],{files})})}
function save(form){return form.onsubmit({preventDefault(){},submitter:{value:'draft'}})}

test('a current editor completes an upload and associates the returned image',async()=>{
 const uploaded='/media/'+ 'a'.repeat(32)+'.png';
 const h=editorHarness(async path=>path==='uploads'?{url:uploaded}:{id:'current'}),form=h.edit();
 await upload(form);
 assert.match(form.nodes['#thumbs'].innerHTML,/封面/);assert.ok(form.nodes['#thumbs'].innerHTML.includes(uploaded));
 assert.match(form.nodes['#upload-status'].textContent,/已添加 1 项/);assert.equal(h.context.dirty,true);
 await save(form);
 const saved=h.requests.find(([path])=>path==='posts')[2];assert.equal(saved.images[0],uploaded);assert.deepEqual(h.opened,['current']);
});

test('a late upload cannot replace another editor media, status, or clean state',async()=>{
 const pending=deferred(),h=editorHarness(async()=>pending.promise),old=h.edit();
 const uploading=upload(old,[imageFile,{...imageFile,name:'second.png'}]);
 assert.equal(old.nodes['#files'].disabled,true);
 const current=h.edit();current.nodes['#thumbs'].innerHTML='new editor media';current.nodes['#upload-status'].textContent='new editor status';
 assert.equal(h.context.dirty,false);
 pending.resolve({url:'/media/'+ 'b'.repeat(32)+'.png'});await uploading;
 assert.equal(h.requests.length,1,'leaving an editor must stop the remaining upload queue');
 assert.equal(current.nodes['#thumbs'].innerHTML,'new editor media');assert.equal(current.nodes['#upload-status'].textContent,'new editor status');
 assert.equal(h.context.dirty,false,'an abandoned upload must not mark the new editor dirty');
 assert.ok(current.buttons.every(button=>!button.disabled));
});

test('uploads finishing after a native dialog close cannot revive dirty state or continue the queue',async t=>{
 for(const fail of [false,true])await t.test(fail?'rejected upload':'successful upload',async()=>{
  const pending=deferred(),h=editorHarness(async()=>pending.promise),old=h.edit(),uploading=upload(old,[imageFile,{...imageFile,name:'second.png'}]);
  const before=old.nodes['#upload-status'].textContent;h.close();
  assert.equal(old.isConnected,true,'a closed dialog retains its connected form');
  if(fail)pending.reject(Error('upload connection lost'));else pending.resolve({url:'/media/'+ 'c'.repeat(32)+'.png'});
  await assert.doesNotReject(uploading);
  assert.equal(h.context.dirty,false);assert.equal(old.nodes['#upload-status'].textContent,before);assert.equal(old.nodes['#thumbs'].innerHTML,'');
  assert.equal(h.requests.length,1,'closing the dialog must stop remaining uploads');
 });
});

test('late save success and failure leave a replacement editor and its unsaved state intact',async t=>{
 for(const fail of [false,true])await t.test(fail?'rejected save':'successful save',async()=>{
  const pending=deferred(),h=editorHarness(async()=>pending.promise),old=h.edit(),saving=save(old);
  const current=h.edit();current.nodes['#save-error'].textContent='new editor feedback';current.oninput();
  if(fail)pending.reject(Error('old save failed'));else pending.resolve({id:'old-record'});
  await assert.doesNotReject(saving);
  assert.equal(current.nodes['#save-error'].textContent,'new editor feedback');assert.equal(h.context.dirty,true);
  assert.equal(h.refreshCount,0);assert.deepEqual(h.opened,[]);assert.deepEqual(h.notices,[]);
 });
});

test('a save finishing its refresh cannot open over a newly edited record',async()=>{
 const pending=deferred(),refreshStarted=deferred(),h=editorHarness(async()=>({id:'old-record'}));
 h.setRefresh(async()=>{refreshStarted.resolve();await pending.promise});
 const old=h.edit(),saving=save(old);await refreshStarted.promise;
 const current=h.edit();current.oninput();pending.resolve();await saving;
 assert.equal(h.context.dirty,true);assert.deepEqual(h.opened,[]);assert.deepEqual(h.notices,[]);
});
