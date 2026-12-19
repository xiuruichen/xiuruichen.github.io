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
    color:0x16334c, emissive:0x071b29, shininess:42, specular:0xd5f2ff,
    side:THREE.DoubleSide,
  });
  glass.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float fresnel = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
      outgoingLight += vec3(.18, .4, .59) * (fresnel + .21 * max(normal.y, 0.0));
      #include <opaque_fragment>`);
  };
  // Paint directly in airframe UV space, so markings follow wing sweep,
  // dihedral and control surfaces without floating geometry or depth fights.
  function paint(geo, nation, markingZ) {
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
      x.strokeStyle='#a8b2be'; x.lineWidth=1.5;
      for (const d of [-6,0,132]) {
        x.beginPath(); x.moveTo(65,-125+d); x.lineTo(445,135+d); x.lineTo(445,270+d); x.stroke();
      }
      x.strokeRect(38,65,38,200); x.strokeRect(38,273,38,42);
      x.fillStyle='#bac6ce'; x.fillRect(470,-30,8,330); x.fillRect(483,-30,4,330);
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
    const map = new THREE.CanvasTexture(c); map.flipY=false; map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=4;
    return new THREE.MeshPhongMaterial({map,vertexColors:true,shininess:28,specular:0x535d68,side:THREE.DoubleSide});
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
    const airframe=new THREE.Mesh(body,paint(body,nation,mz)); airframe.name='airframe';
    const glazing=new THREE.Mesh(canopy,glass); glazing.name='canopy';
    group.add(airframe,glazing,silhouette(body,canopy));
    const plume=new THREE.Group(); plume.position.set(0,y,z); plume.name='burners'; plume.visible=false;
    for (const cx of dx?[-dx,dx]:[0]) {
      const verts=[],uv=[],idx=[];
      for(let j=0;j<=36;j++){
        const t=j/36, radius=r*(1-.76*t+.045*Math.cos(t*25.13));
        for(let a=0;a<=12;a++){
          const theta=a*Math.PI/6;
          verts.push(cx+radius*Math.cos(theta),radius*Math.sin(theta),t*4.2-.14);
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
      core.translate(cx,0,.03);
      plume.add(new THREE.Mesh(core,new THREE.MeshBasicMaterial({color:0xffe3ae,side:THREE.DoubleSide})));
    }
    group.add(plume);
    const eye=canopy.boundingBox.getCenter(new THREE.Vector3());
    eye.y=canopy.boundingBox.max.y-.18;
    group.userData={baked:true,eye:eye.toArray()};
    return group;
  }
  async function preload(onLoad) {
    await Promise.allSettled(IDS.map(async id=>{
      try {
        const res=await fetch(basePath+id+'.baked.glb?v=glass2');
        if(!res.ok) throw Error('HTTP '+res.status);
        cache.set(id,parse(await res.arrayBuffer(),id));
        onLoad(id);
      } catch(err) { console.warn('[jets]',id,err); }
    }));
  }
  function build(id) {
    const g=cache.get(id)?.clone();
    if(!g) return null;
    g.userData.ab=g.getObjectByName('burners');
    g.userData.farMesh=g.getObjectByName('distant');
    g.userData.bodyMesh=g.getObjectByName('airframe');
    g.userData.glassMesh=g.getObjectByName('canopy');
    return g;
  }
  return {IDS,preload,build,tick:t=>exhaust.uniforms.clock.value=t,has:id=>cache.has(id)};
}
