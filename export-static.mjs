import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {replaceAPI,siteHTML} from './build-cloud.mjs';

const projectRoot=dirname(fileURLToPath(import.meta.url));

export function exportStatic({root=projectRoot,output=join(root,'static-site'),data=resolve(process.env.DATA_DIR||join(root,'data'))}={}){
 mkdirSync(join(output,'media'),{recursive:true});
 const db=new DatabaseSync(join(data,'journal.db'),{readOnly:true});
 let rows;try{rows=db.prepare("SELECT id,title,category,body,images,status,date FROM posts WHERE status='published' ORDER BY date DESC").all()}finally{db.close()}
 const posts=rows.map(row=>({...row,images:JSON.parse(row.images).map(path=>{
  if(!/^\/media\/[a-f0-9]{32}\.(jpg|png|webp|mp4|webm)$/.test(path))throw Error('非法附件路径');
  copyFileSync(join(data,'uploads',path.slice(7)),join(output,path.slice(1)));return './'+path.slice(1);
 })}));
 for(const file of ['hero.png','avatar.jpg'])copyFileSync(join(root,'public',file),join(output,file));
 let app=replaceAPI(readFileSync(join(root,'public/app.js'),'utf8'),"async function api(path,method='GET'){if(path==='session'&&method==='GET')return {admin:false};if(path==='posts'&&method==='GET'){const response=await fetch('./posts.json');if(!response.ok)throw Error('内容加载失败');return response.json()}throw Error('静态网站不提供编辑功能')}");
 app=app.replaceAll('href="/?','href="./?');
 siteHTML(root,output,app,{readOnly:true});
 writeFileSync(join(output,'posts.json'),JSON.stringify(posts));
 return {output,publishedPosts:posts.length,attachments:posts.reduce((n,p)=>n+p.images.length,0)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const option=name=>process.argv.find(arg=>arg.startsWith('--'+name+'='))?.slice(name.length+3);
 console.log(JSON.stringify(exportStatic({output:option('output')?resolve(option('output')):undefined,data:option('data-dir')?resolve(option('data-dir')):undefined})));
}
