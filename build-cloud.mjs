import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const projectRoot=dirname(fileURLToPath(import.meta.url));

export function replaceAPI(app,replacement){
 const start=app.indexOf('async function api('),end=app.indexOf('function mediaKind(',start);
 if(start<0||end<0)throw Error('Cannot find frontend API boundary');
 return app.slice(0,start)+replacement+'\n'+app.slice(end);
}

export function siteHTML(root,output,app,{readOnly=false}={}){
 mkdirSync(output,{recursive:true});
 let html=readFileSync(join(root,'public/index.html'),'utf8').replaceAll('href="/','href="./').replaceAll('src="/','src="./');
 // Styles and cache keys always follow the shared frontend source.
 for(const file of ['style.css','journal.css','journal-dark.css','timeline.css']){
  const css=readFileSync(join(root,'public',file),'utf8').replaceAll("url('/","url('./").replaceAll('url("/','url("./');
  writeFileSync(join(output,file),css);
  const hash=createHash('sha256').update(css).digest('hex').slice(0,12);
  html=html.replace('href="./'+file+'"','href="./'+file+'?v='+hash+'"');
 }
 const hash=createHash('sha256').update(app).digest('hex').slice(0,12);
 html=html.replace('src="./app.js"','src="./app.js?v='+hash+'"');
 if(readOnly)html=html.replace('id="account"','id="account" hidden');
 writeFileSync(join(output,'app.js'),app);
 writeFileSync(join(output,'index.html'),html);
 writeFileSync(join(output,'.nojekyll'),'');
}

export function buildCloud({root=projectRoot,output=join(root,'static-site'),contentSQL}={}){
 let app=replaceAPI(readFileSync(join(root,'public/app.js'),'utf8'),readFileSync(join(root,'backend/cloud-api.js'),'utf8'));
 app=app.replaceAll('href="/?','href="./?');
 app=app.replace('placeholder="输入管理邮箱"','value="yin2164933041@outlook.com" placeholder="输入管理邮箱"');
 const boot=app.indexOf('// APP_BOOTSTRAP');
 if(boot<0)throw Error('Startup marker missing');
 app=app.slice(0,boot)+`// APP_BOOTSTRAP
(async()=>{
 let shown=false;
 try{const r=await fetch('./posts.json',{cache:'no-store'});if(!r.ok)throw Error('公开文章加载失败');posts=await r.json();render();shown=true;const id=currentPostId();if(id)openPost(id,false)}catch{}
 try{
  admin=(await api('session')).admin;await refresh();
  const id=currentPostId();if(id&&!dirty)openPost(id,false);
 }catch(e){if(!shown){$('#grid').innerHTML='<div class="empty">暂时无法加载，请刷新重试。</div>';toast(e.message)}}
})();\n`;
 siteHTML(root,output,app);
 // Content migration is deliberately opt-in. A normal build never rewrites
 // snapshots, migrates records, or writes outside the selected output folder.
 if(contentSQL){
  const posts=JSON.parse(readFileSync(join(root,'static-site/posts.json'),'utf8'));
  const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
  const sql='begin;\n'+posts.map(p=>{
   const category=p.category==='timeline'?'life':p.category==='travel'?'photo':p.category;
   const body=p.category==='timeline'?'[view:timeline]\n'+p.body:p.category==='travel'?'[album:travel]\n'+p.body:p.body;
   return `insert into public.journal_posts(id,title,category,body,images,status,date) values(${[p.id,p.title,category,body,JSON.stringify(p.images),p.status,p.date].map(quote).join(',')}) on conflict(id) do nothing;`;
  }).join('\n')+'\ncommit;\n';
  mkdirSync(dirname(resolve(contentSQL)),{recursive:true});writeFileSync(resolve(contentSQL),sql);
 }
 return {output,mode:'cloud'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const option=name=>process.argv.find(arg=>arg.startsWith('--'+name+'='))?.slice(name.length+3);
 console.log(JSON.stringify(buildCloud({output:option('output')?resolve(option('output')):undefined,contentSQL:option('content-sql')})));
}
