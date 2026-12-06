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

