'use strict';
// ─── AUDIO ───────────────────────────────────────────────────────────────────
const AC = new (window.AudioContext || window.webkitAudioContext)();
function beep(freq, type, dur, vol, delay=0) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.connect(g); g.connect(AC.destination);
  o.type = type; o.frequency.setValueAtTime(freq, AC.currentTime+delay);
  g.gain.setValueAtTime(vol, AC.currentTime+delay);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime+delay+dur);
  o.start(AC.currentTime+delay); o.stop(AC.currentTime+delay+dur+0.05);
}
const SFX = {
  jump()    { beep(300,'sine',0.15,0.3); beep(500,'sine',0.1,0.2,0.08); },
  land()    { beep(80,'square',0.08,0.25); },
  collect() { [0,0.06,0.12].forEach((d,i)=>beep([660,880,1100][i],'sine',0.1,0.3,d)); },
  die()     { [0,0.1,0.2,0.3].forEach((d,i)=>beep([400,300,200,100][i],'sawtooth',0.12,0.4,d)); },
  vine()    { beep(200,'sine',0.3,0.2); beep(250,'sine',0.3,0.15,0.1); },
  croc()    { beep(150,'square',0.1,0.35); },
  gameover(){ for(let i=0;i<8;i++) beep(440-i*40,'sawtooth',0.15,0.3,i*0.12); },
  win()     { const n=[523,659,784,1047]; n.forEach((f,i)=>{ beep(f,'sine',0.2,0.4,i*0.15); beep(f*1.5,'sine',0.15,0.2,i*0.15+0.05); }); }
};

// ─── CONSTANTS ───────────────────────────────────────────────────────────────
const W=800, H=500, GROUND=380, SCREEN=800, GRAVITY=0.55, JUMP=-13;
const NUM_SCREENS=32, UNDERGROUND=440;

// ─── WORLD GENERATION ────────────────────────────────────────────────────────
const TREASURE_TYPES = [
  {name:'Gold Bar',   color:'#FFD700', shape:'rect',  value:4000},
  {name:'Diamond',    color:'#88FFFF', shape:'diamond',value:5000},
  {name:'Silver Bar', color:'#C0C0C0', shape:'rect',  value:3000},
  {name:'Money Bag',  color:'#90EE90', shape:'circle',value:2500},
  {name:'Ruby Ring',  color:'#FF4466', shape:'ring',  value:2000},
];
function rng(seed){ let x=Math.sin(seed)*10000; return x-Math.floor(x); }

const screens = [];
let totalTreasures = 0;
for(let s=0;s<NUM_SCREENS;s++){
  const r = (n)=>rng(s*37+n);
  const obstacleType = s===0 ? 'none' : ['log','log','log3','scorpion','cobra','croc','none'][Math.floor(r(1)*7)];
  const hasPit = obstacleType==='croc' || r(2)<0.3;
  const pitX = hasPit ? 150+Math.floor(r(3)*500) : -1;
  const vineX = r(4)<0.6 ? 100+Math.floor(r(5)*600) : -1;
  const treePosA = Math.floor(r(6)*200)+50;
  const treePosB = Math.floor(r(7)*200)+500;
  const hasTreasure = s>0 && r(8)<0.7;
  if(hasTreasure) totalTreasures++;
  const treasureType = TREASURE_TYPES[Math.floor(r(9)*TREASURE_TYPES.length)];
  screens.push({
    obstacleType,
    logX: 100+Math.floor(r(10)*600),
    logDir: r(11)<0.5?1:-1,
    scorpionX: 200+Math.floor(r(12)*400),
    cobraX: 300+Math.floor(r(13)*200),
    hasPit, pitX,
    pitW: 80+Math.floor(r(14)*80),
    vineX,
    trees:[treePosA, treePosB],
    hasTreasure,
    treasureX: 150+Math.floor(r(15)*500),
    treasureType,
    treasureCollected: false,
  });
}
totalTreasures = Math.max(1,totalTreasures);

// ─── GAME STATE ───────────────────────────────────────────────────────────────
let score=0, lives=3, timeLeft=1200, treasureCount=0;
let gameState='title'; // title|playing|dead|gameover|victory
let deadTimer=0, frame=0;
let highScore = parseInt(localStorage.getItem('pitfall_hs')||'0');
let combo=0, comboTimer=0;
let screenFlash=0;

// ─── PLAYER ───────────────────────────────────────────────────────────────────
const harry = {
  x:60, y:GROUND-32, vx:0, vy:0,
  w:24, h:32,
  onGround:false, underground:false,
  facingRight:true, running:false,
  onVine:false, vineAngle:0, vineVx:0,
  invincible:0, screen:0,
  reset(){ this.x=60;this.y=GROUND-this.h;this.vx=0;this.vy=0;this.onGround=true;this.underground=false;this.onVine=false;this.invincible=120; }
};

// ─── ENEMIES (per-screen live state) ─────────────────────────────────────────
const enemies = {}; // keyed by screen index
function getEnemy(s){
  if(!enemies[s]){
    const sc=screens[s];
    enemies[s] = {
      logX: sc.logX, logX2: sc.logX+120, logX3: sc.logX+240,
      logDir: sc.logDir,
      scorpionX: sc.scorpionX, scorpionDir:1,
      cobraRaised:false, cobraTimer:0,
      crocOpen:false, crocTimer:0,
    };
  }
  return enemies[s];
}

// ─── INPUT ────────────────────────────────────────────────────────────────────
const keys={};
window.addEventListener('keydown',e=>{
  keys[e.code]=true;
  if(gameState==='playing' && (e.code==='Space'||e.code==='ArrowUp'||e.code==='KeyW')){
    if(harry.onGround && !harry.onVine){ harry.vy=JUMP; harry.onGround=false; SFX.jump(); }
    else if(harry.onVine){ harry.onVine=false; harry.vx=harry.vineVx*2.5; harry.vy=-8; }
  }
  if((gameState==='gameover'||gameState==='victory') && (e.code==='Enter'||e.code==='Space')) startGame();
  e.preventDefault();
},{passive:false});
window.addEventListener('keyup',e=>{ keys[e.code]=false; });

// ─── CANVAS ───────────────────────────────────────────────────────────────────
const canvas=document.getElementById('gameCanvas');
const ctx=canvas.getContext('2d');
canvas.addEventListener('click',()=>{ if(gameState==='gameover'||gameState==='victory') startGame(); });

// ─── DRAWING HELPERS ──────────────────────────────────────────────────────────
function drawTree(x,y,h,trunk,canopy){
  ctx.fillStyle='#3a2010'; ctx.fillRect(x-trunk/2,y-h,trunk,h);
  ctx.fillStyle=canopy;
  ctx.beginPath(); ctx.arc(x,y-h,trunk*2.2,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(x-trunk,y-h*0.6,trunk*1.5,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(x+trunk,y-h*0.6,trunk*1.5,0,Math.PI*2); ctx.fill();
}
function drawVine(x){
  ctx.strokeStyle='#5a8a30'; ctx.lineWidth=3;
  ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,GROUND-80); ctx.stroke();
  for(let i=20;i<GROUND-80;i+=25){
    ctx.fillStyle='#3d6b20';
    ctx.beginPath(); ctx.ellipse(x+(i%2===0?6:-6),i,5,3,0.4,0,Math.PI*2); ctx.fill();
  }
}
function drawGround(underground){
  if(!underground){
    // sky gradient
    const sky=ctx.createLinearGradient(0,0,0,GROUND);
    sky.addColorStop(0,'#0a1a05'); sky.addColorStop(1,'#1a3a0a');
    ctx.fillStyle=sky; ctx.fillRect(0,0,W,GROUND);
    // grass
    ctx.fillStyle='#2d5a1a'; ctx.fillRect(0,GROUND,W,8);
    // earth
    const ground=ctx.createLinearGradient(0,GROUND+8,0,H);
    ground.addColorStop(0,'#6b3a1a'); ground.addColorStop(1,'#3a1a08');
    ctx.fillStyle=ground; ctx.fillRect(0,GROUND+8,W,H-GROUND-8);
    // grass tufts
    ctx.fillStyle='#3a7a20';
    for(let i=0;i<W;i+=30){ ctx.fillRect(i,GROUND-2,4,6); ctx.fillRect(i+12,GROUND-4,3,8); }
  } else {
    ctx.fillStyle='#0a0a0a'; ctx.fillRect(0,0,W,H);
    const gnd=ctx.createLinearGradient(0,UNDERGROUND,0,H);
    gnd.addColorStop(0,'#4a2a08'); gnd.addColorStop(1,'#2a1204');
    ctx.fillStyle=gnd; ctx.fillRect(0,UNDERGROUND,W,H-UNDERGROUND);
    ctx.fillStyle='#1a0a00'; ctx.fillRect(0,0,W,UNDERGROUND);
    // cave floor
    ctx.fillStyle='#6b3a1a'; ctx.fillRect(0,UNDERGROUND,W,6);
    // stalactites
    ctx.fillStyle='#2a1a0a';
    for(let i=40;i<W;i+=60){ ctx.beginPath(); ctx.moveTo(i-10,0); ctx.lineTo(i+10,0); ctx.lineTo(i,30+((i*7)%20)); ctx.fill(); }
  }
}
function drawHarry(x,y,facingRight,running,underground,invincible){
  if(invincible>0 && Math.floor(invincible/4)%2===0) return;
  ctx.save();
  if(!facingRight){ ctx.translate(x+12,0); ctx.scale(-1,1); ctx.translate(-12,0); }
  const rx=x, ry=y;
  const legOff = running ? Math.sin(frame*0.25)*8 : 0;
  // legs
  ctx.fillStyle='#1a3aff';
  ctx.fillRect(rx+2,ry+20,8,12+legOff); ctx.fillRect(rx+14,ry+20,8,12-legOff);
  // boots
  ctx.fillStyle='#3a1a00';
  ctx.fillRect(rx+1,ry+30+legOff,10,5); ctx.fillRect(rx+13,ry+30-legOff,10,5);
  // shirt
  ctx.fillStyle='#ffcc00';
  ctx.fillRect(rx+2,ry+10,20,12);
  // arms
  const armOff = running ? Math.sin(frame*0.25+Math.PI)*5:0;
  ctx.fillStyle='#ffcc00';
  ctx.fillRect(rx-2,ry+11,6,8+armOff); ctx.fillRect(rx+20,ry+11,6,8-armOff);
  // head/skin
  ctx.fillStyle='#f5c87a';
  ctx.fillRect(rx+4,ry+2,16,12);
  // hat
  ctx.fillStyle='#8B4513';
  ctx.fillRect(rx+2,ry+2,20,4);
  ctx.fillRect(rx+5,ry-4,14,8);
  // eye
  ctx.fillStyle='#000';
  ctx.fillRect(rx+(facingRight?14:6),ry+6,3,3);
  ctx.restore();
}
function drawLog(x,y,r,rot){
  ctx.save(); ctx.translate(x,y); ctx.rotate(rot);
  ctx.fillStyle='#8B4513';
  ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle='#5a2d0c'; ctx.lineWidth=2;
  for(let a=0;a<Math.PI*2;a+=Math.PI/4){ ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r); ctx.stroke(); }
  ctx.strokeStyle='#6b3510'; ctx.lineWidth=3;
  ctx.beginPath(); ctx.arc(0,0,r*0.6,0,Math.PI*2); ctx.stroke();
  ctx.restore();
}
function drawScorpion(x,y){
  ctx.fillStyle='#cc4400';
  ctx.fillRect(x-12,y-6,24,8);
  ctx.fillStyle='#ff6600';
  ctx.fillRect(x-6,y-10,12,6);
  // claws
  ctx.fillStyle='#cc4400';
  ctx.fillRect(x-18,y-8,8,5); ctx.fillRect(x+10,y-8,8,5);
  // tail
  ctx.strokeStyle='#aa3300'; ctx.lineWidth=3;
  ctx.beginPath(); ctx.moveTo(x+12,y-4); ctx.quadraticCurveTo(x+22,y-16,x+14,y-20); ctx.stroke();
  ctx.fillStyle='#ff2200';
  ctx.beginPath(); ctx.arc(x+14,y-22,4,0,Math.PI*2); ctx.fill();
  // legs
  ctx.strokeStyle='#882200'; ctx.lineWidth=2;
  for(let i=0;i<4;i++){ ctx.beginPath(); ctx.moveTo(x-8+i*5,y-2); ctx.lineTo(x-12+i*6,y+8); ctx.stroke(); }
}
function drawCobra(x,y,raised){
  const bobY = raised ? Math.sin(frame*0.1)*3 : 0;
  // body coil
  ctx.fillStyle='#2a7a2a';
  ctx.beginPath(); ctx.ellipse(x,y+8,18,12,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#1a5a1a';
  ctx.beginPath(); ctx.ellipse(x,y+8,14,8,0,0,Math.PI*2); ctx.fill();
  if(raised){
    // neck/body raised
    ctx.fillStyle='#2a7a2a'; ctx.fillRect(x-6,y-20+bobY,12,28);
    // head
    ctx.fillStyle='#3a9a3a';
    ctx.beginPath(); ctx.ellipse(x,y-24+bobY,10,8,0,0,Math.PI*2); ctx.fill();
    // hood
    ctx.fillStyle='#4ab04a';
    ctx.beginPath(); ctx.ellipse(x,y-24+bobY,14,6,0.3,0,Math.PI*2); ctx.fill();
    // eyes
    ctx.fillStyle='#ffcc00';
    ctx.beginPath(); ctx.arc(x-4,y-25+bobY,2.5,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(x+4,y-25+bobY,2.5,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#000';
    ctx.beginPath(); ctx.arc(x-4,y-25+bobY,1,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(x+4,y-25+bobY,1,0,Math.PI*2); ctx.fill();
    // tongue
    ctx.strokeStyle='#ff2244'; ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.moveTo(x,y-30+bobY); ctx.lineTo(x-4,y-34+bobY); ctx.moveTo(x,y-30+bobY); ctx.lineTo(x+4,y-34+bobY); ctx.stroke();
  }
}
function drawCroc(x,y,w,open){
  const mouthOpen = open ? 12 : 2;
  // water
  ctx.fillStyle='#1a3a6a';
  ctx.fillRect(x,y,w,H-y);
  // water shimmer
  ctx.fillStyle='rgba(100,180,255,0.2)';
  for(let i=0;i<w;i+=20) ctx.fillRect(x+i,y+10+Math.sin(frame*0.05+i)*3,15,4);
  // croc body
  const cx=x+w/2-20, cy=y+10;
  ctx.fillStyle='#1a6a1a';
  ctx.fillRect(cx,cy+mouthOpen,40,18);
  ctx.fillRect(cx-10,cy+mouthOpen+4,10,10); // tail stub
  // lower jaw
  ctx.fillStyle='#1a5a1a';
  ctx.fillRect(cx,cy+mouthOpen,40,5);
  // upper jaw
  ctx.fillStyle='#2a7a2a';
  ctx.fillRect(cx,cy,40,5);
  // eyes
  ctx.fillStyle='#ffaa00';
  ctx.beginPath(); ctx.arc(cx+32,cy-2,4,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx+24,cy-2,4,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#000';
  ctx.beginPath(); ctx.arc(cx+32,cy-2,1.5,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx+24,cy-2,1.5,0,Math.PI*2); ctx.fill();
  // teeth when open
  if(open){
    ctx.fillStyle='#fff';
    for(let t=0;t<4;t++){ ctx.beginPath(); ctx.moveTo(cx+5+t*8,cy+5); ctx.lineTo(cx+8+t*8,cy+mouthOpen); ctx.lineTo(cx+11+t*8,cy+5); ctx.fill(); }
  }
}
function drawTreasure(x,y,type,collected){
  if(collected) return;
  // sparkle
  const sp=Math.sin(frame*0.1)*3;
  ctx.save(); ctx.translate(x,y+sp);
  if(type.shape==='rect'){
    ctx.fillStyle=type.color;
    ctx.fillRect(-12,-8,24,16);
    ctx.fillStyle='rgba(255,255,255,0.5)'; ctx.fillRect(-10,-6,8,4);
    ctx.strokeStyle='rgba(0,0,0,0.4)'; ctx.lineWidth=1; ctx.strokeRect(-12,-8,24,16);
  } else if(type.shape==='diamond'){
    ctx.fillStyle=type.color;
    ctx.beginPath(); ctx.moveTo(0,-14); ctx.lineTo(10,0); ctx.lineTo(0,14); ctx.lineTo(-10,0); ctx.closePath(); ctx.fill();
    ctx.fillStyle='rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.moveTo(0,-14); ctx.lineTo(10,0); ctx.lineTo(0,-4); ctx.closePath(); ctx.fill();
  } else if(type.shape==='circle'){
    ctx.fillStyle='#3a2a10'; ctx.beginPath(); ctx.arc(0,4,10,0,Math.PI*2); ctx.fill();
    ctx.fillStyle=type.color; ctx.beginPath(); ctx.arc(0,0,10,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.arc(-3,-3,4,0,Math.PI*2); ctx.fill();
  } else if(type.shape==='ring'){
    ctx.strokeStyle=type.color; ctx.lineWidth=5;
    ctx.beginPath(); ctx.arc(0,0,10,0,Math.PI*2); ctx.stroke();
    ctx.fillStyle=type.color; ctx.beginPath(); ctx.arc(0,-10,4,0,Math.PI*2); ctx.fill();
  }
  // glow
  const glow=ctx.createRadialGradient(0,0,2,0,0,22);
  glow.addColorStop(0,'rgba(255,255,255,0.4)'); glow.addColorStop(1,'transparent');
  ctx.fillStyle=glow; ctx.beginPath(); ctx.arc(0,0,22,0,Math.PI*2); ctx.fill();
  ctx.restore();
}
function drawSwingVine(x,angle){
  const len=GROUND-60, px=x+Math.sin(angle)*len, py=60+Math.cos(angle)*len;
  ctx.strokeStyle='#5a8a30'; ctx.lineWidth=4;
  ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(px,py); ctx.stroke();
  ctx.fillStyle='#3d6b20';
  ctx.beginPath(); ctx.arc(px,py,5,0,Math.PI*2); ctx.fill();
}
function drawTarPit(x,y,w){
  const grad=ctx.createLinearGradient(x,y,x,y+20);
  grad.addColorStop(0,'#111'); grad.addColorStop(1,'#1a1a1a');
  ctx.fillStyle=grad; ctx.fillRect(x,y,w,20);
  ctx.fillStyle='rgba(80,80,80,0.3)';
  for(let i=0;i<w;i+=15) ctx.beginPath(), ctx.arc(x+i+7,y+10,5,0,Math.PI*2), ctx.fill();
}

// ─── PARTICLES ────────────────────────────────────────────────────────────────
const particles=[];
function addParticles(x,y,color,count=14){
  for(let i=0;i<count;i++){
    const a=(Math.PI*2/count)*i+Math.random()*0.4;
    const sp=1.5+Math.random()*4;
    particles.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-2.5,color,life:50+Math.random()*20,maxLife:70,size:2+Math.random()*3});
  }
}
function addDust(x,y){
  for(let i=0;i<5;i++){
    particles.push({x:x+Math.random()*24,y,vx:(Math.random()-0.5)*1.5,vy:-0.5-Math.random()*1.5,color:'#c8a870',life:20,maxLife:20,size:3+Math.random()*3});
  }
}
function updateParticles(){
  for(let i=particles.length-1;i>=0;i--){
    const p=particles[i];
    p.x+=p.vx; p.y+=p.vy; p.vy+=0.12; p.vx*=0.95; p.life--;
    if(p.life<=0) particles.splice(i,1);
  }
}
function drawParticles(){
  particles.forEach(p=>{
    ctx.globalAlpha=p.life/p.maxLife;
    ctx.fillStyle=p.color;
    ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,Math.PI*2); ctx.fill();
  });
  ctx.globalAlpha=1;
}

// ─── FIREFLIES ────────────────────────────────────────────────────────────────
const fireflies=Array.from({length:14},(_,i)=>({
  x:(i*113)%W, y:40+((i*77)%260),
  vx:(Math.random()-0.5)*0.4, vy:(Math.random()-0.5)*0.25,
  phase:Math.random()*Math.PI*2
}));
function drawFireflies(){
  fireflies.forEach((f,i)=>{
    f.x+=f.vx+Math.sin(frame*0.018+f.phase)*0.4;
    f.y+=f.vy+Math.cos(frame*0.013+f.phase)*0.3;
    if(f.x<0)f.x=W; if(f.x>W)f.x=0;
    f.y=Math.max(20,Math.min(GROUND-60,f.y));
    const brightness=(Math.sin(frame*0.06+f.phase)+1)*0.5;
    if(brightness<0.25) return;
    ctx.globalAlpha=brightness*0.75;
    const glow=ctx.createRadialGradient(f.x,f.y,0,f.x,f.y,7);
    glow.addColorStop(0,'rgba(190,255,100,1)');
    glow.addColorStop(1,'transparent');
    ctx.fillStyle=glow;
    ctx.beginPath(); ctx.arc(f.x,f.y,7,0,Math.PI*2); ctx.fill();
  });
  ctx.globalAlpha=1;
}

// ─── MINIMAP ──────────────────────────────────────────────────────────────────
function drawMinimap(){
  const mw=320, mh=14, mx=W/2-mw/2, my=H-24;
  ctx.fillStyle='rgba(0,0,0,0.65)';
  ctx.fillRect(mx-3,my-3,mw+6,mh+6);
  const sw=mw/NUM_SCREENS;
  screens.forEach((sc,i)=>{
    if(sc.treasureCollected) ctx.fillStyle='#444';
    else if(sc.hasTreasure)  ctx.fillStyle='#ffe000';
    else                     ctx.fillStyle='#1a3a0a';
    ctx.fillRect(mx+i*sw+0.5,my+0.5,sw-1,mh-1);
  });
  // Harry marker
  ctx.fillStyle='#ff4466';
  ctx.fillRect(mx+harry.screen*sw,my-2,sw,mh+4);
  // Label
  ctx.fillStyle='rgba(255,255,255,0.4)';
  ctx.font='9px Courier New'; ctx.textAlign='center';
  ctx.fillText(`SCREEN ${harry.screen+1} / ${NUM_SCREENS}`,W/2,my-6);
}

// ─── SCORE POP ────────────────────────────────────────────────────────────────
const pops=[];
function addPop(x,y,text,color='#ffe000'){
  pops.push({x,y,text,color,life:80});
}
function updatePops(){
  for(let i=pops.length-1;i>=0;i--){
    pops[i].y-=0.8; pops[i].life--;
    if(pops[i].life<=0) pops.splice(i,1);
  }
}
function drawPops(){
  pops.forEach(p=>{
    ctx.globalAlpha=p.life/80;
    ctx.fillStyle=p.color;
    ctx.font='bold 18px Courier New';
    ctx.textAlign='center';
    ctx.fillText(p.text,p.x,p.y);
    ctx.globalAlpha=1;
  });
}

// ─── UI UPDATE ────────────────────────────────────────────────────────────────
function updateUI(){
  document.getElementById('scoreDisplay').textContent=score.toLocaleString();
  document.getElementById('highScoreDisplay').textContent=highScore.toLocaleString();
  const mins=Math.floor(timeLeft/60).toString().padStart(2,'0');
  const secs=(timeLeft%60).toString().padStart(2,'0');
  document.getElementById('timerDisplay').textContent=`${mins}:${secs}`;
  document.getElementById('treasureDisplay').textContent=`${treasureCount}/${totalTreasures}`;
  const hEl=document.getElementById('livesDisplay');
  hEl.innerHTML='';
  for(let i=0;i<3;i++){
    const sp=document.createElement('span');
    sp.className='heart'+(i>=lives?' empty':'');
    sp.textContent='♥ ';
    hEl.appendChild(sp);
  }
}

// ─── COLLISION HELPERS ────────────────────────────────────────────────────────
function circRect(cx,cy,cr,rx,ry,rw,rh){
  const nearX=Math.max(rx,Math.min(cx,rx+rw));
  const nearY=Math.max(ry,Math.min(cy,ry+rh));
  return Math.hypot(cx-nearX,cy-nearY)<cr;
}
function rects(ax,ay,aw,ah,bx,by,bw,bh){
  return ax<bx+bw && ax+aw>bx && ay<by+bh && ay+ah>by;
}

// ─── UPDATE ───────────────────────────────────────────────────────────────────
function killHarry(){
  if(harry.invincible>0) return;
  SFX.die();
  gameState='dead'; deadTimer=90;
  combo=0; comboTimer=0;
  lives--;
  if(lives<=0){ setTimeout(()=>{ gameState='gameover'; SFX.gameover(); },500); }
}

function update(){
  frame++;
  if(gameState==='dead'){
    deadTimer--;
    if(deadTimer<=0 && lives>0){ harry.reset(); gameState='playing'; }
    return;
  }
  if(gameState!=='playing') return;

  // Timer
  if(frame%60===0 && timeLeft>0){ timeLeft--; }
  if(timeLeft<=0){ gameState='gameover'; SFX.gameover(); return; }

  const sc=screens[harry.screen];
  const en=getEnemy(harry.screen);
  const groundY = harry.underground ? UNDERGROUND : GROUND;
  const floorY = groundY - harry.h;

  // ─── Input ───
  if(!harry.onVine){
    if(keys['ArrowLeft']||keys['KeyA']){ harry.vx=-4; harry.facingRight=false; harry.running=true; }
    else if(keys['ArrowRight']||keys['KeyD']){ harry.vx=4; harry.facingRight=true; harry.running=true; }
    else { harry.vx*=0.6; harry.running=false; }
    harry.vy+=GRAVITY;
    harry.x+=harry.vx;
    harry.y+=harry.vy;
  } else {
    // vine swing
    en.vineAngle = (en.vineAngle||0);
    if(keys['ArrowLeft']||keys['KeyA']) en.vineAngle-=0.04;
    if(keys['ArrowRight']||keys['KeyD']) en.vineAngle+=0.04;
    en.vineAngle*=0.98; // dampen
    en.vineAngle+=(Math.sin(en.vineAngle)*-0.015);
    const vineLen=GROUND-60;
    harry.x=sc.vineX+Math.sin(en.vineAngle)*vineLen;
    harry.y=60+Math.cos(en.vineAngle)*vineLen - harry.h;
    harry.vineVx=Math.cos(en.vineAngle)*en.vineAngle*vineLen*0.05;
  }

  // ─── Ground collision ───
  if(!harry.onVine){
    if(harry.y>=floorY){
      if(harry.vy>3){ SFX.land(); addDust(harry.x,floorY+harry.h); }
      harry.y=floorY; harry.vy=0; harry.onGround=true;
    } else { harry.onGround=false; }
  }

  // ─── Pit (transition underground) ───
  if(!harry.underground && sc.hasPit){
    const px=sc.pitX, pw=sc.pitW;
    if(harry.x+harry.w>px && harry.x<px+pw && harry.onGround){
      if(sc.obstacleType==='croc'){
        if(en.crocOpen){ killHarry(); return; }
        // safe to walk on closed croc
      } else {
        // drop underground
        harry.underground=true;
        harry.y=UNDERGROUND-harry.h; harry.vy=0; harry.onGround=true;
      }
    }
  }
  if(harry.underground){
    if(harry.y>=UNDERGROUND-harry.h){ harry.y=UNDERGROUND-harry.h; harry.vy=0; harry.onGround=true; }
    // come back up when off pit
    if(harry.x+harry.w<sc.pitX || harry.x>sc.pitX+sc.pitW){
      harry.underground=false;
      harry.y=GROUND-harry.h;
    }
  }

  // ─── Screen transition ───
  if(harry.x>W-10){
    harry.screen=(harry.screen+1)%NUM_SCREENS;
    harry.x=10; harry.underground=false; screenFlash=14;
  } else if(harry.x<-10){
    harry.screen=(harry.screen-1+NUM_SCREENS)%NUM_SCREENS;
    harry.x=W-40; harry.underground=false; screenFlash=14;
  }
  harry.x=Math.max(-20,Math.min(W+20,harry.x));

  // ─── Vine grab ───
  if(!harry.onVine && sc.vineX>0 && !harry.underground){
    const vx=sc.vineX, vy=harry.y+harry.h/2;
    if(Math.abs(harry.x+harry.w/2-vx)<20 && vy<GROUND-40 && harry.vy>0){
      harry.onVine=true;
      if(!en.vineAngle) en.vineAngle=0;
      SFX.vine();
    }
  }

  // ─── Enemy updates ───
  const LOGSPEED=2.5, LOGR=16;
  if(sc.obstacleType==='log'||sc.obstacleType==='log3'){
    en.logX+=en.logDir*LOGSPEED;
    en.logX2+=en.logDir*LOGSPEED;
    en.logX3+=en.logDir*LOGSPEED;
    const farLog=sc.obstacleType==='log3'?en.logX3:en.logX;
    if(farLog>W+LOGR||en.logX<-LOGR){ en.logDir*=-1; en.logX+=en.logDir*5; en.logX2+=en.logDir*5; en.logX3+=en.logDir*5; }
    const logY=GROUND-LOGR;
    const count=sc.obstacleType==='log3'?3:1;
    const logs=[en.logX];
    if(count===3){ logs.push(en.logX2); logs.push(en.logX3); }
    if(!harry.underground) logs.forEach(lx=>{
      if(circRect(lx,logY,LOGR-2,harry.x,harry.y,harry.w,harry.h)) killHarry();
    });
  }
  if(sc.obstacleType==='scorpion'){
    en.scorpionX+=en.scorpionDir*1.5;
    if(en.scorpionX>W-30||en.scorpionX<30) en.scorpionDir*=-1;
    if(!harry.underground && rects(en.scorpionX-18,GROUND-12,36,12,harry.x,harry.y,harry.w,harry.h)) killHarry();
  }
  if(sc.obstacleType==='cobra'){
    en.cobraTimer++;
    if(en.cobraTimer>90){ en.cobraRaised=true; }
    if(en.cobraTimer>160){ en.cobraRaised=false; en.cobraTimer=0; }
    if(en.cobraRaised && !harry.underground && rects(sc.cobraX-12,GROUND-32,24,32,harry.x,harry.y,harry.w,harry.h)) killHarry();
  }
  if(sc.obstacleType==='croc'){
    en.crocTimer++;
    if(en.crocTimer>60){ en.crocOpen=true; if(en.crocTimer===61) SFX.croc(); }
    if(en.crocTimer>100){ en.crocOpen=false; en.crocTimer=0; }
  }

  // ─── Tar pit ───
  if(sc.obstacleType!=='croc' && sc.hasPit && !harry.underground){
    const pitGndY=GROUND-4;
    if(rects(sc.pitX,pitGndY-16,sc.pitW,20,harry.x,harry.y,harry.w,harry.h)){
      // slow & sink into tar
      harry.vx*=0.3;
      harry.vy=1;
      if(harry.y>GROUND+10) killHarry();
    }
  }

  // ─── Combo timer ───
  if(comboTimer>0){ comboTimer--; } else { combo=0; }

  // ─── Treasure collection ───
  if(sc.hasTreasure && !sc.treasureCollected){
    const ty=harry.underground?UNDERGROUND-20:GROUND-20;
    if(rects(sc.treasureX-12,ty-14,24,28,harry.x,harry.y,harry.w,harry.h)){
      sc.treasureCollected=true;
      combo++; comboTimer=240;
      const mult=Math.min(combo,5);
      const pts=sc.treasureType.value*mult;
      score+=pts;
      if(score>highScore){ highScore=score; localStorage.setItem('pitfall_hs',score); }
      treasureCount++;
      const label=combo>1?`+${pts.toLocaleString()} ×${mult}`:`+${pts.toLocaleString()}`;
      addPop(harry.x+12,harry.y-10,label,sc.treasureType.color);
      addParticles(sc.treasureX,ty,sc.treasureType.color,18);
      SFX.collect();
      if(treasureCount>=totalTreasures){ gameState='victory'; SFX.win();
        if(score>highScore){ highScore=score; localStorage.setItem('pitfall_hs',score); } }
    }
  }

  if(harry.invincible>0) harry.invincible--;
  updateUI();
  updatePops();
  updateParticles();
}

// ─── DRAW ─────────────────────────────────────────────────────────────────────
function draw(){
  ctx.clearRect(0,0,W,H);
  const sc=screens[harry.screen];
  const en=enemies[harry.screen]||{};
  const underground=harry.underground;

  drawGround(underground);

  if(!underground){
    drawFireflies();
    // background trees
    sc.trees.forEach(tx=>drawTree(tx,GROUND,80+tx%30,14,'#1a4a0a'));
    drawTree(W/2-20,GROUND,100,18,'#224a12');
    if(sc.vineX>0) drawSwingVine(sc.vineX,en.vineAngle||0);

    const LOGR=16, logY=GROUND-LOGR;
    if(sc.obstacleType==='log'||sc.obstacleType==='log3'){
      const rot=frame*0.08*(en.logDir||1);
      drawLog(en.logX,logY,LOGR,rot);
      if(sc.obstacleType==='log3'){ drawLog(en.logX2,logY,LOGR,rot); drawLog(en.logX3,logY,LOGR,rot); }
    }
    if(sc.obstacleType==='scorpion') drawScorpion(en.scorpionX||sc.scorpionX,GROUND-6);
    if(sc.obstacleType==='cobra'){
      // warning pulse before cobra rises
      if(en.cobraTimer>60 && !en.cobraRaised){
        const pulse=Math.sin(frame*0.3)*0.5+0.5;
        ctx.save(); ctx.globalAlpha=pulse*0.5;
        ctx.fillStyle='#ff4400';
        ctx.beginPath(); ctx.arc(sc.cobraX,GROUND,20,0,Math.PI*2); ctx.fill();
        ctx.restore();
      }
      drawCobra(sc.cobraX,GROUND,en.cobraRaised||false);
    }
    if(sc.obstacleType==='croc') drawCroc(sc.pitX,GROUND-20,sc.pitW,en.crocOpen||false);
    if(sc.hasPit && sc.obstacleType!=='croc') drawTarPit(sc.pitX,GROUND-6,sc.pitW);
    if(sc.hasTreasure) drawTreasure(sc.treasureX,GROUND-20,sc.treasureType,sc.treasureCollected);
  } else {
    if(sc.hasTreasure) drawTreasure(sc.treasureX,UNDERGROUND-20,sc.treasureType,sc.treasureCollected);
  }

  drawHarry(harry.x,harry.y,harry.facingRight,harry.running,underground,harry.invincible);
  drawParticles();
  drawMinimap();
  drawPops();

  // Combo indicator
  if(combo>1 && comboTimer>0){
    ctx.globalAlpha=Math.min(1,comboTimer/60);
    ctx.fillStyle='#ff8800';
    ctx.font=`bold ${14+combo*2}px Courier New`; ctx.textAlign='right';
    ctx.fillText(`COMBO ×${Math.min(combo,5)}!`,W-12,36);
    ctx.globalAlpha=1;
  }

  // Screen flash on room transition
  if(screenFlash>0){
    ctx.fillStyle=`rgba(255,255,255,${screenFlash/14*0.35})`;
    ctx.fillRect(0,0,W,H);
    screenFlash--;
  }

  // Death flash
  if(gameState==='dead'){
    ctx.fillStyle=`rgba(255,0,0,${(deadTimer/90)*0.45})`;
    ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#fff';
    ctx.font='bold 32px Courier New'; ctx.textAlign='center';
    ctx.fillText('AARGH!',W/2,H/2);
  }
  if(gameState==='gameover'){
    ctx.fillStyle='rgba(0,0,0,0.78)'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#ff4444'; ctx.font='bold 52px Courier New'; ctx.textAlign='center';
    ctx.fillText('GAME OVER',W/2,H/2-50);
    ctx.fillStyle='#ffe000'; ctx.font='24px Courier New';
    ctx.fillText(`Score: ${score.toLocaleString()}`,W/2,H/2);
    if(score>=highScore && score>0){
      ctx.fillStyle='#ff8800'; ctx.font='bold 18px Courier New';
      ctx.fillText('NEW HIGH SCORE!',W/2,H/2+30);
    }
    ctx.fillStyle='#aaa'; ctx.font='14px Courier New';
    ctx.fillText(`Best: ${highScore.toLocaleString()}`,W/2,H/2+54);
    ctx.fillStyle='#88ff44'; ctx.font='16px Courier New';
    ctx.fillText('Press ENTER or click to play again',W/2,H/2+86);
  }
  if(gameState==='victory'){
    ctx.fillStyle='rgba(0,0,0,0.78)'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#ffe000'; ctx.font='bold 48px Courier New'; ctx.textAlign='center';
    ctx.fillText('YOU WIN!',W/2,H/2-56);
    ctx.fillStyle='#88ff44'; ctx.font='22px Courier New';
    ctx.fillText(`Score: ${score.toLocaleString()}`,W/2,H/2-16);
    if(score>=highScore && score>0){
      ctx.fillStyle='#ff8800'; ctx.font='bold 18px Courier New';
      ctx.fillText('NEW HIGH SCORE!',W/2,H/2+14);
    }
    ctx.fillText(`Treasures: ${treasureCount}/${totalTreasures}`,W/2,H/2+40);
    const mins=Math.floor(timeLeft/60), secs=timeLeft%60;
    ctx.fillStyle='#aaffcc'; ctx.font='16px Courier New';
    ctx.fillText(`Time Remaining: ${mins}:${secs.toString().padStart(2,'0')}`,W/2,H/2+66);
    ctx.fillStyle='#88ff44'; ctx.font='16px Courier New';
    ctx.fillText('Press ENTER or click to play again',W/2,H/2+96);
  }
}

// ─── GAME LOOP ────────────────────────────────────────────────────────────────
function loop(){
  update();
  draw();
  requestAnimationFrame(loop);
}

// ─── START ────────────────────────────────────────────────────────────────────
window.startGame = function(){
  AC.resume();
  score=0; lives=3; timeLeft=1200; treasureCount=0; frame=0;
  combo=0; comboTimer=0; screenFlash=0;
  screens.forEach(s=>s.treasureCollected=false);
  Object.keys(enemies).forEach(k=>delete enemies[k]);
  pops.length=0; particles.length=0;
  harry.screen=0; harry.reset();
  gameState='playing';
  document.getElementById('overlay').style.display='none';
  updateUI();
};

requestAnimationFrame(loop);
