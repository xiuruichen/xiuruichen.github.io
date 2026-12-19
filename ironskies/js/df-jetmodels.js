/* The two meshes in each local GLB share one transform. The glass is the
 * original aircraft glazing, including its actual rim, never a proxy. */
export function createJetModels(THREE, basePath = './models/jets/') {
  // country, exhaust centre x/y/z, exhaust radius, wing marking z (fraction of length)
  const mounts = {
    f22a: ['us',1.02,-1.07,9.46,.42,.115],
    f35a: ['us',0,-.83,7.85,.55,.084],
    f35b: ['uk',0,-.83,7.85,.55,.084],
    f35a_jp: ['jp',0,-.83,7.85,.55,.084],
    fa18e: ['us',.86,-1.06,9.16,.43,.095],
    eft_de: ['de',.58,-1.63,7.98,.39,.17],
    eft_uk: ['uk',.58,-1.63,7.98,.39,.17],
    tornado_ecr: ['de',.59,-1.1,7.04,.48,.06],
    su57: ['su',1.42,-.09,8.67,.47,.12],
    su35s: ['su',1.18,-1.58,10.21,.55,.105],
    f15j: ['jp',1.04,-1.43,9.72,.51,.115],
    f2a: ['jp',0,-.91,7.76,.49,.11],
    rafale_c: ['fr',.61,-1.58,7.64,.39,.17],
    j20: ['cn',1.17,-.27,8.24,.52,.135],
    gripen_e: ['se',0,-1.31,7.6,.45,.155],
  };
  const IDS = Object.keys(mounts), cache = new Map();
  const glass = new THREE.MeshPhongMaterial({
    color:0x101722, emissive:0x030910, shininess:88, specular:0xd5f2ff,
    side:THREE.DoubleSide,
  });
  glass.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float fresnel = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
      vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      vec3 sky=mix(vec3(.028,.043,.058),vec3(.18,.29,.42),smoothstep(-.12,.11,ray.y));
      sky+=vec3(.27,.24,.16)*exp(-abs(ray.y)*9.);
      outgoingLight=outgoingLight*.47+sky*(.25+fresnel*.66)+vec3(.16,.095,.025)*fresnel;
      #include <opaque_fragment>`);
  };
  // Paint directly in airframe UV space, so markings follow wing sweep,
  // dihedral and control surfaces without floating geometry or depth fights.
  // A shared, seeded grain tile at three scales for paint, grime and streaks.
  const grain=document.createElement('canvas');grain.width=grain.height=256;
  const gc=grain.getContext('2d'),pixels=gc.createImageData(256,256);
  let seed=173;
  for(let i=0;i<pixels.data.length;i+=4){
    seed=Math.imul(seed,1664525)+1013904223|0;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=seed>>>24;pixels.data[i+3]=255;
  }
  gc.putImageData(pixels,0,0);
  function paint(geo, nation, markingZ,id) {
    const c = document.createElement('canvas'); c.width = c.height = 1024;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0,0,1024,1024);
    x.translate(512,512);
    const size = geo.boundingBox.getSize(new THREE.Vector3());
    const uv = new Float32Array(geo.attributes.position.count*2);
    const p = geo.attributes.position;
    for (let i=0;i<p.count;i++) {
      uv[i*2] = .5 + p.getX(i)/size.x; uv[i*2+1] = .5 + p.getZ(i)/size.z;
    }
    geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    const disk = (r,color) => { x.fillStyle=color; x.beginPath(); x.arc(0,0,r,0,Math.PI*2); x.fill(); };
    const star = (r,color) => {
      x.beginPath();
      for(let i=0;i<10;i++) {
        const a=i*Math.PI/5, s=r*(i % 2 ? .43 : 1);
        x.lineTo(Math.sin(a)*s,-Math.cos(a)*s);
      }
      x.closePath(); x.fillStyle=color; x.fill();
    };
    for(const sign of [-1,1]) {
      x.save(); x.scale(sign,1);
      // Follow the actual leading and trailing edges, including delta wings.
      const edge=new Array(513).fill(null);
      for(let i=0;i<p.count;i+=3){
        for(let k=0;k<3;k++){
          const j=i+k,l=i+(k+1)%3;
          const a=sign*p.getX(j)*1024/size.x,b=sign*p.getX(l)*1024/size.x;
          if(b<=a)continue;
          for(let u=Math.max(0,Math.ceil(a));u<=Math.min(512,b);u++){
            const v=(p.getZ(j)+(p.getZ(l)-p.getZ(j))*(u-a)/(b-a))*1024/size.z;
            if(v>323 && u<325)continue;
            const r=edge[u] ||= [v,v];r[0]=Math.min(v,r[0]);r[1]=Math.max(v,r[1]);
          }
        }
      }
      const trace=(a,b,t,back=false)=>{
        for(let j=a;j<=b;j+=2){
          const u=back?b+a-j:j,r=edge[u];if(r)x.lineTo(u,r[0]+(r[1]-r[0])*t);
        }
      };
      x.lineJoin='round';
      for(const [from,to] of [[144,224],[224,316],[316,408],[408,512]]){
        for(const [start,end] of [[0,.1],[.1,.54],[.54,.78],[.78,1]]){
          x.beginPath();trace(from,to,start);trace(from,to,end,true);x.closePath();
          x.fillStyle=start===0?'#faf9f4':start===.78?'#b7bdc4':((from+Math.floor(start*20))%3?'#e4e7e9':'#cfd5db');
          x.fill();x.strokeStyle='#6e7783';x.lineWidth=start===.78?2:1.2;x.stroke();
          x.setLineDash([1.7,7]);x.translate(0,3);x.strokeStyle='#60656c';x.lineWidth=1.7;x.stroke();
          x.translate(0,-3);x.setLineDash([]);
        }
      }
      const duct=Math.max(24,mounts[id][1]*1024/size.x);
      const stripe=x.createLinearGradient(0,0,duct+61,0);
      for(const [u,c] of [[0,'#68717c'],[.3,'#b6c0cc'],[.63,'#ffffff'],[.92,'#8a94a0'],[1,'#e5e6ea']])stripe.addColorStop(u,c);
      x.fillStyle=stripe;x.fillRect(0,-35,duct+61,536);
      for(let i=0;i<6;i++){
        const z=-38+i*72;
        x.beginPath();x.moveTo(0,z);x.lineTo(duct+18,z);x.lineTo(duct+50,z+13);
        x.strokeStyle='#59626d';x.lineWidth=1.4;x.stroke();
        x.fillStyle='#34404a';for(let j=3;j<duct+15;j+=8)x.fillRect(j,z+3,2,2);
      }
      for(const z of [-132,63,288]){
        x.strokeStyle='#545d63';x.lineWidth=1.6;x.strokeRect(duct+11,z,28,55);
        for(let j=0;j<9;j++){
          x.fillStyle='#414b56';x.fillRect(duct+15,z+5+j*5,20,3);
          x.fillStyle='#fff';x.fillRect(duct+15,z+8+j*5,20,1);
        }
      }
      x.fillStyle='#737d83';x.fillRect(465,80,7,174);
      // Recessed      // Hinge lines and anti-erosion strips on aft control surfaces.
      if(['f22a','f35a','f35b','f35a_jp','fa18e','su57','su35s','j20','f15j','f2a'].includes(id)){
        x.beginPath();x.moveTo(138,350);x.lineTo(346,418);x.lineTo(346,505);x.lineTo(138,477);x.closePath();
        x.fillStyle='#bec7cd';x.fill();x.strokeStyle='#656b70';x.lineWidth=2.2;x.stroke();
        x.beginPath();x.moveTo(235,327);x.lineTo(228,480);x.stroke();
        x.fillStyle='#68727e';for(let j=350;j<480;j+=8)x.fillRect(239,j,2,2);
      }
      // Recessed panel seams, turbine access panels and heat-stained nozzle petals.
      x.save();
      x.strokeStyle='#adb5c0';x.lineWidth=1.2;
      for (const z of [-308,-194,-88,36,164,328,393]) {
        x.beginPath();x.moveTo(0,z);x.lineTo(63,z);
        x.lineTo(122,z+35);x.stroke();
      }
      x.beginPath();x.moveTo(22,-365);x.lineTo(56,-202);x.lineTo(113,-105);
      x.lineTo(126,311);x.lineTo(94,395);x.stroke();
      for (let j=0;j<7;j++){
        x.fillStyle=j%2?'#bbc0c8':'#d1d6db';
        x.fillRect(84,78+j*6,23,3);
      }
      for (const z of [211,277,341]){
        x.strokeRect(20,z,34,47); x.fillStyle='#abb3bc';
        for(let j=0;j<5;j++) x.fillRect(24,z+5+j*8,2,2);
      }
      const tint=x.createLinearGradient(0,360,0,510);
      tint.addColorStop(0,'#ffffff00');tint.addColorStop(.72,'#958d85a8');tint.addColorStop(1,'#4a4a52d5');
      x.fillStyle=tint;x.fillRect(0,360,114,152);
      for(let j=3;j<112;j+=10){
        x.fillStyle='#47495670';x.fillRect(j,436,2,76);
      }
      x.restore();
      x.globalAlpha=.63;
      x.translate(302,markingZ*1024); x.scale(1,size.x/size.z);
      if (nation==='us') {
        x.fillStyle='#525e70'; x.fillRect(-66,-13,132,26);
        x.fillStyle='#c9d5e2'; x.fillRect(-62,-8,124,16);
        disk(35,'#49586a'); star(31,'white');
      } else if(nation==='su'||nation==='cn') {
        star(46,'#eae8ce'); star(38,'#c63a33');
        if(nation==='cn') star(19,'#ffdd67');
      } else if(nation==='de') {
        for(let i=0;i<4;i++) {
          x.rotate(Math.PI/2); x.fillStyle='#353945'; x.fillRect(-10,-35,20,36);
        }
      } else {
        const colors = {uk:['#244694','white','#ef303a'],jp:['white','#ef2435','#ef2435'],
          fr:['#d52d37','white','#093986'],se:['#ffd446','#135aa8','#ffd446']}[nation];
        [39,30,17].forEach((r,i)=>disk(r,colors[i]));
      }
      x.restore();
    }
    // Top projection for lifting surfaces, separate atlas strip for the
    // angled faces of the vertical stabilizers.
    const atlas=document.createElement('canvas');atlas.width=1024;atlas.height=1280;
    const a=atlas.getContext('2d');a.drawImage(c,0,0);
    a.fillStyle='#edf1f2';a.fillRect(0,1024,1024,256);
    a.save();a.translate(0,1024);
    a.strokeStyle='#b5bdc6';a.lineWidth=2;
    for(const v of [72,185,215]){
      a.beginPath();a.moveTo(0,v);a.lineTo(1024,v);a.stroke();
    }
    for(const u of [336,529,720]){
      a.beginPath();a.moveTo(u,0);a.lineTo(u+125,256);a.stroke();
    }
    a.fillStyle='#475261';a.fillRect(0,18,1024,29);
    a.fillStyle='#c4c8c8';a.fillRect(0,51,1024,4);
    for(let u=15;u<1024;u+=9)for(const v of [68,181,211])a.fillRect(u,v,2,2);
    a.fillStyle='#475261';
    a.fillRect(0,27,1024,11);a.fillRect(0,43,1024,4);
    a.font='bold 53px monospace';a.fillText(nation.toUpperCase(),474,131);
    a.font='bold 26px monospace';a.fillText(String(207+IDS.indexOf(id)*17),491,167);
    a.fillStyle='#ffedb6';a.fillRect(568,196,84,7);a.restore();
    a.save();
    a.globalCompositeOperation='multiply';
    for(const [w,h,alpha] of [[256,256,.17],[1024,1280,.14],[512,4096,.10]]){
      a.globalAlpha=alpha;
      for(let u=0;u<1024;u+=w)for(let v=0;v<1280;v+=h)a.drawImage(grain,u,v,w,h);
    }
    a.restore();
    const normal=geo.attributes.normal;
    for(let i=0;i<p.count;i+=3){
      const h=(p.getY(i)+p.getY(i+1)+p.getY(i+2))/3;
      const tail=h>geo.boundingBox.max.y-size.y*.62 && p.getZ(i)>size.z*.085 && Math.abs(normal.getX(i))>.53;
      for(let j=i;j<i+3;j++){
        if(tail){
          uv[j*2]=Math.max(.01,Math.min(.99,p.getZ(j)/size.z*1.95-.16));
          uv[j*2+1]=.8+.196*Math.min(1,(geo.boundingBox.max.y-p.getY(j))/(size.y*.69));
        }else uv[j*2+1]=Math.max(0,Math.min(.799,uv[j*2+1]*.8));
      }
    }
    const map = new THREE.CanvasTexture(atlas); map.flipY=false; map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=4;
    const material=new THREE.MeshPhongMaterial({map,bumpMap:map,bumpScale:.009,
      vertexColors:true,shininess:14,specular:0x282a2d,side:THREE.DoubleSide});
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
        outgoingLight=outgoingLight*1.48+vec3(.065,.083,.105)*rim*diffuseColor.g*3.;
        #include <opaque_fragment>`);
    };
    return material;
  }

  // Cluster vertices in model space once per airframe. The small mesh
  // keeps the particular wing planform and tail even on distant contacts.
  const distantPaint = new THREE.MeshLambertMaterial({color:0x667684,side:THREE.DoubleSide,flatShading:true});
  function silhouette(body,canopy) {
    const bins=new Map(), xyz=[], count=[], idx=[], face=new Set();
    for (const geo of [body,canopy]) {
      const p=geo.attributes.position.array;
      const vertex=i=>{
        const x=p[i], y=p[i+1], z=p[i+2];
        const key=Math.round(x*1.2)*65536+Math.round(y*2)*256+Math.round(z*1.2);
        let v=bins.get(key);
        if (v==null) {
          v=count.length; bins.set(key,v);
          xyz.push(0,0,0);count.push(0);
        }
        count[v]++; xyz[3*v]+=x; xyz[3*v+1]+=y; xyz[3*v+2]+=z;
        return v;
      };
      for(let i=0;i<p.length;i+=9) {
        const a=vertex(i),b=vertex(i+3),c=vertex(i+6);
        if(a===b || b===c || a===c) continue;
        const lo=Math.min(a,b,c), hi=Math.max(a,b,c);
        const k=lo*16777216+(a+b+c-lo-hi)*4096+hi;
        if(!face.has(k)) {idx.push(a,b,c);face.add(k);}
      }
    }
    for (let i=0;i<xyz.length;i++) xyz[i]/=count[Math.floor(i/3)];
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,distantPaint);
    mesh.name='distant';mesh.visible=false;
    return mesh;
  }
  // Shared exhaust shader. The local axial coordinate drives the shock
  // cells so they stretch with nozzle power without any texture uploads.
  const exhaust=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
    uniforms:{clock:{value:0}},
    vertexShader:`
      varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      varying vec2 st;
      uniform float clock;
      void main(){
        float z=st.y;
        float phase=z*25.-clock*3.;
        float flicker=.92+.08*sin(clock*81.+z*26.+sin(st.x*31.4));
        float bands=pow(max(0.,cos(phase)),3.);
        vec3 flame=mix(vec3(.29,.39,1.),vec3(1.,.34,.075),smoothstep(.03,.6,z));
        flame+=vec3(.3,.22,.17)*bands;
        gl_FragColor=vec4(flame,.48*(1.-smoothstep(.21,1.,z))*flicker);
      }
    `
  });
  // Metal nozzle petals, inner burner rings and turbine vanes form one
  // indexed mesh per aircraft. Keep them out of the distant silhouette.
  const metal=new THREE.MeshPhongMaterial({vertexColors:true,shininess:43,specular:0x8894a2,side:THREE.DoubleSide});
  function hardware(dx,y,z,r,flat) {
    const v=[],indices=[],colors=[];
    function point(cx,i,radius,offset,tone) {
      const a=i*Math.PI/18;
      const X=Math.cos(a),Y=Math.sin(a);
      const squash=k=>flat?Math.sign(k)*Math.pow(Math.abs(k),.43):k;
      v.push(cx+r*radius*squash(X)*(flat?1.35:1),y+r*radius*squash(Y)*(flat?.69:1),z+offset);
      colors.push(tone*.93,tone,tone*1.07);
    }
    for(const cx of dx?[-dx,dx]:[0]){
      for(const [ra,za,rb,zb,c] of [[1.17,-.56,1.09,.16,.12],[1.09,.16,.99,.19,.22],[.99,.19,.86,.04,.045],[.86,.04,.78,.07,.13],[.78,.07,.32,.055,.027],[.32,.055,.24,.10,.19],[.24,.1,0,.12,.055]]){
        for(let i=0;i<36;i++){
          const j=v.length/3,tone=c*(i%2?.60:1.16);
          point(cx,i,ra,za,tone);point(cx,i+1,ra,za,tone);
          point(cx,i,rb,zb,tone);point(cx,i+1,rb,zb,tone);
          indices.push(j,j+1,j+2,j+1,j+2,j+3);
        }
      }
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(v,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.setIndex(indices);geo.computeVertexNormals();
    const detail=new THREE.Mesh(geo,metal);detail.name='nozzles';return detail;
  }
  function parse(buf,id) {
    const dv=new DataView(buf), n=dv.getUint32(12,true);
    const data=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,n)));
    function geometry(name) {
      const geo=new THREE.BufferGeometry();
      const attrs=data.meshes.find(m=>m.name===name).primitives[0].attributes;
      for (const [attr,index] of Object.entries(attrs)) {
        const a=data.accessors[index], v=data.bufferViews[a.bufferView];
        if(a.componentType!==5126||a.type!=='VEC3') throw Error('Rebuild aircraft assets');
        geo.setAttribute(attr==='COLOR_0'?'color':attr.toLowerCase(),
          new THREE.BufferAttribute(new Float32Array(buf,28+n+(v.byteOffset||0),a.count*3),3));
      }
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      return geo;
    }
    const body=geometry('airframe'), canopy=geometry('canopy');
    const [nation,dx,y,z,r,mz]=mounts[id];
    const group=new THREE.Group();
    const airframe=new THREE.Mesh(body,paint(body,nation,mz,id)); airframe.name='airframe';
    const glazing=new THREE.Mesh(canopy,glass); glazing.name='canopy';
    const flat=id==='f22a';
    const fittings=new THREE.Group();fittings.name='fittings';
    fittings.add(hardware(dx,y,z,r,flat));
    const points=body.attributes.position;
    const tips=[];
    for(const side of [-1,1]){
      let index=0;
      for(let j=1;j<points.count;j++)if(side*points.getX(j)>side*points.getX(index))index=j;
      const tip=new THREE.Vector3().fromBufferAttribute(points,index);
      tips.push(tip.toArray());
      const lamp=new THREE.Mesh(new THREE.SphereGeometry(.047,8,6),new THREE.MeshBasicMaterial({color:side<0?0xff392c:0x44ffa0}));
      lamp.position.copy(tip);lamp.scale.z=2.3;fittings.add(lamp);
    }
    group.add(airframe,glazing,fittings,silhouette(body,canopy));
    const plume=new THREE.Group(); plume.position.set(0,y,z); plume.name='burners'; plume.visible=false;
    for (const cx of dx?[-dx,dx]:[0]) {
      const verts=[],uv=[],idx=[];
      for(let j=0;j<=36;j++){
        const t=j/36, radius=r*(1-.76*t+.045*Math.cos(t*25.13));
        for(let a=0;a<=12;a++){
          const theta=a*Math.PI/6;
          const sx=flat?1.27-.27*t:1,sy=flat?.65+.35*t:1;
          verts.push(cx+sx*radius*Math.cos(theta),sy*radius*Math.sin(theta),t*4.15+.02);
          uv.push(a/12,t);
          const i=j*13+a;
          if(j && a)idx.push(i-14,i-13,i,i-14,i,i-1);
        }
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
      geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);
      plume.add(new THREE.Mesh(geo,exhaust));
      const core=new THREE.CircleGeometry(r*.88,18);
      if(flat)core.scale(1.23,.64,1);
      core.translate(cx,0,.135);
      plume.add(new THREE.Mesh(core,new THREE.MeshBasicMaterial({color:0xffe3ae,side:THREE.DoubleSide})));
    }
    group.add(plume);
    const eye=canopy.boundingBox.getCenter(new THREE.Vector3());
    eye.y=canopy.boundingBox.max.y-.18;
    group.userData={baked:true,eye:eye.toArray(),tips};
    return group;
  }
  async function preload(onLoad) {
    await Promise.allSettled(IDS.map(async id=>{
      try {
        const res=await fetch(basePath+id+'.baked.glb?v=storm2');
        if(!res.ok) throw Error('HTTP '+res.status);
        cache.set(id,parse(await res.arrayBuffer(),id));
        onLoad(id);
      } catch(err) { console.warn('[jets]',id,err); }
    }));
  }
  function build(id) {
    const g=cache.get(id)?.clone();
    if(!g) return null;
    g.userData.fittings=g.getObjectByName('fittings');
    g.userData.ab=g.getObjectByName('burners');
    g.userData.farMesh=g.getObjectByName('distant');
    g.userData.bodyMesh=g.getObjectByName('airframe');
    g.userData.glassMesh=g.getObjectByName('canopy');
    return g;
  }
  return {IDS,preload,build,tick:t=>exhaust.uniforms.clock.value=t,has:id=>cache.has(id)};
}
