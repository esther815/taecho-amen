// 태초, 그리고 아멘 — 매달 응원 푸시 서버 (Cloudflare Worker)
// 필요: KV 바인딩 SUBS, 비밀값 VAPID_PRIVATE_JWK, 변수 VAPID_PUBLIC, 크론 "*/10 * 1 * *"
const ORIGINS=['https://taechoamen.com','https://www.taechoamen.com','https://esther815.github.io'];
const SITE='https://taechoamen.com/';
const BATCH=40; // 무료 요금제 1회 실행당 외부 요청 50개 제한
const CHEER=[null,{"t":"한 달 만에 창조에서 족장 시대까지 건너왔어요.","s":"1월의 결심이 2월까지 살아남았다면, 그건 이미 습관입니다."},{"t":"요셉은 꿈을 꾸었고, 당신은 성경을 펼쳤습니다.","s":"이제 애굽을 나와 광야로 갑니다. 두 달을 지나온 걸음이면 충분합니다."},{"t":"레위기를 지나왔다면, 큰 고개 하나를 넘은 거예요.","s":"광야에서도 만나는 날마다 내렸습니다. 오늘 몫만 펼치면 됩니다."},{"t":"요단을 건넜어요. 여기서부터 약속의 땅입니다.","s":"광야 40년 끝에 들어선 땅처럼, 넉 달의 걸음이 여기까지 왔습니다."},{"t":"왕이 없던 시대를 지나, 왕을 세우는 이야기까지 왔어요.","s":"‘각각 그 소견에 옳은대로’ 살던 시대를 읽으며, 내 기준을 한 번 돌아보는 달."},{"t":"목동 다윗이 왕이 되었고, 1년은 반환점을 돌았어요.","s":"여섯 달을 걸어왔습니다. 남은 여섯 달도 지금처럼, 하루 한 걸음."},{"t":"지혜를 읽은 달, 그리고 나라가 둘로 나뉜 달.","s":"지혜를 알고도 갈라지는 게 사람입니다. 그래서 날마다 다시 읽습니다."},{"t":"요나도 도망쳤다가 돌아왔어요.","s":"밀린 날이 있다면 그냥 돌아오면 됩니다. 물고기 배 속보다는 훨씬 가까운 곳에서."},{"t":"이사야의 긴 예언 속으로 들어섰어요.","s":"선지자들의 경고는 무겁지만, 그 끝에는 언제나 위로가 기다립니다."},{"t":"눈물의 선지자 예레미야를 만나는 달이에요.","s":"남은 건 두 달. 여기까지 온 걸음이 아까워서라도, 계속."},{"t":"무너진 성 앞에서도 ‘주의 성실이 크도소이다’라고 노래했어요.","s":"이제 마지막 한 달. 아멘까지 서른 날 남짓 남았습니다."},{"t":"태초에서 아멘까지, 1년을 걸어왔어요.","s":"다 읽었든 조금 남았든, 이 1년은 헛되지 않았습니다. 새 1년이 기다립니다."}];

const te=new TextEncoder();
const b64u=b=>{let s='';new Uint8Array(b).forEach(x=>s+=String.fromCharCode(x));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
const ub64=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const r=atob(s);return Uint8Array.from(r,c=>c.charCodeAt(0));};
const cat=(...a)=>{const n=a.reduce((x,y)=>x+y.length,0),o=new Uint8Array(n);let p=0;for(const x of a){o.set(x,p);p+=x.length;}return o;};
async function hkdf(salt,ikm,info,len){const k=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,len*8));}

// RFC 8291 (aes128gcm) 본문 암호화
async function encrypt(sub,payload){
  const uaPub=ub64(sub.keys.p256dh),auth=ub64(sub.keys.auth);
  const as=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const asPub=new Uint8Array(await crypto.subtle.exportKey('raw',as.publicKey));
  const uaKey=await crypto.subtle.importKey('raw',uaPub,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:uaKey},as.privateKey,256));
  const ikm=await hkdf(auth,shared,cat(te.encode('WebPush: info\0'),uaPub,asPub),32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const cek=await hkdf(salt,ikm,te.encode('Content-Encoding: aes128gcm\0'),16);
  const nonce=await hkdf(salt,ikm,te.encode('Content-Encoding: nonce\0'),12);
  const key=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,cat(te.encode(payload),new Uint8Array([2]))));
  const rs=new Uint8Array([0,0,16,0]);
  return cat(salt,rs,new Uint8Array([asPub.length]),asPub,ct);
}
// VAPID 서명
async function vapid(env,endpoint){
  const aud=new URL(endpoint).origin;
  const h=b64u(te.encode(JSON.stringify({typ:'JWT',alg:'ES256'})));
  const c=b64u(te.encode(JSON.stringify({aud,exp:Math.floor(Date.now()/1000)+12*3600,sub:'https://taechoamen.com'})));
  const key=await crypto.subtle.importKey('jwk',JSON.parse(env.VAPID_PRIVATE_JWK),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,te.encode(h+'.'+c));
  return 'vapid t='+h+'.'+c+'.'+b64u(sig)+', k='+env.VAPID_PUBLIC;
}
async function sendPush(env,sub,obj){
  const body=await encrypt(sub,JSON.stringify(obj));
  return fetch(sub.endpoint,{method:'POST',headers:{Authorization:await vapid(env,sub.endpoint),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(3*86400),Urgency:'normal'},body});
}

// 한국 시간 기준 날짜
function kst(d=new Date()){const t=new Date(d.getTime()+9*3600e3);return {y:t.getUTCFullYear(),m:t.getUTCMonth()+1,d:t.getUTCDate()};}
function message(start){
  const n=kst(),[sy,sm]=String(start||'').split('-').map(Number);
  if(!sy||!sm)return null;
  const k=(n.y-sy)*12+(n.m-sm);
  if(k<1||k>12||!CHEER[k])return null;
  return {title:n.m+'월의 응원 · 태초, 그리고 아멘',body:CHEER[k].t+'\n'+CHEER[k].s,image:SITE+'cheer/m'+n.m+'.jpg',url:SITE,tag:'cheer-'+n.y+'-'+n.m};
}
async function keyOf(ep){return b64u(await crypto.subtle.digest('SHA-256',te.encode(ep))).slice(0,32);}
function cors(req){const o=req.headers.get('Origin');return {'Access-Control-Allow-Origin':ORIGINS.includes(o)?o:ORIGINS[0],'Access-Control-Allow-Methods':'POST, GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin'};}
const json=(req,o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json',...cors(req)}});

// 이번 달 발송: 10분마다 BATCH개씩 이어서 보냄
async function run(env){
  const n=kst(),job='job:'+n.y+'-'+n.m;
  const st=JSON.parse(await env.SUBS.get(job)||'{"cursor":null,"done":false,"sent":0,"gone":0}');
  if(st.done)return st;
  const page=await env.SUBS.list({prefix:'s:',limit:BATCH,cursor:st.cursor||undefined});
  const vals=await Promise.all(page.keys.map(k=>env.SUBS.get(k.name)));
  await Promise.all(page.keys.map(async(k,i)=>{
    if(!vals[i])return;const rec=JSON.parse(vals[i]),msg=message(rec.start);if(!msg)return;
    try{const r=await sendPush(env,rec.sub,msg);if(r.status===404||r.status===410){await env.SUBS.delete(k.name);st.gone++;}else if(r.ok)st.sent++;}catch(e){}
  }));
  st.cursor=page.list_complete?null:page.cursor;st.done=page.list_complete;
  await env.SUBS.put(job,JSON.stringify(st),{expirationTtl:40*86400});
  return st;
}

export default {
  async fetch(req,env){
    const u=new URL(req.url);
    if(req.method==='OPTIONS')return new Response(null,{headers:cors(req)});
    if(u.pathname==='/subscribe'&&req.method==='POST'){
      const b=await req.json().catch(()=>null);
      if(!b||!b.sub||!b.sub.endpoint||!b.sub.keys||!/^https:\/\//.test(b.sub.endpoint))return json(req,{ok:false},400);
      await env.SUBS.put('s:'+await keyOf(b.sub.endpoint),JSON.stringify({sub:{endpoint:b.sub.endpoint,keys:{p256dh:b.sub.keys.p256dh,auth:b.sub.keys.auth}},start:String(b.start||'').slice(0,10),at:Date.now()}));
      return json(req,{ok:true});
    }
    if(u.pathname==='/unsubscribe'&&req.method==='POST'){
      const b=await req.json().catch(()=>null);if(b&&b.endpoint)await env.SUBS.delete('s:'+await keyOf(b.endpoint));
      return json(req,{ok:true});
    }
    if(u.pathname==='/test'&&req.method==='POST'){ // 구독한 기기 한 대에 시험 발송
      const b=await req.json().catch(()=>null);if(!b||!b.endpoint)return json(req,{ok:false},400);
      const v=await env.SUBS.get('s:'+await keyOf(b.endpoint));if(!v)return json(req,{ok:false},404);
      const rec=JSON.parse(v),n=kst();
      const msg=message(rec.start)||{title:n.m+'월의 응원 · 태초, 그리고 아멘',body:'알림이 잘 도착했어요. 매달 1일 아침, 이렇게 응원을 보내 드릴게요.',image:SITE+'cheer/m'+n.m+'.jpg',url:SITE,tag:'test'};
      const r=await sendPush(env,rec.sub,msg);return json(req,{ok:r.ok,status:r.status});
    }
    return json(req,{ok:true,service:'taecho-push'});
  },
  async scheduled(ev,env,ctx){ if(kst().d===1)ctx.waitUntil(run(env)); }
};
