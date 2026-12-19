// Triangle-plane clipping preserves the original UVs, smooth normals and vertex paint.
// Only damaged aircraft pay for the extra draws. Fragments share cached geometry.
export function breakup(T,scene,ground,impact){
  const cache=new WeakMap(), flying=[],axis=new T.Vector3(),normal=new T.Vector3(),offset=new T.Vector3();
  function slice(g){
    if(cache.has(g))return cache.get(g);
    const out=[[],[],[],[]], box=g.boundingBox, span=box.max.x-box.min.x;
    const cuts=[v=> -v[0]-span*.314,v=>v[0]-span*.314,
      v=>v[1]-(box.max.y-.31*(box.max.y-box.min.y))];
    const {position:p,normal:n,uv:u,color:c}=g.attributes;
    function push(bucket,poly){
      for(let k=2;k<poly.length;k++)out[bucket].push(...poly[0],...poly[k-1],...poly[k]);
    }
    for(let j=0;j<p.count;j+=3){
      let poly=[];
      for(let i=j;i<j+3;i++)poly.push([p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i),u.getX(i),u.getY(i),c.getX(i),c.getY(i),c.getZ(i)]);
      // Keep tailplanes with the fuselage, even when their tips extend past a wing cut.
      const aft=poly.every(v=>v[2]>box.max.z*.61);
      for(let k=aft?2:0;k<3 && poly.length>=3;k++){
        const f=cuts[k],inside=[],outside=[];
        for(let i=0;i<poly.length;i++){
          const a=poly[i],b=poly[(i+1)%poly.length],da=f(a),db=f(b);
          (da>0?outside:inside).push(a);
          if((da>0)!==(db>0)){
            const v=a.map((x,m)=>x+(b[m]-x)*da/(da-db));outside.push(v);inside.push(v);
          }
        }
        push(k+1,outside);poly=inside;
      }
      push(0,poly);
    }
    const pieces=out.map(data=>{
      const geom=new T.BufferGeometry(),buffer=new T.InterleavedBuffer(new Float32Array(data),11);
      for(const [key,size,start] of [['position',3,0],['normal',3,3],['uv',2,6],['color',3,8]])
        geom.setAttribute(key,new T.InterleavedBufferAttribute(buffer,size,start));
      geom.computeBoundingBox();geom.computeBoundingSphere();return geom;
    });
    cache.set(g,pieces);return pieces;
  }
  function set(e,mask,release=true){
    e.fracture=mask;
    const d=e.mesh?.userData,body=d?.bodyMesh;
    if(!body || d.fracture===mask || (!mask&&!d.fracture))return;
    const old=d.fracture||0;d.fracture=mask;
    if(!d.parts){
      d.whole=body.geometry;
      const pieces=slice(d.whole);
      d.core=pieces[0];
      d.parts=pieces.slice(1).map(geo=>{const m=new T.Mesh(geo,body.material);body.add(m);return m;});
    }
    body.geometry=mask?d.core:d.whole;
    d.parts.forEach((m,i)=>{
      const bit=1<<i;
      m.visible=!!mask && !(mask&bit);
      if(i<2)d.fittings.children[i+1].visible=!(mask&bit);
      if(!release || !(mask&bit) || (old&bit) || !m.geometry.attributes.position.count)return;
      if(flying.length>=36)scene.remove(flying.shift().group);
      const group=new T.Group(),part=new T.Mesh(m.geometry,m.material),center=m.geometry.boundingSphere.center;
      part.position.copy(center).negate();group.add(part);scene.add(group);
      group.quaternion.copy(e.quat);
      group.position.copy(center).applyQuaternion(e.quat).add(e.pos);
      const side=i===0?-1:i===1?1:0;
      const spin=new T.Vector3(1+Math.random()*3,Math.random()-.5,side*3.6+1);
      const v=new T.Vector3(side*8,i===2?9:2,4);
      if(e.omega)v.add(offset.crossVectors(e.omega,center));
      v.applyQuaternion(e.quat).add(e.vel);
      flying.push({group,v,spin,fin:i===2,age:0});
    });
  }
  function step(dt){
    for(let i=flying.length-1;i>=0;i--){
      const a=flying[i],{group,v,spin}=a,p=group.position,q=group.quaternion;
      a.age+=dt;
      const speed=v.length(),density=Math.exp(-Math.max(0,p.y)/8500);
      normal.set(+a.fin,+!a.fin,0).applyQuaternion(q);
      const across=v.dot(normal);
      v.addScaledVector(normal,-across*(1-Math.exp(-.014*density*Math.abs(across)*dt)));
      v.multiplyScalar(1/(1+.00059*density*speed*dt));v.y-=9.81*dt;
      p.addScaledVector(v,dt);
      group.rotateOnAxis(axis.copy(spin).normalize(),spin.length()*dt);
      spin.multiplyScalar(Math.exp(-dt*.061));
      if(a.age>42||ground(p.x,p.y,p.z)){
        if(a.age<=42)impact(p);
        scene.remove(group);flying.splice(i,1);
      }
    }
  }
  function clear(){for(const a of flying)scene.remove(a.group);flying.length=0;}
  return {set,step,clear,flying};
}
