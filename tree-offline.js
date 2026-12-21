/* Only the verified, public single-file room can enter this cache.
   Album data and remote gift requests never use it. */
'use strict';
const revision='10e163f96a5c2dc4ec65d9d262f4c7c6150a2ebed582fcc793dae9b4e622865a',room='/lite/',box='meow-christmas-static-lite-v1';
const pages=new Set(['/','/index.html',room,'/lite/index.html']);
const sourceURL=path=>new URL(path,self.location.origin).href;
const supported=u=>u.origin===self.location.origin&&pages.has(u.pathname)&&
  !u.searchParams.has('tree')&&!u.searchParams.has('gift');
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
let writing;
async function remember(mode){
 const store=await caches.open(box);
 const previous=await store.match(sourceURL(room));
 if(previous?.headers.get('X-Tree-Version')===revision)return;
 // Only these public destinations may be fetched. No search text or hash is copied from a client.
 const path=mode==='card'?room+'?card=1':mode==='room'?room+'?room=cn5':room;
 let response=await fetch(sourceURL(path),{cache:'force-cache',mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout?.(30000)});
 if(!response.ok||response.status!==200||!(response.headers.get('content-type')||'').startsWith('text/html'))return;
 const bytes=await response.arrayBuffer();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!==revision)return;
 // Rebuild the response so the fallback has no URL, credentials, cookies or transfer headers.
 const safe=new Response(bytes,{headers:{'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'no-referrer','Cache-Control':'no-store','X-Tree-Version':revision}});
 await store.put(sourceURL(room),safe)
}
self.addEventListener('message',e=>{
 if(e.data?.type!=='save-public-room'||!e.source?.url||!supported(new URL(e.source.url)))return;
 if(!writing)writing=remember(e.data.mode).catch(()=>{}).finally(()=>{writing=null});
 e.waitUntil(writing)
});
async function backup(){
 try{return await caches.match(sourceURL(room),{cacheName:box})}catch(_){return null}
}
async function navigate(req){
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
     original=await Promise.race([online,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),5500)})]);
     if(!original){ac.abort();return local}
   }
   // Respect server redirects, access control and missing pages.
   if(local&&[500,502,503,504].includes(original.status))return local;
   return original
 }catch(err){if(local)return local;throw err}
 finally{clearTimeout(timer)}
}
self.addEventListener('fetch',e=>{
 const req=e.request;
 if(req.method==='GET'&&req.mode==='navigate'&&supported(new URL(req.url)))e.respondWith(navigate(req))
});
