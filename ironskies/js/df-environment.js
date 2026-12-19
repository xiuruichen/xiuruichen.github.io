// A shared periodic weather field supplies the high cloud layer, water
// normals and ground variations. Build its mip chain once per session.
let field;
function weather(T){
  if(field)return field;
  const n=512,size=n*n,tex=new Uint8Array(size*4);
  let seed=1327;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  const grid=Float32Array.from({length:size},random);
  const smooth=t=>t*t*(3-2*t);
  function sample(x,y,m){
    const u=x|0,v=y|0,a=smooth(x-u),b=smooth(y-v),i=u&(m-1),j=(u+1)&(m-1);
    const L=(v&(m-1))*m,H=((v+1)&(m-1))*m;
    return (grid[L+i]*(1-a)+grid[L+j]*a)*(1-b)+(grid[H+i]*(1-a)+grid[H+j]*a)*b;
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=(y*n+x)*4;
    let a=0,b=0;
    for(let m=8,w=.47;m<=512;m*=2,w*=.54){
      a+=w*sample(x*m/n,y*m/n,m);
      b+=w*sample((n-y)*m/n+3.67,x*m/n+5.3,m);
    }
    tex[i]=Math.min(255,a*255);tex[i+1]=Math.min(255,b*255);
    tex[i+2]=255*sample(x*.25,y*.25,128);tex[i+3]=random()*255;
  }
  field=new T.DataTexture(tex,n,n);
  field.wrapS=field.wrapT=T.RepeatWrapping;field.magFilter=T.LinearFilter;
  field.minFilter=T.LinearMipmapLinearFilter;field.generateMipmaps=true;field.needsUpdate=true;
  return field;
}
export function environment(T,scene,map){
  const uniforms={
    flash:{value:0},cover:{value:0},extinction:{value:.000042},isles:{value:map.islands.map(o=>new T.Vector4(o.x,o.z,o.w*.5,o.d*.5))},
    skyTop:{value:new T.Color(map.sky.top)},haze:{value:new T.Color(map.sky.horizon)},
    lightDir:{value:new T.Vector3(...map.sky.sunDir).normalize()},sunlight:{value:new T.Color(map.sky.sunCol)},
    seaTint:{value:new T.Color(map.sea[0])},cloudBase:{value:map.name.includes('DESERT')?.62:.535},
    field:{value:weather(T)},seconds:{value:0}
  };
  const shared=`
    varying vec3 pos;
    uniform vec3 skyTop,haze,lightDir,sunlight,seaTint;
    uniform float seconds,cloudBase,cover,extinction,flash;
    uniform sampler2D field;
    uniform vec4 isles[4];
    vec3 skyColor(vec3 v){
      float sun=max(0.,dot(v,lightDir));
      float altitude=clamp(v.y,0.,1.);
      vec3 col=mix(haze,skyTop*.61,1.-exp(-altitude*4.3));
      col+=sunlight*(.15*pow(sun,8.)+.36*pow(sun,120.)+.95*pow(sun,1600.)+3.*smoothstep(.99989,.99996,sun));
      return col;
    }
  `;
  const end=`
    gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
  const sky=new T.Mesh(new T.SphereGeometry(40000,32,18),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms,
    vertexShader:`varying vec3 pos;void main(){pos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:shared+`
    float density(vec2 uv){
      vec4 a=texture2D(field,uv);
      vec4 b=texture2D(field,uv*3.04+vec2(a.g*.055,0.));
      return a.r*.73+a.g*.12+b.g*.16+(b.b-.5)*.042;
    }
    void main(){
      vec3 v=normalize(pos),col=skyColor(v);
      if(v.y>0.){
        vec2 uv=(cameraPosition.xz+v.xz*(max(300.,6450.-cameraPosition.y)/(v.y+.016)))/58000.;
        uv.x+=seconds*.00046;
        float p=density(uv);
        float cloud=smoothstep(cloudBase-.06,cloudBase+.075,p)*smoothstep(.012,.19,v.y);
        float shade=density(uv+lightDir.xz*.009);
        float edge=clamp(.64+4.8*(p-shade)-1.35*(p-.5),0.,1.);
        vec3 lit=mix(vec3(.245,.321,.43),vec3(1.,.99,.96),edge);
        lit*=1.-cover*.83;
        lit+=vec3(.23,.28,.37)*flash;
        lit+=sunlight*.22*pow(max(0.,dot(v,lightDir)),10.);
        col=mix(col,lit,cloud*.94);
        col=mix(col,haze,cover*.68*(1.-smoothstep(.0,.32,v.y)));
      }
    `+end
  }));
  sky.frustumCulled=false;sky.renderOrder=4;scene.add(sky);
  const ocean=new T.PlaneGeometry(96000,96000);ocean.rotateX(-Math.PI/2);
  const sea=new T.Mesh(ocean,new T.ShaderMaterial({
    uniforms,
    vertexShader:`varying vec3 pos;void main(){pos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:shared+`
      void main(){
        vec3 view=normalize(cameraPosition-pos);
        vec2 p=pos.xz,t=seconds*vec2(.006,-.003);
        vec2 waves=texture2D(field,p*vec2(.001,.0031)+t).rg-.5;
        waves+=.51*(texture2D(field,p.yx*vec2(.009,.004)-t*1.7).gr-.5);
        waves+=.82*(texture2D(field,p*vec2(.00024,.00063)+t*.21).rg-.5);
        vec3 n=normalize(vec3(waves.x*(.42+cover*.47),1.,waves.y*(.48+cover*.51)));
        float facing=clamp(dot(n,view),0.,1.);
        vec3 reflection=reflect(-view,n);
        float sun=max(dot(reflection,lightDir),0.);
        float path=length(cameraPosition-pos);
        vec2 broad=texture2D(field,p*.000069+t*.04).rg;
        vec3 deep=seaTint*(.49+.63*broad.y+.41*waves.x);
        vec3 col=mix(deep,skyColor(reflection)*.56,.045+.52*pow(1.-facing,4.));
        float coast=3.;
        for(int i=0;i<4;i++){
          vec4 a=isles[i];
          vec2 delta=(p-a.xy)/a.zw;
          coast=min(coast,dot(delta,delta));
        }
        coast=sqrt(coast)+.09*(broad.g-.5)+.038*waves.x;
        col=mix(col,vec3(.037,.31,.36)*(.62+.65*broad.g),.71*(1.-smoothstep(.92,1.38,coast)));
        col+=vec3(.35,.45,.42)*(1.-smoothstep(.01,.066,abs(coast-1.03)))*smoothstep(.36,.74,broad.g);
        col+=sunlight*(pow(sun,240.)*.62+pow(sun,1500.)*1.8);
        col+=vec3(.28,.38,.42)*smoothstep(.48,.71,waves.y+waves.x*.36);
        col*=.86+.14*smoothstep(.42,.65,broad.x);
        col=mix(col,haze,1.-exp(-extinction*path));
      `+end
  }));
  scene.add(sea);
  return {sky,sea,clock:uniforms.seconds};
}
export function groundMaterials(T,materials) {
  for(const mat of materials){
    mat.flatShading=false;
    mat.onBeforeCompile=shader=>{
      shader.uniforms.field={value:weather(T)};
      shader.vertexShader='varying vec3 terrain;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n terrain=(modelMatrix*vec4(position,1.)).xyz;');
      shader.fragmentShader='varying vec3 terrain;uniform sampler2D field;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 coord=terrain.xz+terrain.y*vec2(.61,-.87);
        vec2 a=texture2D(field,coord*.00076).rg;
        vec2 b=texture2D(field,coord*.006).rg;
        diffuseColor.rgb*=.35+.87*a.r+.54*b.g;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.18,.16),.25*smoothstep(.42,.73,a.g));
      `);
    };
  }
}

export function cloudBanks(T,matrices){
  const geo=new T.PlaneGeometry(2,2);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{cover:{value:0},field:{value:weather(T)}},
    vertexShader:`
      varying vec2 tc;varying float dist;
      void main(){
        vec4 c=instanceMatrix[3];
        vec3 v=normalize(cameraPosition-c.xyz);
        vec3 right=cross(vec3(0.,1.,0.),v);
        right/=max(length(right),.00001);
        vec3 up=cross(v,right);
        vec3 p=c.xyz+right*position.x*length(instanceMatrix[0].xyz)*2.15+up*position.y*length(instanceMatrix[1].xyz)*2.5;
        tc=position.xy;
        dist=length(cameraPosition-c.xyz);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      uniform float cover;uniform sampler2D field;
      varying vec2 tc;varying float dist;
      void main(){
        vec2 a=texture2D(field,tc*.38+.5).rg;
        float d=length(tc*vec2(.92,1.14))+.43*(a.x-.5)+.19*(a.y-.5);
        float alpha=(1.-smoothstep(.42,.84,d))*.61*smoothstep(70.,600.,dist);
        vec3 lit=mix(vec3(.27,.35,.43),vec3(.99,.985,.96),smoothstep(-.56,.4,tc.y+.65*(a.g-.5)));
        gl_FragColor=vec4(lit*(1.-cover*.78),alpha);
        #include <colorspace_fragment>
      }
    `
  });
  const clouds=new T.InstancedMesh(geo,material,matrices.length);
  matrices.forEach((m,i)=>clouds.setMatrixAt(i,m));clouds.frustumCulled=false;return clouds;
}
// Wind-cut coastline with a scalloped cliff face, slumping rear slope and crest.
export function ridge(T,mat,x,z,w,h,d,random){
  const points=[],indices=[],n=34;
  for(let i=0;i<=n;i++){
    const y=h*(.78+.12*Math.sin(i*.63)+random()*.11),off=d*(random()-.5)*.12;
    for(const [r,v] of [[-.51,0],[-.43,.56],[-.28,.93],[-.11,1],[.16,.94],[.37,.48],[.55,0]]){
      points.push(x+w*(i/n-.5),v*y-3,z+d*r+off);
      const j=points.length/3-1;
      if(i && j%7)indices.push(j-8,j-7,j,j-8,j,j-1);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));geo.setIndex(indices);geo.computeVertexNormals();
  return new T.Mesh(geo,mat);
}


// Each island uses a sampled height field for both rendering and collision.
export function island(T,material,mats,o,seed) {
  const n=40, side=n+1, height=new Float32Array(side*side);
  const geo=new T.PlaneGeometry(o.w*1.2,o.d*1.2,n,n);
  geo.rotateX(-Math.PI/2);
  const points=geo.attributes.position,colors=[];
  const tmp=new T.Color(),s=Math.sin,c=Math.cos;
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    const x=(i/n-.5)*2.4,z=(j/n-.5)*2.4,r=Math.hypot(x,z);
    const phase=seed+4*x-3*z;
    const noise=.45*s(x*10+seed)*c(z*13)+.22*c(25*z+seed)*s(23*x)+.13*s(52*x-49*z+seed);
    const radius=1.01+.056*s(phase)+.11*noise;
    const w=Math.max(0,1-r/radius);
    const elev=(w**.95)*(1.18+.15*c(phase)+.29*noise)+w*.25*s(x*17+z*6);
    const y=r>radius?-6-(r-radius)*130:Math.max(2,elev*o.h+3);
    const ix=j*side+i;height[ix]=y;points.setY(ix,y);
    tmp.copy(mats.grass.color).lerp(mats.rock.color,Math.min(1,Math.max(0,(noise+.05)*1.62)));
    tmp.lerp(mats.sand.color,Math.min(1,Math.max(0,1-y/21)));
    tmp.multiplyScalar(.78+.33*noise+.24*w);colors.push(tmp.r,tmp.g,tmp.b);
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
  function at(x,z){
    const u=(x/(o.w*1.2)+.5)*n,v=(z/(o.d*1.2)+.5)*n;
    if(u<0||v<0||u>=n||v>=n)return 0;
    const a=Math.floor(u),b=Math.floor(v),i=b*side+a,dx=u-a,dz=v-b;
    return dx+dz<=1 ? height[i]*(1-dx-dz)+height[i+1]*dx+height[i+side]*dz :
      height[i+side+1]*(dx+dz-1)+height[i+1]*(1-dz)+height[i+side]*(1-dx);
  }
  return {mesh:new T.Mesh(geo,material),at};
}
