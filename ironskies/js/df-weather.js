// Weather is chosen per sortie or deterministically from the shared room and heat.
const fronts=[
  // name, cloud threshold, haze, visibility, direct light, turbulence
  ['SUNNY',.642,0xcadfe6,24900,2.55,.05],
  ['CLOUDY',.45,0xb5c6cd,14800,1.43,.19],
  ['FOG',.39,0xbecacd,2850,.88,.08],
  ['RAIN',.36,0x8297a6,8400,.82,.47],
  ['THUNDERSTORM',.315,0x526578,6700,.45,1],
  ['SNOW',.41,0xd2dde3,5650,1,.27]
];
export function weatherSystem(T,scene,camera,sun,hemi,fill,glow,sfx){
  let id=0,age=0,boltTime=6,rumble=Infinity,flash=0,air=0,heart=0,load=0,wet=0;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stress=document.getElementById('stress');
  const pos=[],ends=[];
  for(let i=0;i<3200;i++){
    const x=Math.random()*88,y=Math.random()*88,z=Math.random()*88;
    pos.push(x,y,z,x,y,z);ends.push(0,1);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('tip',new T.Float32BufferAttribute(ends,1));
  const u={drift:{value:new T.Vector3()},trail:{value:new T.Vector3()},snow:{value:0},opacity:{value:0}};
  const drops=new T.LineSegments(geo,new T.ShaderMaterial({
    uniforms:u,transparent:true,depthWrite:false,
    vertexShader:`attribute float tip;uniform vec3 drift,trail;uniform float snow,opacity;varying float fade;
      void main(){
        vec3 p=mod(position+drift-cameraPosition+44.,88.)-44.;
        float d=length(p);
        fade=(1.-smoothstep(19.,44.,d))*smoothstep(1.8,6.,d)*opacity*(.45+.55*tip);
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+p+tip*trail,1.);
      }`,
    fragmentShader:`varying float fade;void main(){gl_FragColor=vec4(.87,.94,1.,fade);}`
  }));
  drops.frustumCulled=false;drops.renderOrder=7;scene.add(drops);
  const lightning=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({
    color:0xe3efff,transparent:true,depthWrite:false,fog:false,blending:T.AdditiveBlending}));
  lightning.visible=drops.visible=false;scene.add(lightning);
  const pts=new T.BufferAttribute(new Float32Array(6*90),3);
  lightning.geometry.setAttribute('position',pts);lightning.frustumCulled=false;
  function strike(){
    let count=0;
    function fork(x,y,z,steps,dir){
      for(let j=0;j<steps;j++){
        pts.setXYZ(count++,x,y,z);x+=dir+Math.random()*156-78;y-=100;z+=Math.random()*140-70;
        pts.setXYZ(count++,x,y,z);
        if(!dir && j%13===4)fork(x,y,z,9,j%2?75:-75);
      }
    }
    fork(0,5100,0,52,0);pts.needsUpdate=true;
    lightning.geometry.setDrawRange(0,count);
    const a=Math.random()*1.56-.78,d=1500+Math.random()*1850;
    lightning.position.set(Math.sin(a)*d,0,-Math.cos(a)*d).applyQuaternion(camera.quaternion).add(camera.position);
    lightning.position.y=0;
    flash=1;rumble=age+d/343;boltTime=age+11+Math.random()*13;
  }
  function choose(room,heat,map){
    if(!room)return Math.floor(Math.random()*fronts.length);
    let h=2166136261;
    for(const c of room+'-'+heat)h=Math.imul(h^c.charCodeAt(0),16777619);
    return (h>>>0)%(map==='desert'?5:6);
  }
  function set(i){
    id=i;age=flash=heart=air=load=wet=0;boltTime=3+Math.random()*4;rumble=Infinity;
    stress.style.opacity='0';
  }
  const mist=new T.Color(),blue=new T.Color(0x427ebd),overcast=new T.Color(0x586675);
  // A short history in world coordinates keeps condensation on the flown path.
  const tip=new T.Vector3(),right=new T.Vector3(),bands=[];
  for(let i=0;i<2;i++){
    const g=new T.BufferGeometry(),index=[],uv=[];
    const a=new T.BufferAttribute(new Float32Array(32*6),3);
    a.setUsage(T.DynamicDrawUsage);g.setAttribute('position',a);
    for(let j=0;j<32;j++){
      const b=2*j;uv.push(-1,j/31,1,j/31);
      if(j)index.push(b-2,b-1,b,b,b-1,b+1);
    }
    g.setIndex(index);g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    const mesh=new T.Mesh(g,new T.ShaderMaterial({
      uniforms:{power:{value:0}},transparent:true,side:T.DoubleSide,depthWrite:false,
      vertexShader:`varying vec2 tc;void main(){tc=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform float power;varying vec2 tc;
        void main(){gl_FragColor=vec4(.87,.94,1.,power*(1.-tc.y)*exp(-tc.x*tc.x*4.));}`
    }));
    mesh.visible=false;mesh.frustumCulled=false;scene.add(mesh);
    bands.push({mesh,a,points:[],power:0});
  }
  function vapor(p,on,dt){
    const tips=p.mesh?.userData.tips;
    for(let i=0;i<2;i++){
      const b=bands[i],{mesh,a,points}=b;
      if(!on||!tips||(p.fracture&(1<<i))){
        points.length=0;b.power=0;mesh.visible=false;continue;
      }
      const k=Math.min(.62,Math.max(0,(Math.abs(p.gLoad)-(id===0?4.8:3.2))*.135));
      b.power+=(k-b.power)*(1-Math.exp(-dt*9));
      if(b.power<.012){mesh.visible=false;points.length=0;continue;}
      tip.fromArray(tips[i]).applyQuaternion(p.quat).add(p.pos);
      right.set(1,0,0).applyQuaternion(p.quat);
      if(points.length===0||tip.distanceToSquared(points[0])>2.25){
        const pt=points.length===32?points.pop():new T.Vector3();
        points.unshift(pt.copy(tip));
      }
      for(let j=0;j<points.length;j++){
        const pt=j?points[j]:tip,w=.11+j*.012;
        for(let n=0;n<2;n++){
          const r=n?w:-w;
          a.setXYZ(j*2+n,pt.x+right.x*r,pt.y+right.y*r,pt.z+right.z*r);
        }
      }
      a.needsUpdate=true;mesh.visible=points.length>1;
      mesh.geometry.setDrawRange(0,(points.length-1)*6);mesh.material.uniforms.power.value=b.power;
    }
  }
  function step(world,p,game,dt){
    const active=game.phase!=='brief',live=game.phase==='fly',kind=active?id:0;
    if(game.paused)return;
    age+=dt;
    const [,base,tint,range,key,gust]=fronts[kind],m=world.sky.material.uniforms;
    const rain=kind===3||kind===4,snow=kind===5,storm=kind===4;
    const ceiling=Math.max(0,Math.min(1,(5100-camera.position.y)/950));
    if(storm&&age>boltTime)strike();
    if(storm&&age>=rumble){sfx.atmos('thunder',1);rumble=Infinity;}
    flash*=Math.exp(-dt*6);
    const pulse=storm&&!reduced?flash:0;
    lightning.visible=pulse>.08;lightning.material.opacity=pulse;
    const vis=kind===2?range+Math.max(0,camera.position.y-1500)*5:range;
    mist.setHex(tint);m.haze.value.copy(mist).multiplyScalar(1+pulse*.64);
    m.skyTop.value.copy(blue).lerp(overcast,Math.min(1,gust+.14));
    m.sunlight.value.setHex(world.mapId==='fjord'?0xdfeaff:0xffdbac).multiplyScalar(key/2.3);
    m.cloudBase.value=base;m.cover.value=kind===0?0:kind===1?.28:storm?1:.64;
    m.flash.value=pulse;m.extinction.value=.96/vis;
    world.clouds.visible=kind!==2;
    world.clouds.material.uniforms.cover.value=m.cover.value;
    scene.fog.color.copy(m.haze.value);scene.fog.near=vis*.065;scene.fog.far=vis;
    sun.intensity=key+pulse*1.35;fill.intensity=.72+key*.17;hemi.intensity=1.12+pulse*.64;
    glow.position.copy(m.lightDir.value).multiplyScalar(26000).add(camera.position);
    glow.material.opacity=kind===0?1:kind===1?.3:0;
    drops.visible=(rain||snow)&&ceiling>0;
    if(drops.visible){
      geo.setDrawRange(0,game.touch?3000:6400);
      const wind=gust*18;
      u.drift.value.set(wind*age%88,-age*(snow?2:26)%88,0);
      u.trail.value.set(wind,snow?-2:-26,0).sub(p.vel).multiplyScalar(snow?.0016:.009);
      u.opacity.value=ceiling*(snow?.92:storm?.46:.32)*(reduced?.45:1);
      if(live&&rain&&age>wet){sfx.atmos('rain',ceiling*(storm?1:.62));wet=age+.39;}
    }
    vapor(p,live&&!p.dead&&game.view!=='cockpit',dt);
    if(!live)return;
    const strain=Math.max(0,Math.min(1,(Math.abs(p.gLoad)-3.8)/5.1));
    const alarm=Math.min(1,(game.threat||0)*.28+(game.incoming>1?.23:0)+game.vig*.6);
    const target=Math.min(1,strain+alarm);
    load+=(target-load)*(1-Math.exp(-dt*(target>load?4.5:1.5)));
    stress.style.opacity=(load*(reduced?.22:.68)).toFixed(2);
    if(load>.29&&age>heart){sfx.atmos('pulse',load);heart=age+.82-load*.39;}
    if(load>.46&&age>air){sfx.atmos('breath',load);air=age+2.55-load*.87;}
    if(!reduced)game.shake=Math.max(game.shake,.13*strain+.055*alarm+.055*gust);
  }
  function buffet(p,dt){
    const k=fronts[id][5]*dt;
    // Smooth spatial gust field so aircraft crossing the same patch get the same impulse.
    const x=p.pos.x*.014,z=p.pos.z*.018;
    p.vel.y+=k*(Math.sin(x+z)*3.2+Math.sin(x*.53-z*.39)*2.1);
    p.vel.x+=k*Math.cos(z*.47+x)*2.4;
    p.omega.z+=k*.28*Math.sin(x*.59+z);
  }
  return {choose,set,step,buffet,get name(){return fronts[id][0]},get id(){return id}};
}
