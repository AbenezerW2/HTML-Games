// Run with node --test Afterglow.test.cjs alongside the offline game.
// Test the modules from the actual shipped HTML, including the embedded Three.js build.
'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const html=fs.readFileSync(path.join(__dirname,'Afterglow.html'),'utf8').replace(/\r/g,'');
function sourceBlock(name){
 const code=html.split('// @module '+name+'\n')[1];
 if(!code)throw new Error('Missing module '+name);
 return code.split('\n// @module ')[0];
}
const sim=new Function('module',sourceBlock('ride')+';return module.exports')({});
async function three(){
 const sources=[...html.matchAll(/library\('([^']+)'\)/g)].map(x=>zlib.gunzipSync(Buffer.from(x[1],'base64')).toString('utf8'));
 const moduleUrl=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
 return import(moduleUrl(sources[1].replaceAll('./three.core.min.js',moduleUrl(sources[0]))));
}

const test = require('node:test');
const assert = require('node:assert/strict');
const {courses,makeRoute,rider,pilot,integrate,runRace,contact,STEP}=sim;
const plain={steer:0,tuck:0,slide:0,brake:0};
function roll(grade,initial,controls={},seconds=5){
 const r=rider(),route={c:{alt:0},at:()=>({Y:0,g:grade,b:0,k:0,db:0,dg:0})};
 r.v=initial;
 for(let i=0;i<seconds/STEP;i++)integrate(r,route,{...plain,...controls});
 return r;
}
test('A resting board stays put on level ground and rolls under gravity',()=>{
 assert.equal(roll(0,0).v,0);
 assert.ok(roll(0,10).v<10);
 assert.ok(roll(.2,0).v>roll(.07,0).v);
 assert.ok(roll(.33,0,{brake:1}).v===0);
});
test('Drag depends on stance, and both braking modes dissipate speed',()=>{
 const run=input=>roll(.1,18,input,1.4);
 const tuck=run({tuck:1}),coast=run({}),brake=run({brake:1}),slide=run({slide:1});
 assert.ok(tuck.v>coast.v&&coast.v>brake.v&&brake.v>slide.v);
});
test('Steering is symmetric, and a fast edge hit costs speed',()=>{
 const a=roll(.12,15,{steer:1},.38),b=roll(.12,15,{steer:-1},.38);
 assert.ok(a.x>-1.32&&b.x< -1.32&&Math.abs(a.x+b.x+2.64)<1e-6);
 let hit=roll(.12,15,{steer:1},2.3);
 assert.ok(hit.x<=5.02&&hit.v<15);
});
for(const c of courses){
 const R=makeRoute(c);
 test(c.name+' has a continuous downhill profile and a navigable start and finish',()=>{
  assert.ok(R.length>c.len&&R.drop>200&&R.drop<c.alt);
  for(let s=0;s<c.len;s++){
   assert.ok(R.at(s).Y>R.at(s+1).Y);
   assert.ok(R.at(s).g>0&&R.at(s).g<.36);
   assert.ok(Math.abs(R.at(s).k)<.045);
  }
 });
 test(c.name+' can be completed using only timed digital key presses against Kai',()=>{
  // Only the test driver reads upcoming corners. The game receives keyboard values at 10 Hz.
  const r=rider(),kai=rider(true);
  let u=plain;
  for(let i=0;i<240/STEP&&!r.finish;i++){
   if(i%12===0){
    const v=r.v,h=R.at(r.s+v*.19),gate=R.gates[r.lastGate];
    const goal=gate?gate.x*Math.exp(-(((gate.s-r.s-5)/33)**2)):0;
    const acc=h.k*v*v/(1-h.k*r.x)+h.b*9.81+2.36*(goal-r.x)-2.5*v*Math.sin(r.yaw);
    const limit=Math.min(30,...[0,.5,1,1.5,2,2.5].map(t=>{
     const z=r.s+t*v;
     return Math.sqrt((7.22-3.2*R.surface(z,goal).wet)/Math.max(.004,Math.abs(R.at(z).k)))+.72*t;
    }));
    const slide=v-limit>2.2;
    u={steer:Math.abs(acc/10.96)>.52?Math.sign(acc):0,tuck:+(v<limit+.5),brake:+(!slide&&v>limit+.5),slide:+slide};
   }
   runRace(r,R,u,i*STEP,()=>{});
   runRace(kai,R,pilot(kai,R),i*STEP,()=>{});
   contact(r,kai,R);
   assert.ok(r.v>=0&&r.v<41&&Number.isFinite(kai.v)&&Math.abs(r.x)<=5.02);
   if(!u.slide)assert.equal(r.body.palmLoad,0);
  }
  assert.ok(r.finish&&r.falls===0&&r.hits>=R.gates.length*.8&&r.score>=r.hits*250);
  assert.ok(!kai.finish||kai.finish>r.finish);
 });
 test(c.name+' rival reaches the finish without getting stuck',()=>{
  const r=rider(true);
  for(let i=0;i<240/STEP&&!r.finish;i++)runRace(r,R,pilot(r,R),i*STEP,()=>{});
  assert.ok(r.finish&&r.s===c.len);
 });
}

const flat={c:{alt:100,len:1e3},at:()=>({Y:0,g:0,b:0,k:0,db:0,dg:0})};
function placed(speed=18,x=0,yaw=0){
 const r=rider();r.v=speed;r.x=r.body.x=x;r.yaw=r.body.yaw=yaw;
 r.body.vs=speed*Math.cos(yaw);r.body.vx=speed*Math.sin(yaw);return r;
}
test('Takeoff imparts distinct vertical velocities and absorbs the landing only once',()=>{
 const r=placed(),a=r.body,b=r.board;
 assert.notEqual(a,b);
 let rises=0,feetInAir=false,compression=0;
 for(let i=0;i<270;i++){
  const old=a.grounded;
  integrate(r,flat,{...plain,jump:true});
  if(old&&!a.grounded)rises++;
  if(i===24){assert.ok(a.y>b.height+.09&&b.height>.2);assert.ok(a.vy>b.vertical)}
  if(!b.air&&!a.grounded)feetInAir=true;
  assert.ok(b.height>=0&&a.y>=0&&b.height>=Math.abs(Math.sin(b.pitch))*.394-1e-5);
  if(a.grounded)compression=Math.max(compression,a.compression);
 }
 assert.equal(rises,1);assert.equal(feetInAir,true);assert.ok(compression>.04);
 assert.ok(a.grounded&&!b.air&&b.pitch===0&&Math.abs(a.compression)<.001);
});
test('Airborne steering and foot braking cannot use ground traction',()=>{
 const r=placed(),s=placed();
 for(let i=0;i<47;i++){
  integrate(r,flat,{...plain,jump:true,steer:1,brake:1});
  integrate(s,flat,{...plain,jump:true});
  assert.ok(!r.body.grounded&&r.board.air);
  assert.equal(r.v,s.v);assert.equal(r.x,s.x);assert.equal(r.board.yaw,s.board.yaw);
 }
});
test('The rider and deck lean separately and keep distinct lateral momentum through turns',()=>{
 const r=placed();
 for(let i=0;i<72;i++)integrate(r,flat,{...plain,steer:1});
 assert.ok(r.body.bank>.4&&r.body.bank>r.board.tilt*1.8);
 assert.ok(Math.abs(r.body.x-r.board.x)>.025&&r.body.yaw!==r.board.yaw);
 const lean=r.body.bank;
 integrate(r,flat,{...plain,steer:-1});
 assert.ok(Math.abs(r.body.bank-lean)<.025);
});
test('A glancing scrape rebounds and a hard strike releases both assets until recovery',()=>{
 for(let side of [-1,1]){
  const skim=placed(12,5.019*side,.07*side),r=placed(22,4.99*side,.44*side);
  integrate(skim,flat,plain);assert.ok(skim.impact&&skim.yaw*side<0&&!skim.body.free);
  integrate(r,flat,plain);assert.ok(r.body.free>0&&r.board.air&&r.falls===1);
  for(let i=0;i<88;i++)integrate(r,flat,plain);
  assert.ok(Math.hypot(r.body.x-r.board.x,r.body.s-r.board.s)>1.5);
  assert.ok(r.body.grounded&&r.body.free>0&&Math.abs(r.board.heading)>1);
  const bot=placed(18,r.x);bot.s=r.s;
  contact(r,bot);assert.equal(bot.x,r.x);
  for(let i=0;i<190;i++)integrate(r,flat,plain);
  assert.ok(r.body.grounded&&r.body.free===0&&r.board.crash===0&&r.falls===1);
  assert.ok(Math.abs(r.body.x-r.x)<.05&&r.v>1.5);
 }
});
for(const c of courses)test(c.name+' repeated jumps land within reach on varying slopes',()=>{
 const road=makeRoute(c),r=rider(true);let count=0;
 for(let i=0;i<32000&&r.s<c.len;i++){
  const a=r.body,air=!a.grounded,dx=a.x-r.x,dz=a.s-r.s;
  integrate(r,road,{...pilot(r,road),jump:i%236===21});
  if(air&&a.grounded){count++;assert.ok(Math.hypot(dx,dz)<.30)}
  assert.ok(Number.isFinite(a.yaw)&&Number.isFinite(a.s)&&Number.isFinite(a.x));
 }
 assert.ok(count>60&&r.s>=c.len&&r.falls===0);
});

for(const c of courses){
 const road=makeRoute(c);
 test(c.name+' banking, signs, runoff and surface transitions agree with the route',()=>{
  assert.ok(road.length>3200&&road.drop>500&&road.turns.length>=20);
  assert.ok(road.turns.some(t=>Math.abs(t.sweep)>1.79));
  assert.ok(road.at(28).g>.31&&road.surface(7,4.59).kind==='gravel');
  assert.ok(road.spans.some(h=>road.surface((h.lo+h.hi)*.5,0).bridge));
  assert.ok(road.spans.some(h=>road.surface((h.lo+h.hi)*.5,0).cover>.8));
  for(const v of road.turns){
   assert.ok(Math.sign(road.at(v.s).k)===v.dir&&Math.sign(road.at(v.s).b)===-v.dir);
   assert.ok(Math.abs(road.at(v.end).k)<.0006&&Math.abs(road.at(v.start).k)<.0006);
  }
  for(const v of road.seeps){
   assert.ok(Math.abs(road.runoff(v.s))===road.surface(v.s,v.x).wet);
   assert.equal(road.surface(v.s,v.x).wet,c.seed===1?0:1);
   assert.equal(road.surface(v.s,4.87).wet,0);
  }
 });
 test(c.name+' requires steering from the first bend, including in a tuck',()=>{
  for(const tuck of [0,1]){
   const p=rider();
   for(let i=0;i<15/STEP&&!p.falls;i++){
    runRace(p,road,{...plain,tuck},i*STEP,()=>{});
    assert.equal(p.steer,0);assert.equal(p.brake,0);assert.equal(p.slide,0);
    assert.equal(p.puck,0);assert.equal(p.body.palmLoad,0);
   }
   assert.ok(p.falls===1&&p.s<140);
   assert.ok(p.board.contacts.every(load=>load===0));
  }
 });
}
test('A jump releases the planted glove and all four wheels without phantom steering forces',()=>{
 const road=makeRoute(courses[0]),r=placed(19);r.s=r.body.s=79;
 const u={...plain,tuck:1,steer:1,slide:1};
 for(let i=0;i<74;i++)integrate(r,road,u);
 assert.ok(r.puck>.99&&r.body.palmLoad>40);
 integrate(r,road,{...u,jump:true});
 assert.equal(r.body.palmLoad,0);assert.equal(r.puck,0);
 assert.ok(r.board.air&&r.board.contacts.every(v=>v===0));
});
test('Rider collisions exchange momentum without increasing energy',()=>{
 const a=placed(21,-.26,.15),b=placed(18,.26,-.1);
 const kinetic=()=>a.v*a.v+b.v*b.v;
 const energy=kinetic(),mx=a.v*Math.sin(a.yaw)+b.v*Math.sin(b.yaw),ms=a.v*Math.cos(a.yaw)+b.v*Math.cos(b.yaw);
 contact(a,b);
 assert.ok(b.x-a.x>.54&&a.impact>0&&kinetic()<energy);
 assert.ok(Math.abs(mx-a.v*Math.sin(a.yaw)-b.v*Math.sin(b.yaw))<.00001);
 assert.ok(Math.abs(ms-a.v*Math.cos(a.yaw)-b.v*Math.cos(b.yaw))<.00001);
});
test('At race speed a separated ragdoll stays above the road through recovery',()=>{
 const r=placed(30,4.991,.42);
 for(let i=0;i<280;i++){
  integrate(r,flat,plain);
  if(r.doll){
   for(const p of r.doll.points)assert.ok(p.pos.every(Number.isFinite)&&p.pos[1]>=p.radius-1e-5);
  }
 }
 assert.ok(!r.body.free&&r.falls===1&&!r.doll);
});
test('Render interpolation preserves independent rider and board paths',()=>{
 const {remember,interpolated}=sim,p=placed(20);
 remember(p);integrate(p,flat,{...plain,jump:true});
 const m=interpolated(p,.5);
 assert.ok(Math.abs(m.board.height-p.board.height/2)<1e-9);
 assert.ok(m.body.y>m.board.height&&m.board.wheel===p.board.wheel*.5);
 assert.equal(m.s,m.board.s);assert.ok(m.s>0&&m.s<p.s);
});
test('Steering and tucking never plant a glove, even at full lean',()=>{
 for(const steer of [-1,1]){
  const r=placed(25);
  for(let i=0;i<94;i++){
   integrate(r,flat,{...plain,tuck:1,steer});
   assert.equal(r.reach,0);assert.equal(r.puck,0);assert.equal(r.body.palmLoad,0);
  }
  assert.ok(steer*r.body.bank>.54&&r.body.grounded);
 }
});
test('Space controls weight transfer, replanting and immediate release',()=>{
 for(const steer of [-1,1]){
  const r=placed(20);
  const plant=dir=>{
   for(let i=0;i<42;i++){
    integrate(r,flat,{...plain,slide:1,steer:dir});
    const weight=r.load*9.81*(r.body.mass+r.board.mass);
    assert.ok(Math.abs(r.board.contacts.reduce((a,b)=>a+b)+r.body.palmLoad-weight)<1e-4);
    if(r.body.palmLoad>0)assert.equal(r.hand,dir);
   }
   assert.ok(r.puck>.96&&r.body.palmLoad>80&&r.hand===dir);
  };
  plant(steer);
  integrate(r,flat,{...plain,steer:-steer,slide:1});
  assert.equal(r.body.palmLoad,0);
  plant(-steer);
  integrate(r,flat,{...plain,steer:-steer});
  assert.equal(r.puck,0);assert.equal(r.body.palmLoad,0);
 }
});
const wetRoad={...flat,surface:()=>({stone:false,kind:'water',wet:1,cover:0})};
test('At the same speed a wet turn causes understeer and yaw, with gradual grip recovery',()=>{
 for(const steer of [-1,1]){
  const dry=placed(19),wet=placed(19),u={...plain,steer};
  for(let i=0;i<75;i++){integrate(dry,flat,u);integrate(wet,wetRoad,u)}
  assert.ok(Math.abs(wet.x)<Math.abs(dry.x)*.5&&wet.board.grip<.39*dry.board.grip);
  assert.ok(steer*wet.board.skid>.28&&wet.board.wash>.88&&dry.board.wash<.1);
  const mi=wet.board.grip,asphalt={...flat,surface:()=>({stone:false,kind:'asphalt',wet:0,cover:0})};
  integrate(wet,asphalt,plain);
  assert.ok(wet.board.grip>mi&&wet.board.grip<.51);
  for(let i=0;i<110;i++)integrate(wet,asphalt,plain);
  assert.ok(wet.board.grip>1.03&&wet.board.wash<.07);
 }
});
test('Water extends braking distance and the four contacts detect a partial crossing',()=>{
 const dry=placed(20),wet=placed(20),split=placed(20);
 for(let i=0;i<174;i++){
  integrate(dry,flat,{...plain,brake:1});integrate(wet,wetRoad,{...plain,brake:1});
  if(i<30)integrate(split,{...flat,surface:(s,x)=>({stone:false,wet:+(x>0),cover:0})},plain);
 }
 assert.ok(wet.s>dry.s+1&&wet.v>dry.v+1.4);
 assert.deepEqual(split.board.wetWheel,[0,1,0,1]);
 assert.ok(wet.board.grip<split.board.grip&&split.board.grip<dry.board.grip);
});
test('No automatic centering, speed regulation or steering toward a future bend',()=>{
 const r=placed(16,3.60),quiet={...flat,at:s=>{assert.ok(s<=r.s+.005);return flat.at(s)}};
 for(let i=0;i<120;i++)integrate(r,quiet,{...plain,tuck:1});
 assert.equal(r.x,3.6);assert.equal(r.yaw,0);assert.equal(r.brake,0);
});
test('Gusts physically move the board and tucking reduces crosswind drift',()=>{
 function drift(wind,tuck){
  const r=placed(23),gust={...flat,wind:()=>wind};
  for(let i=0;i<162;i++)integrate(r,gust,{...plain,tuck});
  return r;
 }
 const left=drift(-6,0),right=drift(6,0),compact=drift(6,1);
 assert.ok(left.x<-.16&&right.x>.16&&right.x>compact.x*1.38);
 assert.ok(right.crosswind>5.9&&left.crosswind< -5.9);
});
test('A full stop from 19 m/s takes materially longer on a soaked surface',()=>{
 function stop(road){
  const r=placed(19);
  for(let i=0;i<8/STEP&&r.v>0;i++)integrate(r,road,{...plain,brake:1});
  assert.equal(r.v,0);assert.equal(r.puck,0);assert.equal(r.falls,0);
  return r.s;
 }
 const dry=stop(flat),wet=stop(wetRoad);
 assert.ok(wet>dry*1.18&&dry>25&&wet<55);
});
for(const c of courses){
 const track=makeRoute(c);
 test(c.name+' keeps shoulder obstacles out of the lane, tunnels and bridges',()=>{
  const ids=new Set();assert.ok(track.rocks.length>450);
  for(const q of track.rocks){
   assert.ok(Math.abs(q.x)-q.rx>4.45&&Math.abs(q.x)+q.rx<5.18+track.extra(q.s,q.x));
   assert.ok(!ids.has(q.id));ids.add(q.id);
   assert.ok(track.nearby(q.s-.6).includes(q)&&track.nearby(q.s+.56).includes(q));
   const p=track.surface(q.s,q.x);
   assert.ok(p.stone&&!p.bridge&&!p.cover&&q.height>.02);
  }
  for(const span of track.spans)for(let s=span.lo;s<=span.hi;s+=1)
   for(const side of [-1,1])assert.equal(track.extra(s,side),0);
  for(const side of [-1,1]){
   let soft=0;
   for(let s=20;s<c.len-12;s++){
    const width=track.extra(s,side);
    assert.ok(Math.abs(width-track.extra(s+.99,side))<.18);
    const x=side*(4.97+width);
    if(track.surface(s,x).kind===(c.seed===1?'sand':'grass'))soft++;
   }
   assert.ok(soft>c.len*.5);
  }
 });
 test(c.name+' the same rock clips a slow wheel, trips a fast rider and clears under an ollie',()=>{
  for(const side of [-1,1]){
   // Select an isolated obstacle so the run-up doesn't cross another stone.
   const q=track.rocks.find(r=>r.height>.151&&r.s>27&&r.x*side>0&&!track.rocks.some(t=>
    t.id!==r.id&&Math.abs(t.x-r.x)<.56&&t.s>r.s-6&&t.s<r.s+3));
   const aim=(v,jump=false)=>{
    const p=placed(v,q.x-side*.123);p.s=p.body.s=q.s-(jump?5.62:2.45);
    for(let i=0;i<(jump?50:64);i++){
     integrate(p,track,{...plain,jump:jump&&i===0});
     if(p.rockHit)assert.equal(p.rockHit.id,q.id);
     assert.ok(Number.isFinite(p.body.bank)&&p.puck===0);
    }
    return p;
   };
   const slow=aim(6.7),fast=aim(22.35),air=aim(22.35,true);
   assert.equal(slow.rockCount,1);assert.equal(slow.falls,0);
   assert.ok(fast.falls===1&&fast.cause==='rock'&&fast.body.free&&fast.body.s-fast.s>3);
   assert.ok(air.s>q.s&&air.rockCount===0&&!air.falls);
   for(let i=0;i<225;i++)integrate(fast,track,plain);
   assert.ok(fast.body.grounded&&!fast.body.free&&fast.falls===1&&!fast.board.grit);
  }
 });
}
function looseTrack(soft=0){
 return {...flat,extra:()=>1.58,surface:(s,x)=>Math.abs(x)>4.4?
  {stone:true,wet:0,cover:0,rough:.67,soft,kind:soft?'grass':'gravel',height:-.035}:
  {stone:false,wet:0,cover:0,kind:'asphalt'}};
}
test('One pair of wheels on the shoulder tugs the board while full gravel causes a skid',()=>{
 for(let side of [-1,1]){
  const road=looseTrack(),split=placed(22.35,4.32*side),dry=placed(22.35,3.95*side),gravel=placed(22.35,4.7*side);
  for(let i=0;i<36;i++)for(const r of [split,dry,gravel])integrate(r,road,plain);
  assert.ok(split.board.grit>.24&&split.board.grit<.85&&split.yaw*side>0);
  assert.ok(dry.board.grip>split.board.grip&&split.board.grip>gravel.board.grip);
  assert.ok(gravel.board.wash>.45&&gravel.v<dry.v-1&&gravel.body.brace>dry.body.brace);
  assert.ok(!gravel.falls&&gravel.body.palmLoad===0);
 }
});
test('A brief gravel excursion is recoverable, while sustained rough ground can unseat a rider',()=>{
 const road=looseTrack(1),p=placed(22.35,5.64),save=placed(16,4.49);
 for(let i=0;i<128&&!p.falls;i++)integrate(p,road,plain);
 assert.ok(p.falls===1&&p.cause==='rut'&&!p.rockCount);
 for(let i=0;i<117;i++)integrate(save,road,{...plain,steer:i<57?-1:0});
 assert.ok(!save.falls&&save.x<4.15&&save.board.grit===0&&save.board.grip>1&&save.instability===0);
});
test('A small stone between fixed ticks cannot tunnel through or hit twice',()=>{
 const q={id:1,s:10.467,x:4.923,rx:.047,rz:.039,height:.038};
 const road={...looseTrack(),nearby:()=>[q]},p=placed(31,4.8);
 p.s=p.body.s=10;
 for(let i=0;i<5;i++)integrate(p,road,plain);
 assert.equal(p.rockCount,1);assert.ok(p.shake>.06&&p.hitSide===1);
});

// Monte Seco is isolated from the original race itineraries and their saves.
const {canyon,canyonVibration,makeTraffic,advanceTraffic}=sim;
const pass=makeRoute(canyon);
test('Hard opens with a bend and chains 20 switchbacks exceeding 120 degrees',()=>{
 assert.equal(pass.turns.length,41);
 assert.equal(pass.turns[0].start,16);
 assert.equal(pass.turns.filter(t=>Math.abs(t.sweep)>2*Math.PI/3).length,20);
 assert.ok(pass.length>3700&&pass.drop>700);
 assert.ok(pass.turns.every(t=>t.k<1/16));
 for(let s=0;s<canyon.len;s++){
  const p=pass.at(s),q=pass.at(s+1);
  assert.ok(q.Z>p.Z&&q.Y<p.Y);
  for(const x of [-1,1]){
   const offset=13+pass.extra(s,x);
   assert.ok(1-p.k*x*offset>.26);
  }
 }
});
test('Road markings and obstacles stay separate from Easy races',()=>{
 assert.equal(pass.gates.length,0);
 assert.equal(pass.spans.length,0);
 for(const c of courses){
  const road=makeRoute(c);
  assert.ok(road.gates.length>15&&road.protectedEdge(100,-1)&&road.protectedEdge(100,1));
  assert.deepEqual(makeTraffic(road,0),{cars:[],falls:[]});
 }
 const covered=Array.from({length:canyon.len},(_,s)=>s).filter(s=>pass.protectedEdge(s,1));
 assert.ok(covered.length/canyon.len>.12&&covered.length/canyon.len<.19);
 assert.ok(covered.every(s=>pass.at(s).k<0&&!pass.protectedEdge(s,-1)));
});
test('The new camera and rider vibration starts at 25 mph only on Hard',()=>{
 const v=mph=>mph/2.236936;
 assert.equal(canyonVibration(canyon,v(24.99)),0);
 assert.ok(canyonVibration(canyon,v(25))>.1);
 assert.ok(canyonVibration(canyon,v(30))>.6);
 assert.equal(canyonVibration(canyon,v(55)),1);
 for(const c of courses)assert.equal(canyonVibration(c,v(55)),0);
});
test('Coasting cannot steer, plant a glove or survive the first corner',()=>{
 const p=rider();p.body.x=p.x=2.09;
 for(let i=0;i<1200&&!p.body.free;i++){
  integrate(p,pass,plain);
  assert.equal(p.puck,0);assert.equal(p.steer,0);
 }
 assert.equal(p.falls,1);assert.ok(p.s<55&&p.s>30);
});
test('Unprotected shoulders send the body and board past the lip before recovery',()=>{
 const p=rider();
 p.s=p.body.s=982;p.x=p.body.x=5.02+pass.extra(982,1)-.01;
 p.v=p.body.vs=14;p.yaw=.6;
 integrate(p,pass,plain);
 assert.equal(p.cause,'drop');
 for(let i=0;i<100;i++)integrate(p,pass,plain);
 assert.ok(p.body.drop<-.4&&p.board.drop<-.4);
 assert.ok(p.body.x>6.4&&p.falls===1);
 for(let i=0;i<140;i++)integrate(p,pass,plain);
 assert.equal(p.body.free,0);assert.equal(p.body.drop,0);assert.ok(p.trafficGrace>0&&p.x>0&&p.x<3);
});
test('Opposing traffic on a bend slows, stays in lane and follows the road surface',()=>{
 const world=makeTraffic(pass,52),car=world.cars[0],r=rider();
 const tail=world.cars.at(-1),x=tail.s;
 car.s=pass.turns[1].s+10;car.v=17;
 let traveled=0,slowed=false;
 for(let i=0;i<180;i++){
  const old=pass.pos(car.s,car.x);
  advanceTraffic(pass,world,r,()=>{});
  assert.ok(car.s<car.prev&&car.x<0&&tail.x>0);
  const now=pass.pos(car.s,car.x);
  traveled+=Math.hypot(...old.map((a,j)=>a-now[j]));
  slowed||=car.braking;
 }
 assert.ok(slowed&&tail.s>x);
 assert.ok(Math.abs(traveled-car.spin*.337)<.15);
});
test('Holding the correct lane avoids the first car, either direction can knock you off',()=>{
 for(const dir of [1,-1])for(const sameLane of [false,true]){
  const world=makeTraffic(pass,2),car=world.cars.find(q=>q.dir===dir);
  world.cars=[car];car.s=305;
  const p=rider();p.s=p.body.s=302.75;p.x=p.body.x=sameLane?car.x:-car.x;
  p.v=p.body.vs=18;
  runRace(p,pass,plain,1,()=>{});
  const log=[];for(let j=0;j<8;j++)advanceTraffic(pass,world,p,v=>log.push(v));
  assert.equal(p.falls,+sameLane);assert.equal(log.length,+sameLane);
  if(sameLane){assert.equal(p.cause,'traffic');assert.ok(p.body.free>0&&p.board.air)}
 }
});
test('A motion sweep detects a crossing even if both sample endpoints are clear',()=>{
 const world=makeTraffic(pass,4),p=rider(),q=world.cars[0];
 q.s=100;p.s=105;p.previous={x:q.x,s:95};p.body.x=p.x=q.x;p.v=27;
 advanceTraffic(pass,world,p,()=>{});
 assert.equal(p.cause,'traffic');
});
test('Some runs have no rockfall and the two possible releases are far apart',()=>{
 const counts=new Set(),sites=new Set();
 for(let i=0;i<120;i++){
  const a=makeTraffic(pass,i);
  assert.deepEqual(a,makeTraffic(pass,i));
  counts.add(a.falls.length);
  for(const q of a.falls)sites.add(q.s);
  if(a.falls.length>1)assert.ok(a.falls[1].s-a.falls[0].s>900);
 }
 assert.equal(sites.size>12,true);assert.deepEqual(counts,new Set([0,1,2]));
});
test('A rockfall gives advance warning, bounces, crosses the road and clears',()=>{
 const world=makeTraffic(pass,0),q=world.falls[0],p=rider(),log=[];
 world.cars=[];p.s=q.s-43;p.v=16;
 advanceTraffic(pass,world,p,m=>log.push(m));assert.equal(q.age,-1);
 p.s=q.s-37;
 for(let i=0;i<600;i++)advanceTraffic(pass,world,p,m=>log.push(m));
 assert.deepEqual(log,['Rockfall ahead']);assert.ok(q.done&&q.x>6&&q.bounces>1);
});
test('Riders clear of a rock stay upright while a direct hit causes a single fall',()=>{
 for(const x of [.6,2.8]){
  const world=makeTraffic(pass,0),q=world.falls[0],p=rider();
  q.age=2.3;q.y=.4;q.vy=0;q.x=.6;
  p.s=p.body.s=q.s;p.x=p.body.x=x;p.v=15;
  advanceTraffic(pass,world,p,()=>{});
  assert.equal(p.falls,x===.6?1:0);
  if(p.falls)assert.equal(p.cause,'rockfall');
 }
});
test('Discrete steering, braking and lane changes can finish a full live canyon run',()=>{
 // Synthetic keyboard inputs for the test only. No route follower is attached to the player.
 const r=rider(),world=makeTraffic(pass,1);
 r.x=r.body.x=2.09;
 let u,passed=0,peak=0;
 for(let i=0;i<330/STEP&&!r.finish;i++){
  const v=r.v,old=r.s;
  if(i%12===0){
   const overtaking=world.cars.some(c=>c.dir>0&&c.s-old<28&&c.s-old>-12);
   const oncoming=world.cars.some(c=>c.dir<0&&c.s-old<41&&c.s-old>-6);
   const rocks=world.falls.some(a=>a.age>=0&&!a.done&&a.s>old-1);
   const goal=rocks?-1.91:oncoming?(overtaking?0:1.94):overtaking?-.27:1.85;
   const p=pass.at(old+v*.197),k=p.k;
   const a=k*v*v/(1-k*r.x)+p.b*9.81+2.51*(goal-r.x)-2.5*v*Math.sin(r.yaw);
   let safe=30;
   for(let t=0;t<=2.5;t+=.5){
    const curve=Math.abs(pass.at(old+t*v).k);
    safe=Math.min(safe,Math.sqrt(7.46/Math.max(.004,curve))+.8*t);
   }
   u={steer:Math.abs(a)>5.69?Math.sign(a):0,tuck:+(v<safe+.5),brake:+(v>safe+.5),slide:0};
   if(v>safe+2.1)u={...u,slide:1,brake:0};
  }
  runRace(r,pass,u,i*STEP,()=>{});
  advanceTraffic(pass,world,r,()=>{});
  for(const q of world.cars)if(q.prev>=old&&q.s<r.s)passed++;
  peak=Math.max(peak,v);
 }
 assert.ok(r.finish>0&&r.finish<300);
 assert.ok(peak*2.236936>50&&passed>=5&&passed<=14);
 assert.equal(r.falls,0);
});

const {before}=test;
let T,g,road;
before(async()=>{
 T=await three();
 const source=['ride','render','craft','skater','biomes','geology','traffic'].map(sourceBlock).join('\n');
 g=new Function('T','module',source+';const tune={steady:false};return {view,coachwork,roadWheel,tune,seaMesh,Mesh,archipelago,coastX,escarpment,pilot,dot,sub,racerAsset,boardAsset,rider,courses,makeRoute,poseRider,poseBoard,integrate,STEP}') (T,undefined);
 road=g.makeRoute(g.courses[0]);
});
const quiet={steer:0,slide:0,tuck:0,brake:0};
function setup(){
 const scene=new T.Scene(),skater=g.racerAsset(null,false),board=g.boardAsset(null,false),r=g.rider();
 scene.add(skater.root,board.root);
 let time=0;
 const pose=()=>{
  const base=g.poseBoard(board,r,road,false);g.poseRider(skater,r,road,base,time,false);scene.updateMatrixWorld();
 };
 const run=(n,input={})=>{for(let i=0;i<n;i++){
  g.integrate(r,road,{...quiet,...input});time+=g.STEP;pose();
  for(let group of scene.children)for(let item of group.children){
   assert.ok(item.matrixWorld.elements.every(Number.isFinite),item.name);
   assert.ok(item.matrixWorld.determinant()>.2,item.name);
  }
 }};
 pose();return {scene,skater,board,r,pose,run};
}
test('3D assets use separate scene roots, independent transforms and valid geometry',()=>{
 const {skater,board,scene}=setup();
 assert.equal(scene.children.length,2);assert.equal(board.wheels.length,4);assert.equal(skater.legs.length,2);
 assert.notEqual(board.root,skater.root);
 const hip=skater.hips.matrixWorld.clone();
 board.root.position.x=2;scene.updateMatrixWorld();assert.ok(hip.equals(skater.hips.matrixWorld));
 for(let group of scene.children)for(let m of group.children){
  const geometry=m.geometry;
  for(let attr of Object.values(geometry.attributes))assert.ok(attr.array.every(Number.isFinite),m.name);
  assert.ok(geometry.index.array.every(x=>x<geometry.attributes.position.count));
 }
});
test('The trailing foot leaves the board during braking while the leading foot stays planted',()=>{
 const {skater,board,r,run}=setup();r.v=14;r.body.vs=13.5;
 const localShoe=i=>new T.Vector3().setFromMatrixPosition(skater.feet[i].matrixWorld).applyMatrix4(board.deck.matrixWorld.clone().invert());
 assert.ok(Math.abs(localShoe(0).y-.121)<.00001);
 run(78,{brake:1});
 assert.ok(localShoe(0).x<-.26&&localShoe(0).y<.045);
 assert.ok(Math.abs(localShoe(1).y-.121)<.00001);
 run(90,{jump:true});run(160,{tuck:1});
 assert.ok(Math.abs(localShoe(0).y-.121)<.00001);
});
test('A released rider can slide independently of the tumbling board',()=>{
 const {skater,r,run,pose}=setup();r.v=22;r.x=4.99;r.yaw=.52;
 run(101);assert.ok(r.body.free);
 const matrices=skater.root.children.map(m=>m.matrixWorld.clone());
 r.board.s+=3;r.board.x-=2;r.board.heading+=1.2;r.board.tilt=.5;
 pose();skater.root.children.forEach((m,i)=>assert.ok(matrices[i].equals(m.matrixWorld),m.name));
 run(180);assert.equal(r.body.free,0);
});

test('In either direction the weighted puck reaches the pavement within 5 mm',()=>{
 for(const side of [-1,1]){
  const {skater,r,board,run}=setup();r.s=r.body.s=side>0?70:204;
  r.v=r.body.vs=19;r.x=r.body.x=0;
  run(81,{steer:side,tuck:1,slide:1});
  assert.ok(r.puck>.96&&r.hand===side);
  const plane=g.poseBoard(board,r,road,false).flat;
  const hand=new T.Vector3(0,-.068,.081).applyMatrix4(skater.hands[+(r.hand>0)].matrix);
  assert.ok(Math.abs(hand.sub(new T.Vector3(...plane.o)).dot(new T.Vector3(...plane.y)))<.005);
 }
});
test('The chase lens opens with speed, banks into turns, and responds to reduced motion',()=>{
 const r=g.rider();r.v=r.body.vs=11;r.s=r.body.s=76;
 const idle=g.view(r,road,1.6,1,false,false);
 r.v=r.body.vs=28;r.lean=.87;r.lateral=8;r.stress=.76;r.accel=1.2;
 const corner=g.view(r,road,1.6,3,false,false);
 assert.ok(corner.lens[1]<idle.lens[1]-.25&&corner.side[1]>.15);
 g.tune.steady=true;
 const steady=g.view(r,road,1.6,5,false,false);g.tune.steady=false;
 assert.ok(steady.side[1]<corner.side[1]*.40);
 for(const low of [false,true])for(let i=0;i<120;i++){
  const f=g.view(r,road,.66,6+i/120,false,low);
  assert.ok([...f.eye,...f.side,...f.up,...f.forward].every(Number.isFinite));
  assert.ok(Math.abs(Math.hypot(...f.forward)-1)<1e-5);
 }
});
test('Rock shelves keep the shoulder clear and taper into the mountainside on all courses',()=>{
 for(const c of g.courses){
  const profile=g.escarpment(c.seed);
  let peak=0;
  for(let s=0;s<c.len;s+=3){
   assert.equal(Math.abs(profile(s,0)),0);assert.equal(Math.abs(profile(s,180)),0);
   for(let d=2;d<140;d+=4){
    const v=profile(s,d);assert.ok(Number.isFinite(v));peak=Math.max(peak,v);
   }
  }
  assert.ok(peak>18&&peak<70);
 }
});
test('The deck and rider stay within the chase and low cameras over a full run',()=>{
 for(const [aspect,low] of [[16/9,false],[.58,true]]){
  const r=g.rider(true);
  for(let i=0;i<255/g.STEP&&r.s<road.c.len;i++){
   g.integrate(r,road,{...g.pilot(r,road),jump:i%733<20});
   if(i%3)continue;
   const cam=g.view(r,road,aspect,i*g.STEP,false,low);
   const deck=road.pos(r.s,r.x,r.board.height);
   const helmet=road.pos(r.body.s,r.body.x+.37*r.body.bank,r.body.y+1.63-.52*r.body.stance);
   for(const point of [deck,helmet]){
    const p=g.sub(point,cam.eye),z=g.dot(p,cam.forward);
    assert.ok(z>0&&Math.abs(g.dot(p,cam.side)/z*cam.lens[0])<.93);
    assert.ok(Math.abs(g.dot(p,cam.up)/z*cam.lens[1])<.93);
   }
  }
  assert.ok(r.s>=road.c.len);
 }
});
test('Speed lowers and widens the chase view, with extra shake on gravel',()=>{
 const straight={...road,at:()=>({g:0,a:0,k:0}),pos:(s,x,h=0)=>[x,h,s]};
 function run(speed,off,steady){
  g.tune.steady=steady;
  const p=g.rider();p.v=speed;p.body.vs=p.v;p.x=0;
  p.board.grit=off?1:0;p.board.wash=off?.74:0;p.stress=off?.68:0;
  g.view(p,straight,1.6,0,true,false);
  let total=0,last,cam;
  for(let frame=1;frame<=75;frame++){
   p.s=frame/60*speed;p.board.rattle=off?Math.sin(frame*1.36):0;
   cam=g.view(p,straight,1.6,frame/60,false,false);
   if(last)total+=Math.abs(cam.forward[1]-last.forward[1]);
   last=cam;
  }
  return {total,cam};
 }
 const slow=run(7,false,false),fast=run(22.35,false,false),rough=run(22.35,true,false),steady=run(22.35,true,true);
 g.tune.steady=false;
 assert.ok(fast.cam.eye[1]<slow.cam.eye[1]-.53&&fast.cam.lens[1]<slow.cam.lens[1]-.49);
 assert.ok(rough.total>fast.total*1.4&&steady.total<rough.total*.33);
});
test('Bluewater has a world-space ocean mesh, finite shoals and a coastline clear of the road',()=>{
 let ocean;
 g.seaMesh({add:geo=>ocean=geo},-651,true);
 const p=ocean.getAttribute('position');
 assert.ok(p.count>30000&&p.array.every(Number.isFinite)&&ocean.index.array.every(i=>i<p.count));
 const R=g.makeRoute(g.courses[2]);
 for(let s=0;s<R.c.len;s++){
  const [x,y,z]=R.pos(s,13+R.extra(s,1));
  assert.ok(g.coastX(z)>x+42&&y>-651);
 }
 const map={image:{data:new Uint8Array(512*1088*4)}},islands=new g.Mesh();
 g.archipelago(islands,-651,map);
 assert.ok(map.image.data.some(x=>x>200)&&islands.data.every(Number.isFinite));
 ocean.dispose();
});
test('Switching to sunset lowers the sun without changing the camera or rider',()=>{
 const p=g.rider();
 g.tune.sunset=false;
 const noon=g.view(p,road,1.78,0,true,false);
 g.tune.sunset=true;
 const sun=g.view(p,road,1.78,0,true,false);
 assert.ok(sun.sun[1]>0&&sun.sun[1]<noon.sun[1]);
 assert.deepEqual(noon.eye,sun.eye);assert.deepEqual(noon.lens,sun.lens);
});

test('Wobble is visible at 25 mph in the chase camera and responds to reduced motion',()=>{
 function motion(c,mph,steady){
  const r=g.rider(),route={...road,c,at:()=>({g:0,a:0,k:0}),pos:(s,x,h=0)=>[x,h,s]};
  g.tune.steady=steady;r.v=mph/2.236936;r.x=0;
  g.view(r,route,1.78,0,true,false);
  let sum=0,last;
  for(let i=0;i<90;i++){
   r.s=i*r.v/60;
   const v=g.view(r,route,1.78,i/60,false,false);
   if(last)sum+=Math.abs(last.side[1]-v.side[1])+Math.abs(last.eye[0]-v.eye[0]);
   last=v;
  }
  return sum;
 }
 const below=motion(canyon,24.9,false),onset=motion(canyon,25,false),full=motion(canyon,30,false);
 assert.ok(onset>below*2&&full>onset);
 assert.ok(full>motion(courses[1],30,false)*1.8);
 assert.ok(full>motion(canyon,30,true)*4);
 g.tune.steady=false;
});
test('The three car profiles have complete triangles and agree with the traffic footprints',()=>{
 const models=makeTraffic(pass,0).cars.slice(0,3);
 for(const q of models){
  const m=g.coachwork(q.model,q.color),verts=m.data;
  assert.equal(verts.length%21,0);assert.ok(verts.every(Number.isFinite));
  let es=0,ex=0;
  for(let i=0;i<verts.length;i+=7){
   es=Math.max(es,Math.abs(verts[i+2]));ex=Math.max(ex,Math.abs(verts[i]));
  }
  assert.ok(Math.abs(es-q.half)<.09&&ex>1.1&&ex<1.225);
 }
 assert.ok(g.roadWheel().data.every(Number.isFinite));
});
