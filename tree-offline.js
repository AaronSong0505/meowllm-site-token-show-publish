/* Only a verified public single-file room can enter this cache.
   Album data and remote gift requests never use it. */
'use strict';
const revision='26d2253a18a7fdfad6079e09eadb3d9b209088cdb35070e8d3f806a325a61206',room='/lite/',box='meow-christmas-static-lite-v1';
const pages=new Set(['/','/index.html',room,'/lite/index.html']);
const sourceURL=path=>new URL(path,self.location.origin).href;
const supported=u=>u.origin===self.location.origin&&pages.has(u.pathname)&&
  !u.searchParams.has('tree')&&!u.searchParams.has('gift');
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
// Root and lite now each contain the complete gallery. Cache only one verified
// edition locally. Never fetch the other edition just to create an offline copy.
const revisionHD='e0aaac5be40e95dc984484598966d5b7abc17f97abf5560201995b6a737a5248';
const version=url=>url.pathname.startsWith(room)?revision:revisionHD;
const fresh=r=>[revision,revisionHD].includes(r?.headers.get('X-Tree-Version'));
let writing;
async function keep(store,response,expected){
 if(!response.ok||response.status!==200||response.redirected||!(response.headers.get('content-type')||'').startsWith('text/html'))return;
 const bytes=await response.arrayBuffer();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!==expected)return;
 const safe=new Response(bytes,{headers:{'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'no-referrer','Cache-Control':'no-store','X-Tree-Version':expected}});
 await store.put(sourceURL(room),safe)
}
async function remember(u){
 const store=await caches.open(box);
 if(fresh(await store.match(sourceURL(room))))return;
 // Probe the browser's own HTTP cache after the page finishes streaming.
 // A miss must not download another multi-megabyte HTML file.
 const path=u.pathname+(['?room=cn7','?room=cn6','?room=cn5','?card=1'].includes(u.search)?u.search:'');
 const response=await fetch(sourceURL(path),{cache:'only-if-cached',mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout?.(5000)});
 await keep(store,response,version(u))
}
self.addEventListener('message',e=>{
 if(e.data?.type!=='save-public-room'||!e.source?.url)return;
 const u=new URL(e.source.url);
 if(!supported(u))return;
 if(!writing)writing=remember(u).catch(()=>{}).finally(()=>{writing=null});
 e.waitUntil(writing)
});
async function backup(){
 try{return await caches.match(sourceURL(room),{cacheName:box})}catch(_){return null}
}
async function navigate(req,background){
 const saved=backup(),ac=new AbortController();
 let timer,original;
 const online=fetch(req,{signal:ac.signal});
 // A fast offline error can arrive before the cache lookup.
 online.catch(()=>{});
 const local=await saved;
 try{
   if(!local||req.cache==='reload'||req.cache==='no-cache'){
     original=await online;
   }else {
     original=await Promise.race([online,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),fresh(local)?2400:5500)})]);
     if(!original){ac.abort();return local}
   }
   // Respect server redirects, access control and missing pages.
   if(local&&[500,502,503,504].includes(original.status))return local;
   if(!fresh(local)&&original.status===200&&original.clone){
     // A first-visit cache miss can be filled on the next real navigation.
     const copy=original.clone(),key=version(new URL(req.url));
     background.pin=caches.open(box).then(store=>keep(store,copy,key)).catch(()=>{})
   }
   return original
 }catch(err){if(local)return local;throw err}
 finally{clearTimeout(timer)}
}
self.addEventListener('fetch',e=>{
 const req=e.request;
 if(req.method==='GET'&&req.mode==='navigate'&&supported(new URL(req.url))){
   const background={},reply=navigate(req,background);
   e.respondWith(reply);
   e.waitUntil(reply.then(()=>background.pin,()=>{}))
 }
});
