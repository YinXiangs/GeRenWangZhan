import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, existsSync, writeFileSync, statSync, createReadStream } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMAGE_LIMIT, VIDEO_LIMIT, MEDIA_NAME, MEDIA_PATH, MEDIA_TYPES, inspectMedia } from './backend/media-validation.mjs';

const root=dirname(fileURLToPath(import.meta.url)),data=resolve(process.env.DATA_DIR||join(root,'data'));
mkdirSync(join(data,'uploads'),{recursive:true});
const db=new DatabaseSync(join(data,'journal.db'));
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY,title TEXT,category TEXT,body TEXT,images TEXT,status TEXT,date TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,expires INTEGER)');
const ownerEmail='yin2164933041@outlook.com';
const credentialFile=join(data,'admin-credential.json');
let credential;
if(process.env.ADMIN_PASSWORD){const salt=randomBytes(16).toString('hex');credential={salt,hash:scryptSync(process.env.ADMIN_PASSWORD,salt,64).toString('hex')}}
else if(existsSync(credentialFile))credential=JSON.parse(readFileSync(credentialFile,'utf8'));
else throw Error('请配置 ADMIN_PASSWORD 或本机管理员凭据');
const loginLimits=new Map();
// Revoke sessions issued by the former password login, and on server restart.
db.exec('DELETE FROM sessions');
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))};

// Drain rejected uploads without keeping their contents or closing the socket
// before the client can receive the size-limit response.
function readBytes(req,limit,message='请求内容过大') {
  return new Promise((resolve,reject)=>{
    let size=0,failed=false;const chunks=[];
    const tooLarge=()=>{failed=true;chunks.length=0;reject(Object.assign(Error(message),{status:413}))};
    if(Number(req.headers['content-length'])>limit){req.resume();tooLarge();return}
    req.on('data',chunk=>{if(failed)return;size+=chunk.length;if(size>limit)tooLarge();else chunks.push(chunk)});
    req.on('end',()=>{if(!failed)resolve(Buffer.concat(chunks,size))});
    req.on('error',reject);
  });
}
async function body(req){return JSON.parse((await readBytes(req,12*1024*1024,'请求内容过大')).toString('utf8')||'{}')}
function signedIn(req){const token=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('session='))?.slice(8);return token&&db.prepare('SELECT token FROM sessions WHERE token=? AND expires>?').get(createHash('sha256').update(token).digest('hex'),Date.now())}
function post(row){return {...row,images:JSON.parse(row.images)}}

async function upload(req,res) {
  const declared=(req.headers['content-type']||'application/octet-stream').split(';')[0].trim().toLowerCase();
  let bytes;
  if(declared==='application/json') {
    const value=await body(req);
    if(typeof value.content!=='string'||!value.content.length||value.content.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(value.content))throw Error('上传内容无效');
    bytes=Buffer.from(value.content,'base64');
  } else {
    if(!Object.values(MEDIA_TYPES).includes(declared)&&declared!=='application/octet-stream')return json(res,415,{error:'请上传 JPG、PNG、WebP 图片或 MP4、WebM 视频'});
    const image=declared.startsWith('image/');
    bytes=await readBytes(req,image?IMAGE_LIMIT:VIDEO_LIMIT,image?'单张图片不能超过8MB':'单个视频不能超过50MB');
  }
  const {ext,type}=inspectMedia(bytes,declared==='application/json'?'':declared);
  const name=randomBytes(16).toString('hex')+'.'+ext;
  writeFileSync(join(data,'uploads',name),bytes);
  return json(res,200,{url:'/media/'+name,type});
}

function serveMedia(req,res,path) {
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405,{'Allow':'GET, HEAD'}).end();
  const name=path.slice(7);
  if(!MEDIA_NAME.test(name))return res.writeHead(404).end();
  const file=join(data,'uploads',name);
  if(!existsSync(file))return res.writeHead(404).end();
  const size=statSync(file).size;
  res.setHeader('Content-Type',MEDIA_TYPES[name.split('.').pop()]);
  res.setHeader('Cache-Control','public, max-age=86400');
  res.setHeader('Accept-Ranges','bytes');
  let start=0,end=size-1;
  // A single byte range is sufficient for native browser seeking. HEAD ignores
  // Range (RFC 9110), and unsupported multi-ranges are rejected explicitly.
  if(req.headers.range&&req.method==='GET') {
    const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if(!match||(!match[1]&&!match[2]))return res.writeHead(416,{'Content-Range':`bytes */${size}`}).end();
    if(match[1]){start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),size-1):size-1}
    else {const suffix=Number(match[2]);start=Math.max(0,size-suffix)}
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start||(!match[1]&&Number(match[2])===0))return res.writeHead(416,{'Content-Range':`bytes */${size}`}).end();
    res.statusCode=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Length',end-start+1);
  if(req.method==='HEAD')return res.end();
  const stream=createReadStream(file,{start,end});
  stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}

const server=http.createServer(async(req,res)=>{try {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const url=new URL(req.url,'http://localhost'),path=url.pathname,admin=!!signedIn(req);
  if(path.startsWith('/api/')) {
    res.setHeader('Cache-Control','no-store');
    if(!['GET','HEAD'].includes(req.method)&&req.headers.origin&&req.headers.origin!==`${process.env.PUBLIC_ORIGIN||`http://${req.headers.host}`}`)return json(res,403,{error:'请求来源不匹配'});
    if(path==='/api/session'&&req.method==='GET')return json(res,200,{admin});
    if(path==='/api/login'&&req.method==='POST') {
      const b=await body(req),time=Date.now(),entry=loginLimits.get('owner');
      if(entry&&entry.until>time&&entry.count>=5)return json(res,429,{error:'尝试次数过多，请15分钟后重试'});
      const inputHash=scryptSync(String(b.password||'').slice(0,1024),credential.salt,64);
      if(typeof b.email!=='string'||b.email.trim().toLowerCase()!==ownerEmail||!timingSafeEqual(inputHash,Buffer.from(credential.hash,'hex'))) {
        loginLimits.set('owner',{count:entry&&entry.until>time?entry.count+1:1,until:time+900000});
        return json(res,401,{error:'账号或密码不正确'});
      }
      loginLimits.delete('owner');
      const now=Date.now();db.prepare('DELETE FROM sessions WHERE expires<?').run(now);
      const token=randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions VALUES(?,?)').run(createHash('sha256').update(token).digest('hex'),now+86400000);
      res.setHeader('Set-Cookie',`session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${process.env.PUBLIC_ORIGIN?.startsWith('https:')?'; Secure':''}`);
      return json(res,200,{ok:true});
    }
    if(path==='/api/logout'&&req.method==='POST') {
      const token=(req.headers.cookie||'').match(/(?:^|;\s*)session=([^;]+)/)?.[1];
      if(token)db.prepare('DELETE FROM sessions WHERE token=?').run(createHash('sha256').update(token).digest('hex'));
      res.setHeader('Set-Cookie','session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return json(res,200,{ok:true});
    }
    if(path==='/api/posts'&&req.method==='GET') {
      const rows=db.prepare(admin?'SELECT * FROM posts ORDER BY date DESC':"SELECT * FROM posts WHERE status='published' ORDER BY date DESC").all();
      return json(res,200,rows.map(post));
    }
    if(!admin)return json(res,401,{error:'请先登录'});
    if(path==='/api/uploads'&&req.method==='POST')return await upload(req,res);
    if(path==='/api/posts'&&req.method==='POST') {
      const b=await body(req);
      if(typeof b.title!=='string'||!b.title.trim()||b.title.trim().length>200||!['life','study','work','portrait','art','photo','travel','timeline'].includes(b.category)||!['draft','published'].includes(b.status)||typeof (b.body??'')!=='string'||String(b.body||'').length>100000||!Array.isArray(b.images)||b.images.length>30||b.images.some(x=>typeof x!=='string'||!MEDIA_PATH.test(x))||b.id!==undefined&&(typeof b.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(b.id)))return json(res,400,{error:'请检查标题、分类和附件（图片与视频合计最多30项）'});
      const id=b.id||randomBytes(12).toString('hex'),old=db.prepare('SELECT date FROM posts WHERE id=?').get(id);
      const date=b.date??old?.date??new Date().toISOString();
      if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(date)||!Number.isFinite(Date.parse(date)))return json(res,400,{error:'请选择有效的时间点'});
      db.prepare('INSERT INTO posts VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,category=excluded.category,body=excluded.body,images=excluded.images,status=excluded.status,date=excluded.date').run(id,b.title.trim(),b.category,b.body||'',JSON.stringify(b.images),b.status,new Date(date).toISOString());
      return json(res,200,{id});
    }
    if(path.startsWith('/api/posts/')&&req.method==='DELETE'){db.prepare('DELETE FROM posts WHERE id=?').run(path.split('/').pop());return json(res,200,{ok:true})}
    return json(res,404,{error:'接口不存在'});
  }
  if(path.startsWith('/media/'))return serveMedia(req,res,path);
  if(path==='/avatar.jpg'){res.setHeader('Content-Type','image/jpeg');res.setHeader('Cache-Control','public,max-age=3600');return res.end(readFileSync(join(root,'public','avatar.jpg')))}
  if(path==='/hero.png'){res.setHeader('Content-Type','image/png');res.setHeader('Cache-Control','public,max-age=3600');return res.end(readFileSync(join(root,'public','hero.png')))}
  const file=['/app.js','/style.css','/theme.css','/motion.css','/motion.js','/dark.css','/polish.css','/journal.css','/journal-dark.css','/timeline.css'].includes(path)?path.slice(1):'index.html';
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8');res.end(readFileSync(join(root,'public',file)));
} catch(e) {if(!res.headersSent)json(res,e.status||400,{error:e.message||'请求失败'});else res.destroy()}});
server.listen(Number(process.env.PORT??3000),'0.0.0.0',()=>console.log('个人记录站已启动 http://localhost:'+server.address().port));
