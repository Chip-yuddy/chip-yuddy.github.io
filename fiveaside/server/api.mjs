// The league server. Takes a tiny database adapter so the same code runs in tests and on Supabase.
import * as C from './core.mjs';
const oops=(m,s=400)=>{throw Object.assign(new Error(m),{user:true,s})};
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''),rand=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const sha=async t=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)));
async function pinHash(pin,salt){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:60000},k,256))}
const keyOf=n=>n.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const newCode=()=>[...crypto.getRandomValues(new Uint8Array(5))].map(x=>'BCDFGHJKLMNPQRSTVWXZ'[x%20]).join('');

async function enter(db,b,now){const name=C.clean(b.name,18),key=keyOf(name),pin=String(b.pin??'');if(key.length<2)oops('Pick a manager name with at least two letters.');if(!/^\d{4}$/.test(pin))oops('The PIN needs to be four digits.');
  let m=await db.manager(key);
  if(b.fresh){if(m)oops('That manager name is taken. If it’s yours, choose “I’ve played before”.');if(await db.recent(new Date(now-36e5).toISOString())>=40)oops('Lots of people are joining right now. Try again in a while.',429);
    const salt=rand(12);m=await db.addManager({name,name_key:key,pin_salt:salt,pin_hash:await pinHash(pin,salt)});if(!m)oops('That manager name has just been taken.')}
  else{const no='That name and PIN don’t match.';if(!m)oops(no,401);if(m.locked_until&&Date.parse(m.locked_until)>now)oops('Too many wrong PINs. Try again in 15 minutes.',429);
    if(await pinHash(pin,m.pin_salt)!==m.pin_hash){const f=m.fails+1;await db.setManager(m.id,f>=6?{fails:0,locked_until:new Date(now+9e5).toISOString()}:{fails:f});oops(no,401)}}
  const token=rand(24);await db.setManager(m.id,{fails:0,locked_until:null,tokens:[...(m.tokens||[]),await sha(token)].slice(-6)});return{token:m.id+'.'+token,name:m.name}}
async function who(db,b){const[id,t]=String(b.token||'').split('.');if(!/^[0-9a-f-]{36}$/.test(id||'')||!t)oops('Please sign in again.',401);const m=await db.byId(id);if(!m||!m.tokens.includes(await sha(t)))oops('Please sign in again.',401);return m}

// read, change, bring up to date, save; start over if somebody else got in first
async function edit(db,code,now,f){code=String(code||'').toUpperCase().replace(/[^A-Z]/g,'');for(let n=0;n<6;n++){const l=await db.league(code);if(!l)oops('There’s no league with that code. Check it and try again.',404);
    const d=l.doc,was=JSON.stringify(d),shows=new Map();C.advance(d,now,shows);let err=null;if(f)try{await f(d)}catch(e){err=e}if(!err)C.advance(d,now,shows);
    if(JSON.stringify(d)===was||await db.save(code,l.version,d,d.members.filter(m=>m.id).map(m=>m.id),Object.fromEntries(shows))){if(err)throw err;return d}}
  oops('Everybody pressed at once. Please try again.',409)}
const belong=(d,me)=>{if(!d.members.some(m=>m.id===me.id))oops('You’re not in that league.',403)};

export async function api(db,b,now=Date.now()){
  if(b.do==='enter')return enter(db,b,now);
  const me=await who(db,b);let d;const view=()=>({league:C.view(d,me,now)});
  switch(b.do){
    case'home':{const l=await db.mine(me.id);return{name:me.name,cups:l.flatMap(({doc:d})=>d.honours.filter(h=>h.champ.id===me.id).map(h=>({league:d.name,season:h.season,five:h.champ.five}))),leagues:l.map(({doc:d})=>({code:d.code,name:d.name,status:d.status,season:d.season,teams:d.members.filter(m=>!m.ai).length,next:d.kicks?.find(k=>k>now)||null,yours:d.status==='draft'&&d.members[d.order[d.picks.length]]?.id===me.id,live:d.kicks?.findIndex(k=>now>=k&&now<k+720e3)??-1}))}}
    case'create':{const l=await db.mine(me.id);if(l.filter(x=>x.doc.owner===me.id).length>=5)oops('You already run five leagues. That’s plenty.');for(let n=0;n<6;n++){const c=newCode(),x=C.create(c,b.name,me,b.team);if(await db.addLeague(c,x,[me.id])){d=x;return view()}}return oops('Couldn’t make a code. Please try again.')}
    case'join':d=await edit(db,b.code,now,d=>C.join(d,me,b.team));return view();
    case'leave':await edit(db,b.code,now,d=>{belong(d,me);C.leave(d,me)});return{ok:1};
    case'league':d=await edit(db,b.code,now,d=>belong(d,me));return view();
    case'start':d=await edit(db,b.code,now,d=>{belong(d,me);C.start(d,me,b,now)});return view();
    case'pick':d=await edit(db,b.code,now,d=>{belong(d,me);C.pick(d,me,b.player,now)});return view();
    case'talk':d=await edit(db,b.code,now,d=>{belong(d,me);C.talk(d,me,b,now)});return view();
    case'again':d=await edit(db,b.code,now,d=>{belong(d,me);C.again(d,me)});return view();
    case'watch':{d=await edit(db,b.code,now,d=>belong(d,me));const r=+b.round,n=+b.n;return C.listen(d,await db.show(C.showId(d,r,n)),r,n,now)}
    case'board':{const rows=C.board((await db.all()).map(x=>x.doc)),names=await db.names(rows.map(r=>r.id));return{rows:rows.map(({id,...r})=>({...r,name:names[id]||'Manager',you:id===me.id}))}}
  }
  oops('Unknown request.')}
