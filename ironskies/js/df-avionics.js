// Instrument displays use the same local meshes and damage state as the flight model.
const byId=id=>document.getElementById(id);
const maps=new WeakMap();
const ids=['hull','pilot','guns','coolant','fuel','oil','engine','tail','wingL','wingR','radar'];
function mask(geo) {
  if(maps.has(geo)) return maps.get(geo);
  const c=document.createElement('canvas');c.width=264;c.height=212;
  const g=c.getContext('2d',{willReadFrequently:true});
  const {min,max}=geo.boundingBox, k=Math.min(252/(max.x-min.x),202/(max.z-min.z));
  const p=geo.attributes.position.array, cx=132-(min.x+max.x)*k/2;
  const x=i=>cx+p[i]*k,y=i=>5+(p[i+2]-min.z)*k;
  g.lineWidth=1;
  for(let i=0;i<p.length;i+=9) {
    g.beginPath();g.moveTo(x(i),y(i));g.lineTo(x(i+3),y(i+3));g.lineTo(x(i+6),y(i+6));g.closePath();g.fill();g.stroke();
  }
  const source=g.getImageData(0,0,264,212).data, zones=new Uint8Array(264*212);
  for(let i=0;i<zones.length;i++){
    if(source[4*i+3]<64)continue;
    const u=(i%264-cx)/k/(max.x-min.x),v=(Math.floor(i/264)-5)/k/(max.z-min.z);
    const a=Math.abs(u);
    zones[i]=1+(v>.83?7:v>.69 && a>.12?7:a>(.135+.032*Math.cos(v*12))?(u<0?8:9):
      v<.15?10:v<.32?1:v<.40?2:v<.49?3:v<.59?4:v<.66?5:6);
  }
  maps.set(geo,zones);return zones;
}
let previous='',lastGeo;
const display=byId('damageMap').getContext('2d');
const pixels=display.createImageData(264,212);
export function damageMap(p,frac) {
  const geo=p.mesh?.userData.whole||p.mesh?.userData.bodyMesh?.geometry;
  byId('dmg').classList.toggle('mapped',!!geo);
  if(!geo){
    if(lastGeo) {byId('mapTitle').textContent='AIRFRAME';lastGeo=null;}
    return;
  }
  const hp=ids.map(id=>Math.round(100*(id==='hull'?p.hullFrac:frac(p,id))));
  if(p.fracture&1)hp[8]=0;
  if(p.fracture&2)hp[9]=0;
  if(p.fracture&4)hp[7]=0;
  const key=hp.join('/');
  if(previous===key && geo===lastGeo)return;
  previous=key;lastGeo=geo;
  const zones=mask(geo),data=pixels.data;
  for(let i=0;i<zones.length;i++){
    const z=zones[i];if(!z){data[i*4+3]=0;continue;}
    const edge=z!==zones[i-1]||z!==zones[i+1]||z!==zones[i-264]||z!==zones[i+264];
    const h=hp[z-1];
    data[i*4]=h<100?255:168;
    data[i*4+1]=h<30?43:h<65?123:h<100?199:227;
    data[i*4+2]=h<100?53:248;
    data[i*4+3]=edge?245:h<100?200:64;
  }
  display.putImageData(pixels,0,0);
  const worst=hp.indexOf(Math.min(...hp));
  byId('mapTitle').textContent=hp[worst]<100?ids[worst].toUpperCase()+' '+hp[worst]+'%':p.spec.name;
}
const path=byId('rwrDial').getContext('2d');
const tau=2*Math.PI;
export function receiver(player,foes,missiles,game,mp,SFX,dt){
  if(!player.tune.jet)return;
  let priority=0,bearing=0,best=Infinity;
  const paint=game.time>=(game.nextDial||0);
  if(paint){
    game.nextDial=game.time+.066;
    path.setTransform(2,0,0,2,150,150);path.clearRect(-75,-75,150,150);
  }
  const signal=(obj,level)=>{
    const dx=obj.pos.x-player.pos.x,dz=obj.pos.z-player.pos.z;
    const angle=Math.atan2(dx,-dz)-player.hdg,dist=dx*dx+dz*dz;
    if(level>priority || (level===priority && dist<best)){priority=level;bearing=angle;best=dist;}
    if(!paint)return;
    path.save();path.rotate(angle);
    path.strokeStyle=['','#a6d4ff','#ffbd50','#ff7152','#ff463a'][level];
    path.lineWidth=level>=3?3:1.7;
    path.beginPath();path.arc(0,0,72,-Math.PI/2-.085,-Math.PI/2+.085);path.stroke();
    path.beginPath();path.moveTo(-4,-69);path.lineTo(0,-69+level*2);path.lineTo(4,-69);path.stroke();path.restore();
  };
  for(const e of foes){
    if(e.dead||e.gone||e.inactive||!e.tune.jet)continue;
    const q=e.quat;
    const dx=player.pos.x-e.pos.x,dy=player.pos.y-e.pos.y,dz=player.pos.z-e.pos.z;
    const d=Math.hypot(dx,dy,dz);
    if(d>13000)continue;
    const f=-2*(dx*(q.x*q.z+q.w*q.y)+dy*(q.y*q.z-q.w*q.x))+dz*(2*(q.x*q.x+q.y*q.y)-1);
    const locked=e.net?e.illuminating===mp.selfId:e.radarLock?.tgt===player && e.radarLock.prog>=1;
    if(locked || f>.52*d)signal(e,locked?2:1);
  }
  for(const m of missiles)if(m.alive && m.target===player && m.mode==='track')signal(m,m.pos.distanceToSquared(player.pos)<1800**2?4:3);
  game.rwrLevel=priority;
  game.rwrT-=dt;
  if(priority && (priority>game.lastSignal||game.rwrT<=0)){
    SFX.rwr(priority,Math.sin(bearing));game.rwrT=[0,3.6,1.05,.46,.265][priority];
  }
  game.lastSignal=priority;
  if(paint){
    const hr=(Math.round(bearing*12/tau)+24)%12||12;
    const n=byId('rwrText');
    n.textContent=priority?['','SEARCH','LOCK','LAUNCH','INBOUND'][priority]+' · '+hr+" O’C":'RWR CLEAR';
    n.style.color=priority>2?'#ff8c77':priority===2?'#ffd073':'#bceaff';
  }
}
