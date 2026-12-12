const $=s=>document.querySelector(s),names={life:'日常生活',study:'学习记录',art:'绘画作品',photo:'生活照片',work:'工作日常',portrait:'人像旅拍',travel:'旅游拍摄',timeline:'轨迹图'};
let posts=[],admin=false,tab='all',dirty=false;
let galleryPage=1,galleryKey='';
let homePage=1,homeKey='';
let view=new URLSearchParams(location.search).get('view')||'home';
if(!['home','writing','archive','moments','gallery','about','timeline'].includes(view))view='home';
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(s){$('#toast').textContent=s;$('#toast').style.display='block';setTimeout(()=>$('#toast').style.display='none',4000)}
const cloudURL='https://ceuvupbyuufjpilltimi.supabase.co';
const cloudKey='sb_publishable_C7AZf3Ec9xqDNk3lfA4MUw_DlezGj7a';
const sessionKey='yinxiangs-cloud-session';
let cloudSession=null,refreshing=null,cloudAdmin=false;
try{cloudSession=JSON.parse(sessionStorage.getItem(sessionKey)||'null')}catch{}
// Keep the database's historical `images` field as an ordered attachment list.
// Resolve signed URLs only for display; always write storage keys back on save.
const imageKeys=new Map();
function saveSession(value){cloudSession=value;if(value)sessionStorage.setItem(sessionKey,JSON.stringify(value));else{cloudAdmin=false;sessionStorage.removeItem(sessionKey)}}
function clearCloudSession(){saveSession(null);if(typeof admin!=='undefined')admin=false}
async function requestCloud(path,method='GET',body,extra={}, {anonymous=false}={}){
 const headers={apikey:cloudKey,...extra};if(!anonymous&&cloudSession?.access_token)headers.Authorization='Bearer '+cloudSession.access_token;
 if(body!==undefined&&!(body instanceof Blob)){headers['Content-Type']='application/json';body=JSON.stringify(body)}
 const r=await fetch(cloudURL+path,{method,headers,body,signal:AbortSignal.timeout(body instanceof Blob?180000:20000)});const text=await r.text();let data;try{data=JSON.parse(text)}catch{data=text}
 if(!r.ok){const error=Error(data?.msg||data?.message||data?.error_description||data?.error||'云端操作失败，请稍后重试');error.status=r.status;throw error}return data;
}
async function ensureSession(){
 if(!cloudSession||cloudSession.expires_at>Date.now()/1000+60)return;
 if(!refreshing)refreshing=requestCloud('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:cloudSession.refresh_token},{},{anonymous:true}).then(saveSession).catch(e=>{clearCloudSession();throw e}).finally(()=>refreshing=null);
 await refreshing;
}
function validMediaKey(path){return /^(?:\.\/media\/[a-f0-9]{32,40}|uploads\/[a-f0-9-]+)\.(jpg|png|webp|mp4|webm)$/.test(path)}
async function displayImage(path,{anonymous=false}={}){
 if(!validMediaKey(path))throw Error('附件路径无效');
 if(path.startsWith('./media/'))return path;
 const result=await requestCloud('/storage/v1/object/sign/journal-media/'+path,'POST',{expiresIn:3600},{},{anonymous});
 const url=cloudURL+'/storage/v1'+result.signedURL;imageKeys.set(url,path);return url;
}
async function api(path,method='GET',value){
 if(path==='session'){
  try{await ensureSession();cloudAdmin=cloudSession?!!await requestCloud('/rest/v1/rpc/can_edit_journal','POST',{}):false}
  catch{clearCloudSession();cloudAdmin=false}
  return {admin:cloudAdmin};
 }
 if(path==='login'){
  const session=await requestCloud('/auth/v1/token?grant_type=password','POST',value,{},{anonymous:true});saveSession(session);
  try{if(!await requestCloud('/rest/v1/rpc/can_edit_journal','POST',{}))throw Error('这个账号没有编辑权限');cloudAdmin=true}catch(e){clearCloudSession();throw e}return {admin:true};
 }
 if(path==='logout'){try{await requestCloud('/auth/v1/logout','POST')}catch{}finally{clearCloudSession()}return {ok:true}}
 if(path==='posts'&&method==='GET'){
  // Viewing published records never depends on a saved login or its refresh.
  // Only an account verified for editing may request the private draft view.
  let privateView=cloudAdmin&&!!cloudSession,rows;
  if(privateView)try{await ensureSession()}catch{privateView=false}
  const readRows=()=>requestCloud('/rest/v1/journal_posts?select=*&order=date.desc'+(privateView?'':'&status=eq.published'),'GET',undefined,{},{anonymous:!privateView});
  try{rows=await readRows()}catch(e){
   if(privateView&&[401,403].includes(e.status)){
    clearCloudSession();privateView=false;
    try{rows=await readRows()}catch{}
   }
   if(!rows){
    const cached=await fetch('./posts.json',{cache:'no-store'});if(!cached.ok)throw e;
    rows=(await cached.json()).filter(p=>p.status==='published');privateView=false;
    toast('云端暂时无法连接，正在显示公开内容快照。登录仅用于编辑。');
   }
  }
  if(!Array.isArray(rows))throw Error('内容格式无效，请稍后重试');
  if(!privateView)rows=rows.filter(p=>p.status==='published');
  try{const r=await fetch('./repository-posts.json',{cache:'no-store'});if(r.ok){const extra=await r.json();const ids=new Set(rows.map(p=>p.id));rows.push(...extra.filter(p=>p.status==='published'&&!ids.has(p.id)));rows.sort((a,b)=>new Date(b.date)-new Date(a.date))}}catch{}
  // Force the Family Comes First entry to use its English-only edition,
  // including when the live database still contains an older bilingual copy.
  rows=rows.map(p=>p.id==='life-family-first-20261103'?{...p,title:'Family Comes First',body:`# Family Comes First

I used to think there would always be time.

A missed call could wait until tomorrow. A visit home could wait until next week. There was studying to catch up on and work that never seemed to end. Even during a break, I would reach for my phone. Family was always there, so time with them was easy to postpone.

Gradually, I began to notice how much comfort there was in ordinary things at home.

“Have you eaten?” A bowl of warm soup left on the table. Another reminder not to stay up too late. After hearing the same words so often, we sometimes stop paying attention. Yet after a difficult day, a familiar voice can help us relax.

Our families may not understand every plan we make. They may struggle to find the right words when we are upset. But they remember what we like to eat. They ask whether we have been sleeping well. When we say we are fine, they sometimes ask once more.

For me, “family comes first” is a reminder to look back while moving forward.

I want to learn, improve my work and build a good life. I also want to share my progress with the people I love and feel able to tell them when things are difficult. That means putting my phone away during dinner, listening without rushing and calling sometimes simply to hear how their day went.

Families disagree, too. We lose patience and say things we regret. Being close does not give us permission to hurt one another. Explaining ourselves, apologising and respecting different choices help make home a place where everyone can feel at ease.

We do not have to wait until we earn more money to show that we care.

We can ask how someone is doing today. Wash the dishes. Sit down together for a meal without hurrying away.

We work hard for a better life. I hope that, along the way, we remember the people who make that life worth living.`}:p);
  rows=rows.map(p=>p.category==='photo'&&p.body.startsWith('[album:travel]\n')?{...p,category:'travel',body:p.body.slice(15)}:p);
  rows=rows.map(p=>p.category==='life'&&p.body.startsWith('[view:timeline]\n')?{...p,category:'timeline',body:p.body.slice(16)}:p);
  let failed=false;
  const resolved=await Promise.all(rows.map(async p=>({...p,images:await Promise.all(p.images.map(async path=>{
   try{return await displayImage(path,{anonymous:!privateView})}catch{
    failed=true;
    // Preserve both the original storage key and file extension when signing fails.
    // A later save must never replace a video with an image placeholder.
    const unavailable=cloudURL+'/storage/v1/object/journal-media/'+path;imageKeys.set(unavailable,path);return unavailable;
   }
  }))})));
  if(failed)toast('部分附件暂时无法加载，文字仍可阅读，请稍后刷新重试。');
  return resolved;
 }
 // Authentication failures never cause edits or uploads to be retried as a guest.
 if(!cloudSession||!cloudAdmin)throw Error('请先登录管理后再编辑');
 await ensureSession();
 if(path==='posts'&&method==='POST'){
  const id=value.id||crypto.randomUUID();const row={id,title:String(value.title||'').trim(),category:value.category,body:String(value.body||''),status:value.status,date:value.date||posts.find(p=>p.id===id)?.date||new Date().toISOString(),images:(value.images||[]).map(url=>imageKeys.get(url)||url)};
  if(!row.title||row.title.length>200||row.body.length>100000||!['draft','published'].includes(row.status)||!Number.isFinite(Date.parse(row.date))||row.images.length>30||row.images.some(key=>typeof key!=='string'||!validMediaKey(key)))throw Error('请检查标题、日期和附件（最多30项）');
  const bodyMax=row.category==='timeline'?99984:row.category==='travel'?99985:100000;
  if(row.body.length>bodyMax)throw Error('正文过长，此栏目最多支持 '+bodyMax+' 字，请适当缩短后保存');
  if(row.category==='timeline'){row.category='life';row.body='[view:timeline]\n'+row.body}
  if(row.category==='travel'){row.category='photo';row.body='[album:travel]\n'+row.body}
  await requestCloud('/rest/v1/journal_posts?on_conflict=id','POST',row,{Prefer:'resolution=merge-duplicates,return=minimal'});return {id};
 }
 if(path.startsWith('posts/')&&method==='DELETE'){await requestCloud('/rest/v1/journal_posts?id=eq.'+encodeURIComponent(path.slice(6)),'DELETE');return {ok:true}}
 if(path==='uploads'&&method==='POST'){
  const file=value instanceof Blob?value:new Blob([Uint8Array.from(atob(value?.content||''),c=>c.charCodeAt(0))]);
  if(!file.size||file.size>50*1024*1024)throw Error('文件为空或超过50MB；图片上限8MB，视频上限50MB');
  const bytes=new Uint8Array(await file.slice(0,4096).arrayBuffer()),ascii=(a,b)=>String.fromCharCode(...bytes.slice(a,b));
  let ext,type;
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255){ext='jpg';type='image/jpeg'}
  else if(bytes.slice(0,8).join()==='137,80,78,71,13,10,26,10'){ext='png';type='image/png'}
  else if(ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP'){ext='webp';type='image/webp'}
  else if(bytes.length>=16&&ascii(4,8)==='ftyp'&&/^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(ascii(8,12))){ext='mp4';type='video/mp4'}
  else if(bytes.slice(0,4).join()==='26,69,223,163'&&ascii(4,4096).includes('webm')){ext='webm';type='video/webm'}
  else throw Error('仅支持 JPG、PNG、WebP 图片及 MP4、WebM 视频（推荐 H.264 MP4）');
  if(type.startsWith('image/')&&file.size>8*1024*1024)throw Error('单张图片不能超过8MB');
  const key='uploads/'+crypto.randomUUID()+'.'+ext;
  try{await requestCloud('/storage/v1/object/journal-media/'+key,'POST',file,{'Content-Type':type})}catch(error){
   if(type.startsWith('video/')&&[400,413,415].includes(error.status))throw Error('云端未接受此视频，请确认视频不超过50MB，并已执行视频存储升级脚本。');throw error;
  }
  return {url:await displayImage(key)};
 }
 throw Error('不支持的操作');
}


function mediaKind(url){return /\.(mp4|webm)(?:[?#]|$)/i.test(String(url))?'video':'image'}
function firstImage(media=[]){return media.find(url=>mediaKind(url)==='image')||''}
function coverLetter(category){return {life:'日',study:'学',work:'作',portrait:'旅',art:'画',photo:'光',travel:'旅',timeline:'程'}[category]||'记'}
function articleLimit(category){return 100000-(category==='timeline'?'[view:timeline]\n'.length:category==='travel'?'[album:travel]\n'.length:0)}
function mediaCounts(media=[]){return {images:media.filter(s=>mediaKind(s)==='image').length,videos:media.filter(s=>mediaKind(s)==='video').length}}
function mediaSummary(media=[]){const counts=mediaCounts(media);return [counts.images?counts.images+' 张图片':'',counts.videos?counts.videos+' 段视频':''].filter(Boolean).join(' · ')}
function eventDateValue(value){const date=new Date(value||Date.now());if(Number.isNaN(date.getTime()))return '';const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);return ['year','month','day'].map(type=>parts.find(p=>p.type===type).value).join('-')}
function displayDate(value){return new Date(value).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric'})}
function articleExcerpt(text){return String(text||'').replace(/^#{1,3}\s+/gm,'').replace(/\[([^\]]+)\]\([^\s)]+\)/g,'$1').replace(/\s+/g,' ').trim()}
function articleMarkup(text){
 const inline=s=>escape(s).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,(_,label,url)=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`);
 const lines=String(text||'').split(/\r?\n/),out=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(/^\|.+\|\s*$/.test(line)&&/^\|[\s:|\-]+\|\s*$/.test(lines[i+1]||'')){
   const cells=s=>s.trim().slice(1,-1).split('|').map(c=>c.trim());
   const head=cells(line);i++;const rows=[];
   while(/^\|.+\|\s*$/.test(lines[i+1]||'')){i++;rows.push(cells(lines[i]))}
   out.push('<div class="article-table-wrap" tabindex="0" role="region" aria-label="内容表格，可横向滑动"><table><thead><tr>'+head.map(c=>'<th scope="col">'+inline(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+inline(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');continue;
  }
  const heading=line.match(/^(#{1,3})\s+(.+)$/);
  if(heading){const level=Math.min(heading[1].length+1,4);out.push('<h'+level+'>'+inline(heading[2])+'</h'+level+'>')}
  else if(line.trim())out.push('<p>'+inline(line)+'</p>');
 }
 return out.join('');
}
function mediaMarkup(media,title){return media.map((url,i)=>mediaKind(url)==='video'?`<figure class="story-media story-video"><video controls playsinline preload="metadata" aria-label="${escape(title)}，视频 ${i+1}"><source src="${escape(url)}" type="${/\.webm(?:[?#]|$)/i.test(url)?'video/webm':'video/mp4'}">浏览器无法播放此视频。</video><figcaption>视频 ${i+1} <a href="${escape(url)}" target="_blank" rel="noopener noreferrer">单独打开 ↗</a><span>若无法播放，请使用 MP4（H.264 / AAC）或 WebM 格式。</span></figcaption></figure>`:`<figure class="story-media"><a href="${escape(url)}" target="_blank" rel="noopener noreferrer" aria-label="查看原图：${escape(title)}，图片 ${i+1}"><img src="${escape(url)}" alt="${escape(title)}，图片 ${i+1}" loading="lazy"></a></figure>`).join('')}
function currentPostId(){return new URLSearchParams(location.search).get('post')||(location.pathname.startsWith('/post/')?decodeURIComponent(location.pathname.split('/')[2]||''):null)}
function postURL(id){const url=new URL(location.href);if(url.pathname.startsWith('/post/'))url.pathname='/';url.searchParams.set('post',id);return url}
function pauseMedia(){document.querySelectorAll('#dialog video').forEach(video=>video.pause())}
let returnFocus=null;
function modal(html){pauseMedia();const dialog=$('#dialog');if(!dialog.open)returnFocus=document.activeElement;$('#dialog-content').innerHTML=html;dialog.removeAttribute('aria-labelledby');if($('#story-title'))dialog.setAttribute('aria-labelledby','story-title');if(!dialog.open)dialog.showModal();dialog.scrollTop=0}
function close(){if(dirty&&!confirm('还有未保存的修改，确定离开吗？'))return;dirty=false;pauseMedia();$('#dialog').close();if(currentPostId()){const url=new URL(location.href);if(url.pathname.startsWith('/post/'))url.pathname='/';url.searchParams.delete('post');history.pushState({},'',url)}returnFocus?.focus?.()}
$('#close').onclick=close;$('#dialog').addEventListener('cancel',e=>{e.preventDefault();close()});window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
function renderTimeline(){
 document.querySelectorAll('.left-sidebar,.right-sidebar').forEach(e=>e.hidden=true);
 $('.toolbar').hidden=true;$('#featured').innerHTML='';$('#heading').textContent='我的成长轨迹';
 for(const id of ['home-pagination','gallery-pagination'])if(document.getElementById(id))document.getElementById(id).hidden=true;
 $('#new').hidden=true;$('#account').textContent=admin?'退出管理 ↗':'管理登录 ↗';
 let controls=document.getElementById('timeline-controls');if(!controls){controls=document.createElement('div');controls.id='timeline-controls';$('.section-heading').append(controls)}
 controls.innerHTML=admin?'<button class="primary" id="timeline-add">＋ 记录一个时间点</button>':'<span class="timeline-note">每一程，都值得留下</span>';
 if(admin)$('#timeline-add').onclick=()=>editor({title:'',category:'timeline',body:'',images:[],date:new Date().toISOString()});
 const entries=posts.filter(p=>p.category==='timeline').sort((a,b)=>new Date(a.date)-new Date(b.date));
 let reflection=$('#timeline-reflection');if(!reflection){reflection=document.createElement('section');reflection.id='timeline-reflection';reflection.setAttribute('aria-label','写给成长');$('#grid').before(reflection)}
 reflection.innerHTML=`<div class="reflection-copy"><span class="reflection-label">ON GROWING / 关于成长</span><blockquote>不积跬步，无以至千里。</blockquote><cite>— <a href="https://www.edb.gov.hk/attachment/tc/curriculum-development/kla/chi-edu/resources/primary/lang/jileiwen/jilei_wen_007.pdf" target="_blank" rel="noopener noreferrer">荀子《劝学》 ↗</a></cite><p>把当下写成故事，让往后的自己，看见一路走来的光。</p></div><div class="journey-count"><strong>${String(entries.length).padStart(2,'0')}</strong><span>个值得记住的时间点</span><small>STILL GROWING, STILL BECOMING.</small></div>`;
 $('#grid').setAttribute('aria-label','成长轨迹，按时间先后排列');$('#grid').tabIndex=0;
 $('#grid').innerHTML=entries.length?entries.map((p,i)=>{const cover=firstImage(p.images),summary=mediaSummary(p.images),excerpt=articleExcerpt(p.body);return `<article class="timeline-stop ${i%2===0?'day-even':'day-odd'}"><time datetime="${escape(eventDateValue(p.date))}">${displayDate(p.date)}</time><span class="timeline-dot" aria-hidden="true"></span><button class="timeline-card" data-timeline="${escape(p.id)}" aria-label="阅读：${escape(p.title)}"><div class="timeline-cover">${cover?`<img src="${escape(cover)}" alt="${escape(p.title)}" loading="lazy">`:`<div class="timeline-placeholder"><span aria-hidden="true">${mediaCounts(p.images).videos?'▷':'✧'}</span><p>${mediaCounts(p.images).videos?'把此刻，留在影像里':'有些成长，写在字里行间'}</p></div>`}${summary?`<span class="timeline-media-count">${summary}</span>`:''}</div><div class="timeline-card-copy"><span class="timeline-chapter">CHAPTER ${String(i+1).padStart(2,'0')}${p.status==='draft'?' · 草稿':''}</span><h3>${escape(p.title)}</h3><p>${escape(excerpt.slice(0,100)||'打开这一页，重温这个时刻。')}</p><span class="timeline-read">阅读这一程 <span aria-hidden="true">↗</span></span></div></button>${admin&&!p.repositoryPublished?`<button class="outline" data-edit-timeline="${escape(p.id)}" aria-label="编辑时间点：${escape(p.title)}">编辑节点</button>`:''}</article>`}).join(''):'<div class="empty"><h3>从这里，记录新的旅程</h3><p>毕业、实习、第一次完成项目……把值得记住的时间留在这里。</p></div>';
 let closing=$('#timeline-closing');if(!closing){closing=document.createElement('aside');closing.id='timeline-closing';$('#grid').after(closing)}
 closing.innerHTML='<span aria-hidden="true">“</span><div><blockquote>逝者如斯夫，不舍昼夜。</blockquote><cite>— <a href="https://crd.ndl.go.jp/reference/entry/index.php?id=1000054339&amp;page=ref_view" target="_blank" rel="noopener noreferrer">孔子《论语·子罕》 ↗</a></cite></div><p>日子很长，值得慢慢记录。<br><small>Make room for who you are becoming.</small></p>';
 document.querySelectorAll('[data-timeline]').forEach(b=>b.onclick=()=>openPost(b.dataset.timeline));
 document.querySelectorAll('[data-edit-timeline]').forEach(b=>b.onclick=()=>editor(posts.find(p=>p.id===b.dataset.editTimeline)));
}

const views={timeline:['轨迹图','从校园走向下一段旅程，留下每一步的记录。'],home:['最近书写','在平凡日子里收集微光。'],writing:['文章','把学到的知识，写成自己的语言。'],archive:['归档','沿着时间，重访每一次记录。'],moments:['日常','一些短暂但值得留下的片段。'],gallery:['相册','把偶然留住，把时间收进一页页光影。'],about:['关于','一个创作者的生活与学习档案。']};
function render(){
 const published=posts.filter(p=>p.status==='published'),count=published.length,images=published.reduce((n,p)=>n+p.images.filter(s=>mediaKind(s)==='image').length,0);
 $('#profile-posts').textContent=$('#stat-posts').textContent=count;$('#profile-images').textContent=$('#stat-images').textContent=images;$('#stat-words').textContent=published.reduce((n,p)=>n+p.body.length,0).toLocaleString();$('#stat-last').textContent=count?new Date(published[0].date).toLocaleDateString('zh-CN'):'暂无';
 document.body.dataset.view=view;$('.hero').hidden=view!=='home';$('#page-intro').hidden=['home','about'].includes(view);$('.blog-layout').hidden=view==='about';$('#about-page').hidden=view!=='about';
 $('#page-title').textContent=views[view][0];$('#page-description').textContent=views[view][1];$('#page-eyebrow').textContent='YINXIANGS / '+view.toUpperCase();
 document.querySelectorAll('[data-view]').forEach(a=>{a.classList.toggle('active',a.dataset.view===view);if(a.dataset.view===view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
 if(view==='timeline'){renderTimeline();return}
 document.querySelectorAll('.left-sidebar,.right-sidebar,.toolbar').forEach(e=>e.hidden=false);
 for(const id of ['timeline-controls','timeline-reflection','timeline-closing'])document.getElementById(id)?.remove();
 const q=$('#search').value.toLowerCase();let list=posts.filter(p=>(view!=='home'||['life','study','work'].includes(p.category))&&(view!=='writing'||['study','work'].includes(p.category))&&(view!=='moments'||p.category==='life')&&(view!=='gallery'||['portrait','art','photo','travel'].includes(p.category))&&(tab==='all'||p.category===tab)&&(p.title+' '+p.body).toLowerCase().includes(q));

 let homeTotal=0,homePages=1,homeFeature=null;
 // Keep the "致16岁的顾F蓉" essay permanently in the homepage feature slot.
 // Match the title rather than relying on date order, so newer posts never displace it.
 const pinnedFeature=posts.find(p=>p.status==='published'&&(p.title||'').includes('致16')&&(p.title||'').includes('顾')&&(p.title||'').includes('蓉'))||null;
 if(view==='home'&&tab==='all'&&!q&&pinnedFeature)list=list.filter(p=>p.id!==pinnedFeature.id);
 if(view==='home'){
  const key=tab+'|'+q;if(key!==homeKey){homePage=1;homeKey=key}
  const pageSize=4;homeTotal=list.length;homePages=Math.max(1,Math.ceil(homeTotal/pageSize));homePage=Math.min(homePage,homePages);
  list=list.slice((homePage-1)*pageSize,homePage*pageSize);
  if(tab==='all'&&!q&&homePage===1){
   homeFeature=pinnedFeature|| (list[0]?.status==='published'?list[0]:null);
   if(!pinnedFeature&&homeFeature)list=list.slice(1);
  }
 }
 let homePager=$('#home-pagination');if(!homePager){homePager=document.createElement('nav');homePager.id='home-pagination';homePager.setAttribute('aria-label','首页文章翻页');$('#grid').after(homePager)}
 homePager.hidden=view!=='home'||homeTotal===0;
 homePager.innerHTML=homePager.hidden?'':`<span class="page-summary">共 ${homeTotal} 篇 · 第 ${homePage} / ${homePages} 页</span><button data-home-page="${homePage-1}" ${homePage===1?'disabled':''}>上一页</button>${Array.from({length:homePages},(_,i)=>`<button data-home-page="${i+1}" aria-label="第 ${i+1} 页" ${i+1===homePage?'aria-current="page"':''}>${i+1}</button>`).join('')}<button data-home-page="${homePage+1}" ${homePage===homePages?'disabled':''}>下一页</button>`;
 homePager.querySelectorAll('[data-home-page]').forEach(b=>b.onclick=()=>{homePage=Number(b.dataset.homePage);render();$('#collection').scrollIntoView({behavior:'smooth'})});
 const galleryOverview=view==='gallery'&&tab==='all'&&!q;
 let galleryTotal=0,galleryPages=1;
 if(view==='gallery'&&!galleryOverview){
  const key=tab+'|'+q;if(key!==galleryKey){galleryPage=1;galleryKey=key}
  list=list.flatMap(p=>p.images.filter(s=>mediaKind(s)==='image').map(image=>({...p,images:[image]})));
  galleryTotal=list.length;galleryPages=Math.max(1,Math.ceil(galleryTotal/9));galleryPage=Math.min(galleryPage,galleryPages);
  list=list.slice((galleryPage-1)*9,galleryPage*9);
 }
 let pager=$('#gallery-pagination');if(!pager){pager=document.createElement('nav');pager.id='gallery-pagination';pager.setAttribute('aria-label','相册翻页');$('#grid').after(pager)}
 pager.hidden=view!=='gallery'||galleryOverview||galleryTotal===0;
 pager.innerHTML=pager.hidden?'':`<span class="page-summary">共 ${galleryTotal} 张 · 第 ${galleryPage} / ${galleryPages} 页</span><button data-page="${galleryPage-1}" ${galleryPage===1?'disabled':''}>上一页</button>${Array.from({length:galleryPages},(_,i)=>`<button data-page="${i+1}" aria-label="第 ${i+1} 页" ${i+1===galleryPage?'aria-current="page"':''}>${i+1}</button>`).join('')}<button data-page="${galleryPage+1}" ${galleryPage===galleryPages?'disabled':''}>下一页</button>`;
 pager.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{galleryPage=Number(b.dataset.page);render();$('#collection').scrollIntoView({behavior:'smooth'})});
 $('#heading').textContent=tab==='all'?views[view][0]:names[tab];document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);const allowed=view==='gallery'?['all','portrait','art','photo','travel']:view==='moments'?['all','life']:view==='writing'?['all','study','work']:['all','life','study','work'];b.hidden=!allowed.includes(b.dataset.tab)});$('#album-link').hidden=view==='gallery';$('#new').hidden=!admin;$('#account').textContent=admin?'退出管理 ↗':'管理登录 ↗';
 const feature=homeFeature;$('#featured').innerHTML=view==='home'&&!q&&tab==='all'&&homePage===1&&(feature||homeTotal===0)?feature?`<button class="feature-story" data-id="${escape(feature.id)}">${firstImage(feature.images)?`<img src="${escape(firstImage(feature.images))}" alt="${escape(feature.title)}">`:'<div class="feature-landscape"></div>'}<div><span class="feature-pill">✧ 最新公开记录</span><h2>${escape(feature.title)}</h2><p>${escape(feature.body.slice(0,70))}</p><small>${new Date(feature.date).toLocaleDateString('zh-CN')} · ${names[feature.category]}</small></div></button>`:`<div class="feature-story welcome-feature"><div class="feature-landscape"></div><div><span class="feature-pill">🖌 THE FIRST PAGE</span><h2>让每一个平凡的日子，<br>都有迹可循。</h2><p>生活是灵感的来处，记录是与未来自己的对话。</p><small>YINXIANGS / PERSONAL JOURNAL</small></div></div>`:'';
 $('#grid').innerHTML=list.length?list.map((p,i)=>`<button class="card ${p.category}" data-id="${escape(p.id)}"><span class="card-index">${String(i+1).padStart(2,'0')}</span>${firstImage(p.images)?`<div class="photo-frame"><img loading="lazy" src="${escape(firstImage(p.images))}" alt="${escape(p.title)}"><span class="photo-count">${p.images.filter(s=>mediaKind(s)==='image').length} 张</span></div>`:`<div class="cover">${coverLetter(p.category)}</div>`}<div class="card-body"><div class="meta"><span>${names[p.category]}${p.status==='draft'?' · 草稿':''}</span><time>${new Date(p.date).toLocaleDateString('zh-CN')}</time></div><h3>${escape(p.title)}</h3><p>${escape(p.body.slice(0,100))}${p.body.length>100?'…':''}</p><span class="read-more">阅读记录 ↗</span></div></button>`).join(''):homeFeature?'':`<div class="empty"><p class="eyebrow">A BLANK PAGE, A NEW BEGINNING</p><h3>${q?'还没找到这段记忆':'这一页，等待你的故事。'}</h3><p>${q?'换个关键词，继续寻找。':admin?'点击「写一篇记录」，留下今天的光。':'公开内容将在这里慢慢积累。'}</p></div>`;
 if(view==='gallery'&&tab==='all'&&!q){
 $('#heading').textContent='相册分类';
 $('#grid').innerHTML=['portrait','art','photo','travel'].map((category,i)=>{const albums=posts.filter(p=>p.category===category),image=firstImage(albums.flatMap(p=>p.images));return `<button class="album-category" data-album="${category}"><div class="album-stack">${image?`<img src="${escape(image)}" alt="${names[category]}">`:`<span class="album-placeholder">${category==='portrait'?'旅':category==='art'?'画':'光'}</span>`}<span class="album-total">${albums.reduce((n,p)=>n+p.images.filter(s=>mediaKind(s)==='image').length,0)} 张</span></div><small>COLLECTION ${String(i+1).padStart(2,'0')}</small><h3>${names[category]} <span>↗</span></h3><p>${category==='travel'?'走过的地方，遇见的风景。':category==='portrait'?'在路上，记录人与风景。':category==='art'?'画纸上的想象与练习。':'校园与生活里的光影。'}</p></button>`}).join('');
 document.querySelectorAll('[data-album]').forEach(b=>b.onclick=()=>{tab=b.dataset.album;galleryPage=1;galleryKey='';render();$('#collection').scrollIntoView({behavior:'smooth'})});
 }
 document.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>openPost(b.dataset.id));
}
async function refresh(){posts=await api('posts');render()}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render();$('#collection').scrollIntoView({behavior:'smooth'})});$('#explore').onclick=()=>$('#collection').scrollIntoView({behavior:'smooth'});$('#search').oninput=render;
$('#account').onclick=async()=>{if(admin){try{await api('logout','POST');admin=false;await refresh()}catch(e){toast(e.message)}return}modal(`<p class="eyebrow">WELCOME BACK</p><h2>管理登录</h2><p>登录后编辑你的记录，访客可直接浏览公开内容。</p><form id="login"><label>账号<input name="email" type="email" autocomplete="username" value="yin2164933041@outlook.com" placeholder="输入管理邮箱" required></label><label>密码<input name="password" type="password" autocomplete="current-password" placeholder="输入密码" required></label><button class="primary">登录</button><p id="login-error" role="status" aria-live="polite"></p></form>`);const form=$('#login');form.onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{await api('login','POST',Object.fromEntries(new FormData(form)));admin=true;close();await refresh();toast('欢迎回来')}catch(err){$('#login-error').textContent=err.message}finally{button.disabled=false}}};
function openPost(id,push=true){
 const p=posts.find(p=>p.id===id);if(!p){modal('<h2>这篇记录暂时无法查看</h2><p>内容可能未发布，或已被移除。</p>');return}
 dirty=false;if(push)history.pushState({},'',postURL(p.id));
 modal(`<article class="story-reader"><p class="eyebrow">${names[p.category]} · <time datetime="${escape(eventDateValue(p.date))}">${displayDate(p.date)}</time>${p.status==='draft'?' · 仅自己可见':''}</p><h2 id="story-title">${escape(p.title)}</h2>${mediaSummary(p.images)?`<p class="story-media-summary">${mediaSummary(p.images)}</p>`:''}<div class="article-body">${articleMarkup(p.body)}</div><div class="article-images">${mediaMarkup(p.images,p.title)}</div></article><div class="actions"><button class="outline" id="share">复制分享链接</button>${admin&&!p.repositoryPublished?'<button class="primary" id="edit">编辑记录</button><button class="outline" id="delete">删除</button>':''}</div>`);
 $('#share').onclick=async()=>{if(p.status==='draft'){toast('草稿仅自己可见，请先发布');return}try{await navigator.clipboard.writeText(postURL(p.id).href);toast('分享链接已复制')}catch{toast('可复制浏览器地址栏中的链接')}};
 if(admin&&!p.repositoryPublished){$('#edit').onclick=()=>editor(p);$('#delete').onclick=async()=>{if(!confirm('确定删除这篇记录？此操作无法撤销。'))return;try{await api('posts/'+p.id,'DELETE');close();await refresh();toast('已删除')}catch(e){toast(e.message)}}}
}
function editor(p={title:'',category:'life',body:'',images:[]}){
 let images=[...(p.images||[])],uploading=false;dirty=false;
 modal(`<p class="eyebrow">MAKE A LITTLE MEMORY</p><h2 id="story-title">${p.id?'编辑这段记录':p.category==='timeline'?'记录一个时间点':'写一篇新的记录'}</h2><form id="editor"><label>标题<input name="title" value="${escape(p.title)}" maxlength="200" placeholder="给这段时光起个名字" required></label><div class="editor-meta"><label>收进哪个栏目<select name="category">${Object.entries(names).map(([v,n])=>`<option value="${v}" ${v===p.category?'selected':''}>${n}</option>`).join('')}</select></label><label id="event-date-field">时间点<input name="eventDate" type="date" value="${escape(eventDateValue(p.date||Date.now()))}"></label></div><label>文章正文<textarea name="body" maxlength="100000" placeholder="写下故事、收获，或想对未来的自己说的话…" aria-describedby="body-help">${escape(p.body)}</textarea></label><p id="body-help" class="editor-help">支持分段、# 标题和 [链接文字](https://网址)。预览后再发布，正文可单独成篇。</p><label class="media-upload">添加图片与视频<input id="files" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,.mp4,.webm" multiple aria-describedby="media-help"></label><p id="media-help" class="editor-help">图片 JPG / PNG / WebP，每张 ≤ 8MB；视频 MP4 / WebM，每段 ≤ 50MB；共最多 30 项。建议 MP4 使用 H.264 / AAC 编码。</p><p id="upload-status" role="status" aria-live="polite"></p><div class="thumbs" id="thumbs" aria-label="已添加的图片与视频"></div><p class="editor-help">可调整顺序；第一张图片作为封面，视频在详情中播放。</p><div class="actions"><button type="button" id="preview" class="outline">预览</button><button name="status" value="draft" class="outline">保存草稿</button><button name="status" value="published" class="primary">发布记录</button></div><p id="save-error" role="alert"></p></form>`);
 const form=$('#editor'),find=selector=>form.querySelector(selector),isCurrent=()=>$('#dialog').open&&form.isConnected&&$('#editor')===form;form.oninput=()=>dirty=true;
 function updateDateField(){const category=form.elements.category.value,timeline=category==='timeline';find('#event-date-field').hidden=!timeline;form.elements.eventDate.required=timeline;form.elements.body.maxLength=articleLimit(category);find('#body-help').textContent=`支持分段、# 标题和 [链接文字](https://网址)。最多 ${articleLimit(category)} 字，预览后再发布。`}
 form.elements.category.onchange=updateDateField;updateDateField();
 function thumbs(){
  const coverIndex=images.findIndex(s=>mediaKind(s)==='image');
  find('#thumbs').innerHTML=images.map((s,i)=>`<figure class="media-thumb">${mediaKind(s)==='video'?`<div class="video-thumb" aria-label="视频 ${i+1}"><span aria-hidden="true">▷</span><small>${/\.webm(?:[?#]|$)/i.test(s)?'WEBM':'MP4'}</small></div>`:`<img src="${escape(s)}" alt="已添加图片 ${i+1}">`}<figcaption>${i===coverIndex?'<span class="cover-badge">封面</span>':mediaKind(s)==='video'?'视频':'图片'} · ${i+1}</figcaption><div class="thumb-actions"><button type="button" data-up="${i}" aria-label="第 ${i+1} 项向前移动" ${i===0?'disabled':''}>前移</button><button type="button" data-down="${i}" aria-label="第 ${i+1} 项向后移动" ${i===images.length-1?'disabled':''}>后移</button><button type="button" data-remove="${i}" aria-label="移除第 ${i+1} 项">移除</button></div></figure>`).join('');
  find('#thumbs').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{images.splice(Number(b.dataset.remove),1);dirty=true;thumbs()});
  for(const [name,offset] of [['up',-1],['down',1]])find('#thumbs').querySelectorAll('[data-'+name+']').forEach(b=>b.onclick=()=>{const i=Number(b.dataset[name]);[images[i+offset],images[i]]=[images[i],images[i+offset]];dirty=true;thumbs()});
 }
 thumbs();
 find('#files').onchange=async e=>{
  const files=[...e.target.files];if(!files.length)return;
  uploading=true;const input=e.target;input.disabled=true;form.querySelectorAll('.actions button').forEach(b=>b.disabled=true);
  let completed=0;
  try{
   if(images.length+files.length>30)throw Error('图片和视频合计最多30项，请减少选择或先移除附件');
   for(const [index,file] of files.entries()){
    const video=/\.(mp4|webm)$/i.test(file.name)||file.type.startsWith('video/');
    if(!/\.(jpe?g|png|webp|mp4|webm)$/i.test(file.name))throw Error('仅支持 JPG、PNG、WebP 图片与 MP4、WebM 视频');
    if(file.size>(video?50:8)*1024*1024)throw Error(video?'单段视频不能超过50MB':'单张图片不能超过8MB');
    find('#upload-status').textContent=`正在上传 ${index+1} / ${files.length}：${file.name}…`;
    const result=await api('uploads','POST',file);if(!isCurrent())return;images.push(result.url);completed++;dirty=true;thumbs();
   }
   find('#upload-status').textContent=`已添加 ${completed} 项，保存草稿或发布后生效。`;
  }catch(err){if(isCurrent())find('#upload-status').textContent=(completed?`已保留本次成功上传的 ${completed} 项。`:'')+err.message}
  finally{uploading=false;input.value='';input.disabled=false;form.querySelectorAll('.actions button').forEach(b=>b.disabled=false)}
 };
 find('#preview').onclick=()=>{let area=find('#editor-preview');if(!area){area=document.createElement('section');area.id='editor-preview';form.append(area)}pauseMedia();area.innerHTML=`<hr><p class="eyebrow">发布前预览</p><h2>${escape(form.elements.title.value)}</h2><div class="article-body">${articleMarkup(form.elements.body.value)}</div><div class="article-images">${mediaMarkup(images,form.elements.title.value)}</div>`;area.scrollIntoView({behavior:'smooth'})};
 form.onsubmit=async e=>{
  e.preventDefault();if(uploading){toast('请等待附件上传完成');return}
  const status=e.submitter?.value||'draft',buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);find('#save-error').textContent='';
  try{
   const result=await api('posts','POST',{date:form.elements.category.value==='timeline'?new Date(form.elements.eventDate.value+'T12:00:00+08:00').toISOString():p.date,id:p.id,title:form.elements.title.value,category:form.elements.category.value,body:form.elements.body.value,images,status});
   if(!isCurrent())return;dirty=false;await refresh();if(!isCurrent())return;openPost(result.id);toast(status==='published'?'已公开发布，可分享给朋友':'草稿已保存，仅自己可见');
  }catch(err){if(isCurrent())find('#save-error').textContent=err.message}finally{buttons.forEach(b=>b.disabled=false)}
 };
}
$('#new').onclick=()=>editor();
window.onpopstate=()=>{const id=currentPostId();if(id)openPost(id,false);else{if(dirty&&!confirm('还有未保存的修改，确定离开吗？')){history.forward();return}dirty=false;pauseMedia();$('#dialog').close();returnFocus?.focus?.()}};
// APP_BOOTSTRAP
(async()=>{
 let shown=false,liveShown=false;
 const show=()=>{render();shown=true;const id=currentPostId();if(id&&!dirty&&!($('#dialog')?.open&&$('#editor')))openPost(id,false)};
 // Start both public sources before checking editing permissions. A stalled or
 // expired administrator session must never hide the public journal.
 const snapshot=(async()=>{try{const r=await fetch('./posts.json',{cache:'no-store'});if(!r.ok)throw Error('公开文章加载失败');const rows=await r.json();if(!liveShown){posts=rows.filter(p=>p.status==='published');show()}}catch{}})();
 try{await refresh();liveShown=true;shown=true;const id=currentPostId();if(id&&!dirty&&!($('#dialog')?.open&&$('#editor')))openPost(id,false)}
 catch(e){await snapshot;if(!shown){$('#grid').innerHTML='<div class="empty">暂时无法加载公开内容，请刷新重试。</div>';toast(e.message)}}
 try{
  admin=(await api('session')).admin;
  if(admin){await refresh();const id=currentPostId();if(id&&!dirty&&!($('#dialog')?.open&&$('#editor')))openPost(id,false)}else if(shown)render();
 }catch{admin=false;if(shown)render()}
})();
