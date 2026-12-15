const C='tam-v31';
const CORE=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','icon-180.png','icon-1024.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 const r=e.request;if(r.method!=='GET')return;
 const url=new URL(r.url);const same=url.origin===self.location.origin;
 // 화면(HTML)은 항상 최신을 먼저 받고, 인터넷이 없을 때만 저장본 사용
 if(r.mode==='navigate'||(same&&/\.html$|\/$/.test(url.pathname))){
  e.respondWith(fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(C).then(c=>c.put(r,cp));}return res;}).catch(()=>caches.match(r).then(m=>m||caches.match('index.html'))));return;}
 // 그림·글꼴 등은 저장본 우선
 e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok&&(same||url.hostname.includes('fonts.g'))){const cp=res.clone();caches.open(C).then(c=>c.put(r,cp));}return res;})));
});
// 매달 응원 푸시
self.addEventListener('push',e=>{
 let d={};try{d=e.data?e.data.json():{};}catch(x){}
 const title=d.title||'태초, 그리고 아멘';
 e.waitUntil(self.registration.showNotification(title,{body:d.body||'이번 달도 함께 말씀을 펼쳐요.',icon:'icon-192.png',badge:'icon-192.png',image:d.image,tag:d.tag||'cheer',data:{url:d.url||'./'}}));
});
self.addEventListener('notificationclick',e=>{
 e.notification.close();const url=(e.notification.data&&e.notification.data.url)||'./';
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if('focus' in c)return c.focus();}return self.clients.openWindow(url);}));
});
