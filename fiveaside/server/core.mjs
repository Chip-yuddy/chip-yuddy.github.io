// League rules for Five-a-side Dream Team Manager. Pure functions over one league document, so they can be tested without a server.
import {PLAYERS as P,newMatch,playHalf,rivalTac,newTac,fixtures,rng,ORDERS,KEEP,DIALS} from './engine.mjs';
export const SIZE=6,ROUNDS=10,START=25,BREAK=390,AFTER=6;            // BREAK: seconds from kick-off to the second half
const by=new Map(P.map(p=>[p.id,p])),FX=fixtures();
const AI=['Lamppost Rovers','Sporting Chance','Dynamo Sofa','Inter Mittent','Real Ale United','Atletico Breathless','Car Park Wanderers','Old Knees Athletic'];
const oops=m=>{throw Object.assign(new Error(m),{user:true})};
const R=()=>Math.random(),seed=()=>1+Math.floor(R()*2e9);
const shuffle=l=>{l=[...l];for(let i=l.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[l[i],l[j]]=[l[j],l[i]]}return l};
export const clean=(s,n)=>String(s??'').replace(/[^\p{L}\p{N} .,'&!?-]/gu,'').replace(/\s+/g,' ').trim().slice(0,n);

export function create(code,name,me,team){return{code,name:clean(name,28)||'The League',owner:me.id,season:1,status:'lobby',members:[member(me,team)],honours:[]}}
const member=(me,team)=>({id:me.id,name:me.name,team:clean(team,22)||me.name+' FC',budget:START});
export function join(d,me,team){if(d.members.some(m=>m.id===me.id))return;if(d.status!=='lobby')oops('That league has already started. You can join when the next season opens.');
  if(d.members.length>=SIZE)oops('That league is full. Six teams is the limit.');const m=member(me,team);if(d.members.some(x=>x.team.toLowerCase()===m.team.toLowerCase()))oops('Somebody in that league already has that team name.');d.members.push(m)}
export function leave(d,me){if(d.status!=='lobby')oops('You can only leave before the draft starts.');if(d.owner===me.id&&d.members.length>1)oops('You started this league, so you can’t leave while others are in it.');d.members=d.members.filter(m=>m.id!==me.id)}

// ---------- The draft: each player can be signed once ----------
export function start(d,me,{kicks,pace},now){if(d.owner!==me.id)oops('Only the manager who set the league up can start the draft.');if(d.status!=='lobby')oops('The draft has already started.');if(d.members.length<2)oops('You need at least one other manager first.');
  const k=(kicks||[]).map(x=>Date.parse(x));if(k.length!==ROUNDS||k.some(x=>!Number.isFinite(x)))oops('Those match dates don’t look right.');
  if(k[0]<now+10*60e3)oops('The first match needs to be at least ten minutes away.');if(k[9]>now+400*864e5||k.some((x,i)=>i&&x-k[i-1]<12*60e3))oops('Those match dates don’t look right.');
  d.kicks=k;d.pace=[90,43200].includes(+pace)?+pace:90;const names=shuffle(AI.filter(n=>!d.members.some(m=>m.team===n)));const top=Math.max(...d.members.map(m=>m.budget));
  while(d.members.length<SIZE)d.members.push({ai:true,name:'Computer',team:names.pop(),budget:Math.round(START+(top-START)*.75)});
  const o=shuffle(d.members.map((_,i)=>i));d.order=[0,1,2,3,4].flatMap(r=>r%2?[...o].reverse():o);d.picks=[];d.turnAt=now;d.status='draft'}
export const squad=(d,m)=>(d.picks||[]).filter(x=>x.m===m).map(x=>by.get(x.p));
// which of the five places a player would take: 0 keeper, 1 defender, 2 midfielder, 3 forward, 4 anyone outfield
const SLOT={GK:0,DEF:1,MID:2,FWD:3};
export function slots(five){const s=[null,null,null,null,null];for(const p of five){const i=SLOT[p.p];if(!s[i])s[i]=p;else s[4]=p}return s}
const fits=(five,p)=>{const s=slots(five);return!s[SLOT[p.p]]||(p.p!=='GK'&&!s[4])};
const money=(d,m)=>{const f=squad(d,m);return{f,left:d.members[m].budget-f.reduce((a,p)=>a+p.v,0),need:5-f.length}};
export const most=(d,m)=>{const{left,need}=money(d,m);return left-(need-1)};// keep £1m back for each empty shirt
function sign(d,m,p,now,auto){d.picks.push({m,p:p.id,...(auto?{auto:1}:{})});d.turnAt=now;if(d.picks.length===d.order.length)season(d)}
export function pick(d,me,id,now){if(d.status!=='draft')oops('The draft isn’t running.');const m=d.order[d.picks.length];if(d.members[m].id!==me.id)oops('It isn’t your turn yet.');const p=by.get(+id);if(!p)oops('No such player.');
  if(d.picks.some(x=>x.p===p.id))oops(p.s+' has already been signed.');const{f}=money(d,m);if(!fits(f,p))oops('You have no room for another '+{GK:'goalkeeper',DEF:'defender',MID:'midfielder',FWD:'forward'}[p.p]+'.');
  if(p.v>most(d,m))oops(`You can spend up to £${most(d,m)}m on this pick, keeping £1m back for each empty shirt.`);sign(d,m,p,now)}
function auto(d,now){const m=d.order[d.picks.length],{f,left,need}=money(d,m),cap=most(d,m),aim=need===1?cap:Math.min(cap,Math.max(1,Math.round(left/need*(1+R()*.7)))),gone=new Set(d.picks.map(x=>x.p));
  const ok=P.filter(p=>!gone.has(p.id)&&fits(f,p)&&p.v<=cap);let l=ok.filter(p=>p.v<=aim);if(!l.length)l=ok;const top=Math.max(...l.map(p=>p.v));l=l.filter(p=>p.v>=top-1);
  const pos=shuffle([...new Set(l.map(p=>p.p))])[0];sign(d,m,shuffle(l.filter(p=>p.p===pos))[0],now,true)}
function season(d){d.status='season';const seat=shuffle(d.members.map((_,i)=>i));d.rounds=FX.map(r=>r.map(([h,a])=>({h:seat[h],a:seat[a],seed:seed()})))}

// ---------- Tactics ----------
export function tidy(t,mine,theirs){const o=newTac(),pickOf=(k)=>DIALS[k][t?.[k]]?t[k]:o[k],ids=new Map(mine.map(p=>[p.id,p])),opp=new Set(theirs.filter(p=>p.p!=='GK').map(p=>p.id));const r=newTac({plan:pickOf('plan'),style:pickOf('style'),press:pickOf('press'),mood:['fire','calm','praise'].includes(t?.mood)?t.mood:''});
  for(const k of['pen','fk']){const p=ids.get(+t?.[k]);if(p&&p.p!=='GK')r[k]=p.id}
  for(const[id,v]of Object.entries(t?.orders||{}).slice(0,12)){const p=ids.get(+id);if(!p||!v)continue;if(p.p==='GK'){if(KEEP[v.o])r.orders[p.id]={o:v.o}}else if(v.o==='mark'){if(opp.has(+v.x))r.orders[p.id]={o:'mark',x:+v.x}}else if(ORDERS[v.o])r.orders[p.id]={o:v.o}}return r}
const mine=(d,me)=>d.members.findIndex(m=>m.id===me.id);
export function talk(d,me,{round,half,tac},now){const i=mine(d,me),g=d.rounds?.[round]?.find(x=>x.h===i||x.a===i);if(!g)oops('You don’t have a match there.');const k=d.kicks[round];
  if(half===1&&now>=k)oops('They’ve already kicked off.');if(half===2&&(now<k||now>=k+BREAK*1e3))oops('The second half has started without you.');if(half!==1&&half!==2)oops('Which half?');
  const o=g.h===i?g.a:g.h;(g.tac??={})[(g.h===i?'h':'a')+half]=tidy(tac,squad(d,i),squad(d,o));}

// ---------- Playing the matches ----------
const side=(d,i)=>({name:d.members[i].team,five:slots(squad(d,i)).filter(Boolean)});
function tactics(d,g,s,half,sc){const i=g[s],m=d.members[i];if(m.ai){const x=s==='h'?0:1;return rivalTac(g.seed+x,half===2?sc[1-x]-sc[x]:0)}
  const t=g.tac||{};return (half===2&&t[s+2])||t[s+1]||m.tac||newTac()}
export const showId=(d,r,n)=>`${d.code}-${d.season}-${r}-${n}`;
/** Bring the league up to date. shows is a Map the caller saves: match id to everything the commentator needs. */
export function advance(d,now,shows=new Map()){let ch=false;
  while(d.status==='draft'){const m=d.members[d.order[d.picks.length]],late=now>=d.turnAt+d.pace*1e3||now>=d.kicks[0]-60e3;if(!m.ai&&!late)break;auto(d,m.ai?now:Math.min(now,d.turnAt+d.pace*1e3));ch=true}
  if(d.status!=='season')return ch;
  d.rounds.forEach((r,ri)=>{const k=d.kicks[ri];if(now<k)return;r.forEach((g,n)=>{if(g.end)return;const id=showId(d,ri,n);
    const M=newMatch(g.seed,side(d,g.h),side(d,g.a));g.t1??=[tactics(d,g,'h',1),tactics(d,g,'a',1)];const e1=playHalf(M,1,g.t1),s1=[...M.score];
    if(!g.on){g.on=1;ch=true;shows.set(id,{e1,g1:[...M.goals],s1,x1:[...M.sent],off:{...M.off}});
      for(const s of['h','a']){const m=d.members[g[s]];if(!m.ai){const t=structuredClone(g.t1[s==='h'?0:1]);t.mood='';for(const q in t.orders)if(t.orders[q].o==='mark')delete t.orders[q];m.tac=t}}}
    if(now<k+BREAK*1e3)return;const e2=playHalf(M,2,[tactics(d,g,'h',2,s1),tactics(d,g,'a',2,s1)]);
    g.sc=[...M.score];g.end=k+Math.round((BREAK+e2.at(-1).t+AFTER)*1e3);delete g.tac;delete g.t1;ch=true;
    shows.set(id,{e1,g1:M.goals.filter(x=>x.min<=300),s1,x1:M.sent.filter(x=>x.min<=300),e2,goals:M.goals,sent:M.sent,score:M.score,stats:M.stats,pts:M.pts})})});
  if(d.rounds.every(r=>r.every(g=>g.end&&now>=g.end))){finish(d,now);ch=true}return ch}
export function table(d,now){const t=d.members.map((_,i)=>({i,p:0,w:0,d:0,l:0,f:0,a:0,pts:0}));(d.rounds||[]).flat().forEach(g=>{if(!g.end||now<g.end)return;const H=t[g.h],A=t[g.a],[x,y]=g.sc;H.p++;A.p++;H.f+=x;H.a+=y;A.f+=y;A.a+=x;
    if(x===y){H.d++;A.d++;H.pts++;A.pts++}else{const[W,L]=x>y?[H,A]:[A,H];W.w++;W.pts+=3;L.l++}});return t.sort((x,y)=>y.pts-x.pts||(y.f-y.a)-(x.f-x.a)||y.f-x.f||x.i-y.i)}
function finish(d,now){const t=table(d,now);d.status='done';d.prizes={};t.forEach((r,n)=>{const m=d.members[r.i],w=Math.floor(r.w/2)+([3,2,1][n]||0);m.budget+=w;d.prizes[r.i]=w});
  d.honours.push({season:d.season,at:d.kicks[9],rows:t.filter(r=>!d.members[r.i].ai).map(r=>({id:d.members[r.i].id,pos:t.indexOf(r)+1,w:r.w,d:r.d,l:r.l,f:r.f,a:r.a})),champ:{id:d.members[t[0].i].id||null,team:d.members[t[0].i].team,five:squad(d,t[0].i).map(p=>p.s)}})}
export function again(d,me){if(d.owner!==me.id)oops('Only the manager who set the league up can open the next season.');if(d.status!=='done')oops('This season isn’t over yet.');d.season++;d.status='lobby';d.members=d.members.filter(m=>!m.ai).map(({tac,...m})=>m);for(const k of['kicks','order','picks','rounds','turnAt','prizes','pace'])delete d[k]}

// ---------- What each manager is allowed to see ----------
export function view(d,me,now){const i=mine(d,me),v={now,code:d.code,name:d.name,season:d.season,status:d.status,owner:d.owner===me.id,you:i,honours:d.honours.map(h=>({season:h.season,team:h.champ.team,you:h.champ.id===me.id,five:h.champ.five})),members:d.members.map((m,n)=>({name:m.name,team:m.team,budget:m.budget,ai:!!m.ai,five:squad(d,n).map(p=>p.id)}))};
  if(d.status==='draft'){v.order=d.order;v.picks=d.picks;v.turn=d.order[d.picks.length];v.until=Math.min(d.turnAt+d.pace*1e3,d.kicks[0]-60e3);v.most=most(d,i)}
  if(d.kicks)v.kicks=d.kicks;
  if(d.rounds){v.table=table(d,now);v.rounds=d.rounds.map((r,ri)=>r.map(g=>({h:g.h,a:g.a,on:now>=d.kicks[ri],done:!!g.end&&now>=g.end,...(g.end&&now>=g.end?{sc:g.sc}:{})})));
    const ri=d.kicks.findIndex(k=>now<k);if(ri>=0){const g=d.rounds[ri].find(x=>x.h===i||x.a===i);v.talk=g.tac?.[(g.h===i?'h':'a')+1]||null;const o=g.h===i?g.a:g.h;if(d.members[o].ai){const t=rivalTac(g.seed+(g.h===o?0:1));v.tip={style:t.style,press:t.press}}}
    v.last=d.members[i].tac||null}
  if(d.prizes)v.prize=d.prizes[i];return v}
/** The commentary for one match, holding back anything that hasn't happened yet. */
export function listen(d,show,round,n,now){const g=d.rounds?.[round]?.[n],k=d.kicks?.[round];if(!g||now<k||!show)oops('That match hasn’t kicked off yet.');const x={now,kick:k,h:g.h,a:g.a,home:d.members[g.h].team,away:d.members[g.a].team,five:[g.h,g.a].map(i=>slots(squad(d,i)).filter(Boolean).map(p=>p.id)),e1:show.e1,g1:show.g1,s1:show.s1,x1:show.x1};
  if(now>=k+BREAK*1e3&&show.e2)Object.assign(x,{e2:show.e2,goals:show.goals,sent:show.sent,score:show.score,stats:show.stats,pts:show.pts,end:g.end});return x}
export function board(docs){const m=new Map();for(const d of docs)for(const h of d.honours||[])for(const r of h.rows){const x=m.get(r.id)||{id:r.id,titles:0,seasons:0,w:0,d:0,l:0,f:0,a:0};x.seasons++;x.titles+=r.pos===1?1:0;for(const k of'wdlfa')x[k]+=r[k];m.set(r.id,x)}
  return[...m.values()].sort((a,b)=>b.titles-a.titles||b.w-a.w||(b.f-b.a)-(a.f-a.a)).slice(0,50)}
