import {mergeByMaterial} from './df-batch.js';

// The shell and panoramic display move with the airframe. The visor is
// projected in the pilot's current sight line, independently of the shell.
export function createJetDeck(T,spec,contacts){
  const group=new T.Group();
  const dark=new T.MeshPhongMaterial({color:0x151c23,shininess:16,specular:0x333941});
  const edge=new T.MeshPhongMaterial({color:0x43505b,shininess:34});
  const rubber=new T.MeshLambertMaterial({color:0x060a11});
  const silver=new T.MeshPhongMaterial({color:0x899298});
  const amber=new T.MeshBasicMaterial({color:0xfeb847});
  const green=new T.MeshBasicMaterial({color:0x5af6c3});
  const mesh=(geo,mat,x,y,z)=>{
    const m=new T.Mesh(geo,mat);m.position.set(x,y,z);group.add(m);return m;
  };
  const box=(x,y,z,w,h,d,mat=dark)=>mesh(new T.BoxGeometry(w,h,d),mat,x,y,z);
  const arch=(z,r,mat)=>{
    const pts=[];
    for(let i=0;i<=52;i++){
      const a=-.32+(Math.PI+.64)*i/52;
      pts.push(new T.Vector3(.94*Math.cos(a),-.17+.723*Math.sin(a),z+.046*Math.sin(a)));
    }
    mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts),60,r,8,false),mat,0,0,0);
  };
  arch(-.9,.052,edge);arch(-.867,.044,dark);arch(-.838,.025,rubber);
  arch(-.817,.009,edge);arch(.47,.078,dark);arch(.43,.048,rubber);
  box(0,-.67,-.84,1.68,.45,.2,rubber);
  box(0,-.465,-.85,1.33,.056,.24);
  box(0,-.436,-.83,1.29,.012,.16,edge);
  box(0,-.451,-.718,1.3,.015,.016,rubber);
  box(0,-.64,-.703,1.14,.31,.07,dark);
  box(0,-.635,-.666,1.10,.28,.01,rubber);
  for(const s of [-1,1]){
    const rail=box(s*.75,-.48,-.76,.30,.115,.29);rail.rotation.z=-s*.28;
    box(s*.616,-.57,-.66,.115,.20,.056,rubber);
    for(let i=0;i<4;i++){
      const a=.17+i*.19, b=s>0?a:Math.PI-a;
      mesh(new T.SphereGeometry(.009,7,5),silver,.94*Math.cos(b),-.17+.723*Math.sin(b),-.809+.046*Math.sin(b));
    }
    for(let i=0;i<3;i++){
      box(s*.611,-.503-.038*i,-.63,.074,.028,.018,edge);
      box(s*.611,-.501-.038*i,-.62,.062,.018,.007,dark);
      box(s*.611,-.50-.038*i,-.615,.028,.003,.002,i===1?amber:green);
    }
    for(let i=0;i<13;i++){
      const x=s*(.041+i*.039);
      box(x,-.481,-.66,.033,.018,.012,edge);
      box(x,-.479,-.652,.029,.014,.008,dark);
      box(x,-.48,-.647,.009,.002,.002,i%4? silver:green);
    }
    for(let i=0;i<7;i++)box(s*(.532+i*.014),-.428,-.836,.008,.006,.115,rubber);
    for(let i=0;i<2;i++){
      const m=mesh(new T.CylinderGeometry(.025,.03,.022,16),edge,s*(.69+i*.066),-.53,-.611);
      m.rotation.x=Math.PI*.5;
      box(m.position.x,-.518,-.597,.004,.015,.003,silver);
    }
  }
  const canvas=document.createElement('canvas');canvas.width=1536;canvas.height=336;
  const ctx=canvas.getContext('2d'),panelTex=new T.CanvasTexture(canvas);
  panelTex.colorSpace=T.SRGBColorSpace; panelTex.generateMipmaps=false; panelTex.minFilter=T.LinearFilter;
  const panelMesh=mesh(new T.PlaneGeometry(1.074,.235),new T.MeshBasicMaterial({map:panelTex,toneMapped:false}),0,-.615,-.659);
  panelMesh.rotation.x=-.10;
  panelMesh.position.set(0,-.618,-.642);
  group.children.forEach(o=>{if(o.position.y<-.39)o.position.y+=.128;});
  // A continuous tub, coaming and canopy rails run past the eye point so
  // the pilot can turn toward a contact without looking out under the panel.
  const yellow=new T.MeshLambertMaterial({color:0xffb225});
  const pad=new T.MeshLambertMaterial({color:0x30383a});
  const glass=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.BackSide,
    vertexShader:`varying vec3 ray;
    void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 ray;
    void main(){
      vec3 d=normalize(ray);
      float edge=smoothstep(.42,.96,abs(d.x));
      float glint=exp(-abs(d.y-.63+d.x*d.x*.37)*52.);
      float band=smoothstep(.38,.75,d.y)*(.5+.5*sin(28.*d.x+4.*d.y));
      vec3 tint=mix(vec3(.39,.68,.78),vec3(.98,.83,.56),glint);
      gl_FragColor=vec4(tint,.025+edge*.095+glint*.16+.045*band);
    }`
  });
  mesh(new T.SphereGeometry(1.6,36,20),glass,0,0,0);
  const rod=(pts,r,m)=>mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(v=>new T.Vector3(...v))),24,r,8,false),m,0,0,0);
  box(0,-.96,-.06,1.66,.08,2,rubber);
  box(0,-.34,.54,1.72,1.06,.19,dark);
  box(0,-.18,.35,.61,1.13,.22,pad);
  box(0,.12,.24,.43,.36,.12,rubber);
  box(0,-.892,-.32,1.18,.59,.78,dark);
  box(0,.531,-.784,.24,.056,.092,dark);
  box(0,.505,-.732,.147,.008,.022,edge);
  for(const s of [-1,1]){
    box(s*.804,-.595,-.21,.29,.84,1.55,dark);
    box(s*.693,-.471,-.121,.34,.24,1.20,rubber);
    box(s*.691,-.35,-.11,.32,.026,1.20,edge);
    box(s*.866,-.19,-.18,.178,.101,1.49,edge);
    box(s*.866,-.146,-.18,.16,.04,1.50,rubber);
    box(s*.784,-.19,-.18,.018,.092,1.47,dark);
    box(s*.793,-.133,-.174,.01,.01,1.44,silver);
    box(s*.74,-.30,-.75,.264,.21,.29,dark).rotation.z=-s*.27;
    for(let i=0;i<10;i++){
      const z=-.829+i*.139;
      mesh(new T.CylinderGeometry(.012,.012,.011,8),silver,s*.849,-.122,z);
      box(s*.705,-.325,z+.09,.185,.031,.096,dark);
      for(let j=0;j<3;j++){
        const x=s*(.648+.057*j);
        box(x,-.30,z+.09,.033,.023,.048,rubber);
        box(x,-.287,z+.09,.018,.004,.009,(i+j)%4?edge:green);
      }
    }
    // Forward hinge blocks, sprung latch grips and striped release markings.
    box(s*.681,-.241,-.592,.176,.094,.046,edge);
    box(s*.681,-.241,-.565,.158,.082,.014,rubber);
    for(let j=0;j<3;j++){
      box(s*(.637+.044*j),-.223,-.555,.032,.01,.009,j===2?amber:green);
      box(s*(.637+.044*j),-.257,-.55,.029,.024,.022,edge);
    }
    box(s*.881,-.12,-.825,.125,.19,.127,dark);
    box(s*.881,-.12,-.754,.107,.144,.025,edge);
    for(const y of [-.069,-.168])mesh(new T.CylinderGeometry(.018,.018,.021,8),silver,s*.881,y,-.735).rotation.x=Math.PI/2;
    box(s*.808,-.121,-.68,.054,.062,.233,rubber);
    for(let n=0;n<5;n++)box(s*.808,-.118,-.763+n*.041,.057,.064,.018,yellow).rotation.x=.31;
    rod([[s*.78,-.336,-.704],[s*.724,-.236,-.741],[s*.658,-.211,-.766],[s*.595,-.307,-.819]],.016,edge);
    rod([[s*.81,-.302,-.671],[s*.698,-.261,-.68],[s*.595,-.306,-.697]],.012,rubber);
    rod([[s*.894,-.117,-.839],[s*.947,-.097,-.47],[s*.909,-.078,.19],[s*.875,-.088,.479]],.018,dark);
    box(s*.383,-.10,.303,.126,.62,.177,dark);
    box(s*.383,.136,.202,.108,.113,.037,pad);
    for(let j=0;j<5;j++)box(s*.38,-.182-j*.049,.186,.113,.021,.043,edge);
    // Hinged side control pods.
    box(s*.677,-.301,-.19,.109,.252,.132,dark).rotation.x=-.27;
    box(s*.677,-.19,-.226,.118,.082,.132,rubber);
    box(s*.677,-.143,-.225,.037,.017,.045,amber);
  }
  mergeByMaterial(T,group,{skip:[panelMesh]});
  group.traverse(o=>o.layers.set(1));
  let timer=0;
  function update(dt,st){
    timer-=dt;if(timer>0)return;timer=.09;
    const g=ctx,cyan='#60cbe9',mint='#81ffd0',white='#e0f0ff',dim='#54839d';
    g.fillStyle='#030e17';g.fillRect(0,0,1536,336);
    function text(t,x,y,c=white,n=20){g.font='bold '+n+'px monospace';g.fillStyle=c;g.fillText(t,x,y);}
    function line(x,y,u,v,c=dim){g.strokeStyle=c;g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke();}
    function ring(x,y,r){g.strokeStyle=dim;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.stroke();}
    for(const [x,name] of [[0,'01  /  PROPULSION'],[348,'02  /  TACTICAL'],[874,'03  /  STORES'],[1220,'04  /  SYS']]){
      g.fillStyle='#103144';g.fillRect(x,0,520,35);text(name,x+18,25,cyan,19);line(x,0,x,336,cyan);
    }
    const level=(x,y,label,k,value)=>{
      text(label,x,y,dim,18);text(value,x+129,y,mint,23);
      g.fillStyle='#142d3b';g.fillRect(x,y+10,275,8);
      g.fillStyle=k<.22?'#ffad56':mint;g.fillRect(x,y+10,275*Math.min(1,k),8);
    };
    level(22,74,'THRUST',st.thr,Math.round(st.thr*100)+' %');
    level(22,137,'A/B',st.abFrac,st.burn?'ACTIVE':'DRY');
    text(spec.name,22,205,white,28);
    level(1240,74,'HULL',st.hullFrac,Math.round(100*st.hullFrac)+' %');
    level(1240,137,'CM',st.flares/40,st.flares);
    text('INS',1240,196,cyan);text('NAV',1420,196,mint);
    g.save();g.beginPath();g.rect(350,37,521,290);g.clip();
    for(let i=1;i<=4;i++)ring(611,196,i*53);
    for(let i=-4;i<=4;i++)line(611,196,611+260*Math.sin(i*.39),196-260*Math.cos(i*.39),'#164258');
    text('10 KM',365,66,cyan,16);text('▲',603,203,mint,26);
    const {foes,p}=contacts(),c=Math.cos(p.hdg),s=Math.sin(p.hdg);
    for(const e of foes)if(!e.dead&&!e.gone&&!e.inactive){
      const x=e.pos.x-p.pos.x,z=e.pos.z-p.pos.z;
      text('◆',601+(x*c+z*s)*.015,203+(z*c-x*s)*.015,'#ff9368',24);
    }
    g.restore();
    st.missiles.forEach((m,i)=>{
      const y=72+43*i,col=m.sel?mint:white;
      text((m.sel?'› ':'  ')+m.short.toUpperCase(),889,y,col,21);text(String(m.ammo).padStart(2,'0'),1118,y,col,24);
    });
    text('SWARM   '+p.pods,900,260,cyan);
    panelTex.needsUpdate=true;
  }
  return {group,panelMesh,panelTex,update,markDirty(){timer=0;}};
}

// Flight symbology stays at screen resolution even with adaptive 3D resolution.
const visor=document.getElementById('flightVisor'),g=visor.getContext('2d');
const DEG=180/Math.PI, mint='#8cffe0', ice='#96efff', gold='#ffcd6f';
let last=0;
export function drawVisor(T,p,game,cam,foes,allies,dt) {
  if(!p.tune.jet||game.view!=='cockpit')return;
  const w=innerWidth,h=innerHeight,k=Math.min(1.5,devicePixelRatio||1);
  last-=dt;
  if(last>0 && visor.width===Math.round(w*k) && visor.height===Math.round(h*k))return;
  last=1/48;
  if(visor.width!==Math.round(w*k)||visor.height!==Math.round(h*k)){
    visor.width=Math.round(w*k);visor.height=Math.round(h*k);
  }
  const sc=Math.min(w/1280,h/720),s=Math.max(.64,Math.min(1.45,sc)),f=h*.5*cam.projectionMatrix.elements[5];
  g.setTransform(k,0,0,k,0,0);g.clearRect(0,0,w,h);
  g.translate(w/2,h/2);g.scale(s,s);
  const W=w/s,H=h/s,small=H<650 || W<970,R=Math.min(W*.31,H*.485,355);
  const U=new T.Vector3(),forward=new T.Vector3(0,0,-1).applyQuaternion(cam.quaternion);
  const right=new T.Vector3(1,0,0).applyQuaternion(cam.quaternion),up=new T.Vector3(0,1,0).applyQuaternion(cam.quaternion);
  const pitch=Math.asin(Math.max(-1,Math.min(1,forward.y)))*DEG, roll=Math.atan2(right.y,up.y);
  const bearing=(Math.atan2(forward.x,-forward.z)*DEG+360)%360;
  const line=(x,y,a,b,col=mint,width=1.4)=>{
    g.strokeStyle=col;g.lineWidth=width;g.beginPath();g.moveTo(x,y);g.lineTo(a,b);g.stroke();
  };
  const circle=(x,y,r,c=mint)=>{g.strokeStyle=c;g.lineWidth=1.45;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.stroke();};
  const text=(v,x,y,size=14,c=mint,align='center')=>{
    g.font='600 '+size+'px Consolas,monospace';g.textAlign=align;g.textBaseline='middle';
    g.lineWidth=3;g.strokeStyle='#001719af';g.strokeText(v,x,y);g.fillStyle=c;g.fillText(v,x,y);
  };
  const box=(x,y,w,h,c=mint)=>{
    g.fillStyle='#05202880';g.fillRect(x-w/2,y-h/2,w,h);g.strokeStyle=c;g.lineWidth=1.5;g.strokeRect(x-w/2,y-h/2,w,h);
  };
  g.save();
  const lens=g.createRadialGradient(0,0,H*.28,0,-H*.1,Math.hypot(W,H)*.52);
  lens.addColorStop(0,'rgba(0,22,32,0)');lens.addColorStop(.65,'rgba(0,38,54,.14)');lens.addColorStop(1,'rgba(1,10,19,.6)');
  g.fillStyle=lens;g.fillRect(-W/2,-H/2,W,H);g.restore();
  g.shadowColor='#001916';g.shadowBlur=2;
  const top=-H*.36;
  // Magnetic heading tape in the pilot's looking direction.
  for(let i=Math.floor(bearing/5)-5;i<=Math.floor(bearing/5)+6;i++){
    const x=(i*5-bearing)*8;
    if(Math.abs(x)>202)continue;
    line(x,top+13,x,top+(i%2?7:2));
    if(!(i%2) && Math.abs(x)>34)text(String((i*5+360)%360).padStart(3,'0'),x,top-9,13);
  }
  box(0,top,59,27);text(String(Math.round(bearing)%360).padStart(3,'0'),0,top,19);
  line(-6,top+20,0,top+14);line(0,top+14,6,top+20);
  // Horizon and pitch ladder use the current view's vertical FOV and roll.
  g.save();g.rotate(roll);
  for(let n=-90;n<=90;n+=5){
    if(Math.abs(pitch-n)>30) continue;
    const y=Math.tan((pitch-n)/DEG)*f/s;
    if(Math.abs(y)>H*.245)continue;
    const span=n===0?167:99;
    g.globalAlpha=n===0?.88:.57;
    for(const side of [-1,1]){
      if(n<0)g.setLineDash([6,4]);
      line(53*side,y,span*side,y,mint,n?1.25:1.8);
      g.setLineDash([]);
      if(n)line(53*side,y,53*side,y+Math.sign(n)*7);
      text(String(n),side*(span+20),y,13);
    }
  }
  g.restore();
  // Air-relative velocity flight path marker, independent of gun axis.
  const vel=U.copy(p.vel).normalize(),vz=vel.dot(forward);
  if(vz>.4){
    const x=vel.dot(right)*f/vz/s,y=-vel.dot(up)*f/vz/s;
    if(Math.abs(x)<R-40 && Math.abs(y)<H*.31){
      circle(x,y,9);line(x-24,y,x-9,y);line(x+9,y,x+24,y);line(x,y-9,x,y-17);
    }
  }
  const tape=(side,val,unit,step)=>{
    const x=R*side;
    for(let j=-5;j<=5;j++){
      const n=(Math.round(val/step)+j)*step, y=(val-n)*20/step;
      if(Math.abs(y)<16||Math.abs(y)>100||n<0)continue;
      line(x-side*21,y,x-side*(n%(step*2)?12:5),y);
      if(!(n%(step*2)))text(n,x+side*18,y,12);
    }
    box(x,0,76,29);text(Math.round(val),x,0,19);text(unit,x,-121,13,ice);
  };
  tape(-1,p.speed*1.94384,'KTS',10);tape(1,p.pos.y*3.28084,'FT',100);
  text('M '+(p.speed/340).toFixed(2),-R,124,15);
  text(p.gLoad.toFixed(1)+' G',-R,146,15,p.gLoad>7?gold:mint);
  text((p.vel.y>0?'+':'')+Math.round(p.vel.y*196.85),R,124,15);text('FT/MIN',R,146,12,ice);
  const m=p.tune.missiles[p.mslSel];
  text('A/A   '+(m?.short||'GUN').toUpperCase()+'   '+(p.mslAmmo[p.mslSel]||0),-R,-H*.297,15);
  text('CM '+p.flares+'   '+(p.jamT>0?'ECM TX':'HMD'),R,-H*.297,15,ice);
  // Helmet-designated track. Other contacts retain their individual world brackets.
  const e=game.hudTarget;
  if(e&&!e.dead&&!e.inactive&&!e.gone){
    U.subVectors(e.pos,p.pos);const z=U.dot(forward),d=U.length();
    const dx=U.dot(right),dy=-U.dot(up),x=dx*f/z/s,y=dy*f/z/s;
    const col=p.lockProg===1?gold:mint;
    if(z>0&&Math.abs(x)<W*.45&&Math.abs(y)<H*.39){
      g.save();g.translate(x,y);g.rotate(Math.PI/4);g.strokeStyle=col;g.lineWidth=2;g.strokeRect(-17,-17,34,34);g.restore();
      if(p.lockProg>0){g.beginPath();g.arc(x,y,31,-Math.PI*.5,(p.lockProg*2-.5)*Math.PI);g.strokeStyle=col;g.stroke();}
      const ty=y>H*.12?y-67:y+53;
      const tx=Math.max(-W*.42,Math.min(W*.42,x));
      text((p.lockProg>=1?'LOCK  ':'')+e.spec.name+'  '+(d/1000).toFixed(1)+' KM',tx,ty,14,col);
      const closure=Math.round((p.vel.dot(U)-e.vel.dot(U))/Math.max(1,d));
      text('VC '+(closure>0?'+':'')+closure+' M/S',tx,ty+18,12,ice);
    }
  }
  g.shadowBlur=0;
}
