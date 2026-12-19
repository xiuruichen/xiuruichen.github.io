/* Iron Skies — sound, materials, sky/sea/islands world and FX pools. */
import {environment,groundMaterials,cloudBanks,ridge,island} from './df-environment.js?v=storm2';
import { mergeByMaterial } from './df-batch.js';

export function createWorldKit(THREE) {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);


const SFX = (() => {
  let ctx = null, master = null, noise = null, muted = false;
  let engOsc = null, engGain = null, engFilter = null;
  let windSrc = null, windGain = null, windFilter = null;
  let gunT = { mg: 0, cannon: 0, heavy: 0 };
  let blast,pressure,pressureGain;
  let botT = 0, bright, bed, compressor, turbine, turbineLevel, jetRumble, rumbleFilter;
  let engineMix,fxBus,mixAir=.63,mixEffects=1;
  let lastEngine=-1,lastLaunch=-1,lastFly=-1;
  function resumeAudio(){
    if(!ctx || ctx.state==='running' || ctx.state==='closed')return;
    ctx.resume().catch(()=>{});
  }
  for(const ev of ['pointerdown','keydown','touchend'])window.addEventListener(ev,resumeAudio,{capture:true,passive:true});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeAudio();});

  function ensure() {
    if (ctx) {
      resumeAudio();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch { return false; }
    master = ctx.createGain();
    master.gain.value = 0.5;
    compressor=ctx.createDynamicsCompressor();
    compressor.threshold.value=-15; compressor.knee.value=8; compressor.ratio.value=6;
    compressor.attack.value=.004;compressor.release.value=.18;
    master.connect(compressor).connect(ctx.destination);
    engineMix=ctx.createGain();engineMix.gain.value=mixAir;
    fxBus=ctx.createGain();fxBus.gain.value=mixEffects;
    bed=ctx.createGain();bed.gain.value=.65;bed.connect(engineMix).connect(master);
    fxBus.connect(master);
    bright=ctx.createBuffer(1,Math.floor(ctx.sampleRate*2),ctx.sampleRate);
    const air=bright.getChannelData(0);
    const len = Math.floor(ctx.sampleRate * 2);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      air[i]=w;
      last = (last + 0.03 * w) / 1.03;
      d[i] = last * 3.4;
    }
    return true;
  }

  function startBed() {
    if (!ensure() || engOsc) return;
    engOsc = ctx.createOscillator();
    engOsc.type = 'sawtooth';
    engOsc.frequency.value = 64;
    engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 260;
    engGain = ctx.createGain();
    engGain.gain.value = 0.0001;
    engOsc.connect(engFilter).connect(engGain).connect(bed);
    engOsc.start();

    windSrc = ctx.createBufferSource();
    windSrc.buffer = noise;
    windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 460;
    windFilter.Q.value = 0.35;
    windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windSrc.connect(windFilter).connect(windGain).connect(bed);
    windSrc.start();
    turbine=ctx.createOscillator();turbine.type='sine';
    turbineLevel=ctx.createGain();turbineLevel.gain.value=0;
    turbine.connect(turbineLevel).connect(bed);turbine.start();
    const rumble=ctx.createBufferSource();rumble.buffer=noise;rumble.loop=true;
    rumbleFilter=ctx.createBiquadFilter();rumbleFilter.type='lowpass';rumbleFilter.frequency.value=150;
    jetRumble=ctx.createGain();jetRumble.gain.value=0;
    rumble.connect(rumbleFilter).connect(jetRumble).connect(bed);rumble.start(0,.74);
    const roar=ctx.createBufferSource();roar.buffer=bright;roar.loop=true;
    const throat=ctx.createBiquadFilter();throat.type='bandpass';throat.frequency.value=210;throat.Q.value=.76;
    blast=ctx.createGain();blast.gain.value=0;
    roar.connect(throat).connect(blast).connect(bed);roar.start(0,.25);
    pressure=ctx.createOscillator();pressure.type='triangle';pressure.frequency.value=58;
    pressureGain=ctx.createGain();pressureGain.gain.value=0;
    pressure.connect(pressureGain).connect(bed);pressure.start();
  }
  function idle(){
    if(!ctx||!bed)return;
    bed.gain.setTargetAtTime(0,ctx.currentTime,.1);
    lastEngine=-1;
  }
  function duck(){
    if(!bed)return;
    bed.gain.cancelScheduledValues(ctx.currentTime);
    bed.gain.setTargetAtTime(.29,ctx.currentTime,.025);
    bed.gain.setTargetAtTime(.63,ctx.currentTime+.32,.24);
  }
  function flyby(pan,volume,missile=false){
    if(!ctx||muted||ctx.currentTime-lastFly<.35)return;
    const t=ctx.currentTime;lastFly=t;
    const src=ctx.createBufferSource(),f=ctx.createBiquadFilter(),env=ctx.createGain();
    src.buffer=bright;f.type='bandpass';f.Q.value=missile?2.1:.68;
    f.frequency.setValueAtTime(missile?3600:1070,t);
    f.frequency.exponentialRampToValueAtTime(missile?560:140,t+.8);
    env.gain.setValueAtTime(.0001,t);env.gain.exponentialRampToValueAtTime(.72*volume,t+.15);
    env.gain.exponentialRampToValueAtTime(.0001,t+1.35);
    src.connect(f).connect(env);
    if(ctx.createStereoPanner){
      const s=ctx.createStereoPanner();s.pan.setValueAtTime(pan,t);s.pan.linearRampToValueAtTime(-pan,t+.82);
      env.connect(s).connect(fxBus);
    }else env.connect(fxBus);
    src.start(t);src.stop(t+1.4);
    toneHit(t+.11,'triangle',missile?440:134,missile?123:47,.74,.16*volume);
  }
  function switchSound(type){
    if(!ctx||muted)return;
    const t=ctx.currentTime;
    noiseHit(t,.09,'highpass',1400,500,.8,.25);
    toneHit(t,'sine',type==='jam'?600:1070,type==='jam'?1500:910,.14,.085);
    if(type==='jam')toneHit(t+.12,'sine',1500,670,.3,.08);
  }

  function setMix(air,effects){
    mixAir=clamp(air,0,1);mixEffects=clamp(effects,0,1.3);
    if(ctx){
      engineMix.gain.setTargetAtTime(mixAir,ctx.currentTime,.025);
      fxBus.gain.setTargetAtTime(mixEffects,ctx.currentTime,.025);
    }
  }
  function setMuted(m) {
    muted = m;
    if (master) master.gain.value = m ? 0 : 0.5;
  }

  function engine(thr, spd, burn = 0, jet=false, inside=false) {
    if (!ctx || !engOsc) return;
    const t = ctx.currentTime;
    if(t-lastEngine<.025 && lastEngine>=0)return;
    if(lastEngine<0)bed.gain.setTargetAtTime(.63,t,.14);
    lastEngine=t;
    const ab = clamp(burn || 0, 0, 1);
    const power=jet?ab*(.97+.03*Math.sin(35*t)):0;
    blast.gain.setTargetAtTime(power*(inside?.57:.91),t,.097);
    pressure.frequency.setTargetAtTime(49+ab*17+Math.sin(t*22)*1.8,t,.055);
    pressureGain.gain.setTargetAtTime(power*(inside?.115:.084),t,.082);
    turbine.frequency.setTargetAtTime(480+thr*710+ab*96,t,.32);
    turbineLevel.gain.setTargetAtTime(jet?(inside?.009:.016):0,t,.16);
    jetRumble.gain.setTargetAtTime(jet?(.145+.17*thr+.49*ab)*(inside?.73:1):0,t,.14);
    rumbleFilter.frequency.setTargetAtTime(105+thr*100+ab*130,t,.16);
    if(jet){
      engOsc.frequency.setTargetAtTime(115+thr*138+ab*43,t,.24);
      engGain.gain.setTargetAtTime(.019+.018*thr,t,.24);
      engFilter.frequency.setTargetAtTime(630+thr*670,t,.26);
      windGain.gain.setTargetAtTime((.12+thr*.19+ab*.19+spd*.00018)*(inside?.58:1),t,.14);
      windFilter.frequency.setTargetAtTime(480+thr*420+ab*490,t,.22);
      return;
    }
    engOsc.frequency.setTargetAtTime(48 + thr * 52 + spd * 0.02 + ab * 34, t, 0.1);
    engGain.gain.setTargetAtTime(0.035 + thr * 0.085 + ab * 0.05, t, 0.15);
    engFilter.frequency.setTargetAtTime(200 + thr * 340 + ab * 620, t, 0.18);
    windGain.gain.setTargetAtTime(clamp(spd / 900, 0, 1) * 0.13, t, 0.3);
    windFilter.frequency.setTargetAtTime(280 + spd * 0.7, t, 0.3);
  }

  function blip(freq, dur, type, vol, slide = 0) {
    if (!ctx || muted) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(fxBus);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function noiseHit(t, dur, filterType, f0, f1, q, vol, offset) {
    const s = ctx.createBufferSource();
    s.buffer = filterType==='lowpass'?noise:bright;
    s.loop=true;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(vol*.32,t+dur*.28);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(fxBus);
    s.start(t, offset == null ? rnd(0, 1.5) : offset);
    s.stop(t + dur + 0.02);
  }
  function toneHit(t, type, f0, f1, dur, vol) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(fxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // One aircraft gun report. mg = sharp rifle-calibre crack, cannon = hard
  // 20 mm thump, heavy = 30/37 mm deep boom with a mechanical clack.
  function shotSound(kind, vol) {
    const t = ctx.currentTime;
    vol = vol == null ? 1 : vol;
    if (kind === 'heavy') {
      noiseHit(t, 0.26, 'lowpass', 620, 130, 0.6, 0.5 * vol);
      noiseHit(t, 0.03, 'bandpass', 2400, 1500, 1.2, 0.16 * vol);
      toneHit(t, 'sine', 82, 30, 0.24, 0.52 * vol);
      toneHit(t, 'triangle', 190, 60, 0.06, 0.12 * vol);
    } else if (kind === 'cannon') {
      noiseHit(t, 0.115, 'lowpass', 1500, 260, 0.7, 0.3 * vol);
      noiseHit(t, 0.022, 'bandpass', 2700, 1900, 1.1, 0.09 * vol);
      toneHit(t, 'sine', 128, 48, 0.11, 0.26 * vol);
      toneHit(t, 'square', 260, 110, 0.035, 0.055 * vol);
    } else {
      noiseHit(t, 0.055, 'bandpass', 1900, 1100, 0.8, 0.19 * vol);
      noiseHit(t, 0.04, 'lowpass', 700, 220, 0.6, 0.12 * vol);
      toneHit(t, 'square', 150, 82, 0.035, 0.06 * vol);
    }
  }

  function gunTick(dt, firing, classes) {
    if (!ctx || muted) return;
    if (!firing) { gunT.mg = 0; gunT.cannon = 0; gunT.heavy = 0; return; }
    const c = typeof classes === 'string' ? { [classes]: true }
      : (classes && typeof classes === 'object') ? classes : { mg: true };
    gunT.mg -= dt; gunT.cannon -= dt; gunT.heavy -= dt;
    if (c.mg && gunT.mg <= 0) {
      gunT.mg = 0.068;
      shotSound('mg', (c.cannon || c.heavy) ? 0.5 : 1);
    }
    if (c.cannon && gunT.cannon <= 0) { gunT.cannon = 0.086; shotSound('cannon', 1); }
    if (c.heavy && gunT.heavy <= 0) { gunT.heavy = 0.23; shotSound('heavy', 1); }
  }

  function botGun(dist, kind) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    if (botT > t) return;
    kind = kind || 'mg';
    botT = t + (kind === 'heavy' ? 0.15 : kind === 'cannon' ? 0.072 : 0.06);
    const att = clamp(1 - (dist == null ? 700 : dist) / 2200, 0, 1);
    const near = 0.04 + 0.5 * att * att;
    if (kind === 'heavy') {
      noiseHit(t, 0.2, 'lowpass', 280 + 520 * att, 90, 0.7, near * 2.6);
      toneHit(t, 'sine', 70 + 18 * att, 34, 0.18, near * 2.0);
    } else if (kind === 'cannon') {
      noiseHit(t, 0.09, 'lowpass', 420 + 1300 * att, 180, 0.8, near * 1.7);
      toneHit(t, 'sine', 110, 52, 0.08, near * 1.1);
    } else {
      noiseHit(t, 0.045, 'bandpass', 900 + 1800 * att, 700 + 600 * att, 0.9, near);
    }
  }

  function ding() { blip(1320, 0.08, 'sine', 0.13); }
  // flight warning (pull up / stall): soft two-step rising tone
  // Short held sweeps with click-free edges. Pitch contour identifies the threat.
  function siren(pan,notes){
    if(!ctx||muted)return;
    const t=ctx.currentTime;
    let out=fxBus;
    if(pan&&ctx.createStereoPanner){
      out=ctx.createStereoPanner();out.pan.value=pan*.72;out.connect(fxBus);
    }
    for(const [lag,dur,lo,hi,vol,type='triangle'] of notes){
      const o=ctx.createOscillator(),g=ctx.createGain(),a=t+lag,b=a+dur;
      o.type=type;
      o.frequency.setValueAtTime(lo,a);
      o.frequency.exponentialRampToValueAtTime(hi,b-.008);
      g.gain.setValueAtTime(0,a);
      g.gain.linearRampToValueAtTime(vol,a+.004);
      g.gain.linearRampToValueAtTime(vol*.8,b-.012);
      g.gain.linearRampToValueAtTime(0,b);
      o.connect(g).connect(out);o.start(a);o.stop(b+.002);
    }
  }
  function warn(kind) {
    if(kind==='STALL')siren(0,[[0,.19,430,245,.105,'sawtooth'],[.215,.18,385,220,.095,'sawtooth']]);
    else siren(0,[[0,.155,480,1390,.18],[.174,.155,480,1390,.18],[.35,.18,480,1640,.18]]);
  }
  // guns hot: gentle caution chime and a short vent of steam, never a harsh buzzer
  function hot() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    blip(740, 0.1, 'triangle', 0.06, -70);
    toneHit(t + 0.11, 'triangle', 560, 470, 0.18, 0.045);
  }
  // guns overheated: distinct three-pulse caution alarm plus a short vent of steam
  let overT = -9;
  function overheat() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    if (t - overT < 0.9) return;
    overT = t;
    for (let i = 0; i < 3; i++) {
      toneHit(t + i * 0.135, 'square', 920, 900, 0.07, 0.04);
      toneHit(t + i * 0.135 + 0.015, 'triangle', 680, 640, 0.085, 0.075);
    }
    noiseHit(t, 0.38, 'bandpass', 3600, 1400, 0.6, 0.035);
  }
  // soft reminder while the barrels are still red hot (once every 1.5 s)
  function overheatTick() {
    if (!ctx || muted) return;
    blip(720, 0.07, 'triangle', 0.045, -50);
  }
  // guns cooled and released: single low tick
  function cool() {
    if (!ctx || muted) return;
    blip(470, 0.07, 'sine', 0.05, 90);
  }
  function hitTick(kill, heavy) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    blip(kill ? 1480 : heavy ? 1020 : 1720, 0.035, 'triangle', kill ? 0.24 : 0.17, kill ? -420 : -240);
    noiseHit(t, 0.022, 'bandpass', 3600, 2600, 1.4, heavy ? 0.16 : 0.1);
    if (heavy) blip(300, 0.06, 'square', 0.09, -120);
    if (kill) {
      blip(880, 0.12, 'triangle', 0.2, 260);
      blip(1320, 0.24, 'sine', 0.14, 180);
    }
  }
  function hit() {
    if(!ctx||muted)return;
    noiseHit(ctx.currentTime,.28,'bandpass',1450,280,1,.56);
    toneHit(ctx.currentTime,'triangle',375,80,.24,.22);
    blip(88, 0.14, 'triangle', 0.26, -30);
    blip(300, 0.06, 'square', 0.06, -180);
  }
  function stall() { blip(190, 0.28, 'sawtooth', 0.07, -70); }

  function boom(near) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    toneHit(t,'sine',99,32,.93,.39*near);
    noiseHit(t,.68,'bandpass',1230,100,.8,.46*near);
    f.frequency.value = 220 + 420 * (1 - near);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.54 * near, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
    s.connect(f).connect(g).connect(fxBus);
    s.start(t, rnd(0, 1));
    s.stop(t + 0.7);
  }

  function missile() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    if(t-lastLaunch<.06)return;
    lastLaunch=t;duck();
    noiseHit(t,.16,'bandpass',2240,600,.72,.55);
    toneHit(t,'sine',185,59,.38,.31);
    noiseHit(t, 1.15, 'bandpass', 900, 240, 0.7, 0.34);
    noiseHit(t, 0.5, 'highpass', 2600, 1400, 0.5, 0.14);
    toneHit(t, 'sawtooth', 130, 46, 0.7, 0.16);
  }
  function flare() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    noiseHit(t,.23,'highpass',3200,1800,.6,.31);
    noiseHit(t+.085,.19,'highpass',2400,800,.6,.28);
    toneHit(t,'triangle',265,90,.14,.21);
    blip(880, 0.07, 'square', 0.04, -420);
  }
  function lock(stage) {
    if (!ctx || muted) return;
    if (stage === 2) blip(1480, 0.11, 'sine', 0.09);
    else if (stage === 1) blip(980, 0.055, 'square', 0.045);
    else blip(620, 0.05, 'triangle', 0.03);
  }
  function rwr(level,pan=0) {
    if (!ctx || muted) return;
    if(!level)return;
    if(level===1)return siren(pan,[[0,.06,740,740,.029,'sine']]);
    if(level===2)return siren(pan,[[0,.072,855,1080,.072],[.098,.071,1140,920,.072]]);
    if(level===3)return siren(pan,[[0,.093,890,1660,.144],[.106,.09,1660,890,.14],[.21,.105,920,1800,.15]]);
    // Close missile: accelerated high-low warble with a raspy lower carrier.
    siren(pan,[[0,.058,1120,1960,.16],[.059,.055,1960,1060,.158],
      [.115,.054,1060,2080,.17],[.17,.052,2080,1050,.15],[0,.222,525,760,.052,'sawtooth']]);
  }
  function atmos(type,k) {
    if(!ctx||muted||k<=0)return;
    const t=ctx.currentTime;
    if(type==='thunder'){
      noiseHit(t,1.1,'lowpass',620,95,.93,.54);
      noiseHit(t+.14,4.8,'lowpass',186,47,1.2,.53);
      noiseHit(t+.51,3.4,'lowpass',290,90,.78,.25);
    }else if(type==='rain'){
      noiseHit(t,.94,'highpass',2800,1300,.53,.047*k);
    }else if(type==='pulse'){
      toneHit(t,'sine',83,43,.16,k*.28);
      toneHit(t+.134,'sine',67,39,.21,k*.19);
    }else{
      noiseHit(t,.77,'bandpass',750,1210,.95,.19*k);
      noiseHit(t+.65,1.01,'bandpass',920,385,.89,.24*k);
    }
  }
  function abKick() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    toneHit(t,'sine',113,42,.68,.33);
    noiseHit(t,.86,'lowpass',1470,185,.88,.52);
    noiseHit(t+.063,.67,'bandpass',320,1030,.71,.25);
    toneHit(t, 'sawtooth', 70, 150, 0.36, 0.18);
  }

  return {
    ensure, startBed, setMuted, setMix, engine, gunTick, botGun, ding, warn, hot, overheat, overheatTick, cool, hitTick, hit, stall, boom,
    atmos, missile, flare, lock, rwr, abKick, flyby, idle, switchSound,
    get status(){return muted?'muted':ctx?.state||'off';},
    get muted() { return muted; },
  };
})();

/* ========================================================== materials */
const MAT = {
  us: new THREE.MeshLambertMaterial({ color: 0xb9c0c7 }),
  usDark: new THREE.MeshLambertMaterial({ color: 0x46504f }),
  usBlue: new THREE.MeshBasicMaterial({ color: 0x233f5e, side: THREE.DoubleSide }),
  usStar: new THREE.MeshBasicMaterial({ color: 0xe9e4d3, side: THREE.DoubleSide }),
  ger: new THREE.MeshLambertMaterial({ color: 0x53604f }),
  gerDark: new THREE.MeshLambertMaterial({ color: 0x3e493d }),
  gerYellow: new THREE.MeshLambertMaterial({ color: 0xc9a13b }),
  crossW: new THREE.MeshBasicMaterial({ color: 0xd9d6c8 }),
  crossB: new THREE.MeshBasicMaterial({ color: 0x17191b }),
  glass: new THREE.MeshLambertMaterial({ color: 0x9fc4d8, transparent: true, opacity: 0.5 }),
  prop: new THREE.MeshLambertMaterial({ color: 0x22252b }),
  stripeW: new THREE.MeshLambertMaterial({ color: 0xd9d6c8 }),
  stripeB: new THREE.MeshLambertMaterial({ color: 0x191b1e }),
  sea: new THREE.MeshPhongMaterial({
    color: 0xffffff, vertexColors: true, flatShading: true,
    shininess: 42, specular: 0x516f86,
  }),
  rock: new THREE.MeshLambertMaterial({ color: 0x6b6a5e, flatShading: true }),
  grass: new THREE.MeshLambertMaterial({ color: 0x56613f, flatShading: true }),
  sand: new THREE.MeshLambertMaterial({ color: 0xa79a76, flatShading: true }),
  chalk: new THREE.MeshLambertMaterial({ color: 0xd3ccb8, flatShading: true }),
  cloud: new THREE.MeshLambertMaterial({
    color: 0xf4f5f0, emissive: 0x71808f, emissiveIntensity: 0.72, flatShading: true,
    transparent: true, opacity: 0.93, depthWrite: false,
  }),
  smoke: new THREE.MeshLambertMaterial({ color: 0x5a6068, flatShading: true, transparent: true, opacity: 0.42, depthWrite: false }),
  flame: new THREE.MeshBasicMaterial({ color: 0xff8c3a }),
  // instanced tracers: base colour is white, each round tints its own instance
  // colour (additive blending turns colour brightness into opacity)
  tracer: new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 1, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  }),
  botTracer: new THREE.MeshBasicMaterial({ color: 0xffa63d }),
  balloon: new THREE.MeshLambertMaterial({ color: 0x7b8792, flatShading: true }),
  ship: new THREE.MeshLambertMaterial({ color: 0x3d444c }),
  deck: new THREE.MeshLambertMaterial({ color: 0x6b7278 }),
  wake: new THREE.MeshBasicMaterial({ color: 0xcfe0e6, transparent: true, opacity: 0.32, depthWrite: false }),
  cable: new THREE.LineBasicMaterial({ color: 0x9aa3aa, transparent: true, opacity: 0.55 }),
  lighthouse: new THREE.MeshLambertMaterial({ color: 0xe3ded0, flatShading: true }),
  lightTop: new THREE.MeshLambertMaterial({ color: 0x9b3f33, flatShading: true }),
  lamp: new THREE.MeshBasicMaterial({ color: 0xffe2a0 }),
};

// One instanced draw for tumbling soot, hot gas and cold sea spray.
MAT.smoke=new THREE.ShaderMaterial({
  transparent:true,depthWrite:false,
  vertexShader:`
    attribute float aOpacity;
    varying vec2 tc;
    varying float density,kind,depth;
    void main(){
      vec4 eye=modelViewMatrix*instanceMatrix[3];
      depth=-eye.z;
      float size=length(instanceMatrix[0].xyz);
      kind=floor(aOpacity*.5);density=aOpacity-kind*2.;
      vec2 axis=instanceMatrix[0].xy;
      axis/=max(.0001,length(axis));
      tc=mat2(axis.x,-axis.y,axis.y,axis.x)*position.xy;
      eye.xy+=position.xy*size*1.65;
      gl_Position=projectionMatrix*eye;
    }`,
  fragmentShader:`
    varying vec2 tc;
    varying float density,kind,depth;
    float hash(vec2 v){
      vec3 p=fract(v.xyx*vec3(.1031,.103,.0973));
      p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);
    }
    float noiseAt(vec2 p){
      vec2 a=floor(p),b=fract(p);b=b*b*(3.-2.*b);
      return mix(mix(hash(a),hash(a+vec2(1.,0.)),b.x),mix(hash(a+vec2(0.,1.)),hash(a+1.),b.x),b.y);
    }
    void main(){
      vec2 uv=tc*3.+density*2.;
      float n=noiseAt(uv)*.57+noiseAt(uv*2.46)*.28+noiseAt(uv*6.)*.15;
      float r=length(tc)+(.5-n)*.62;
      float alpha=(1.-smoothstep(.16,.91,r))*density*smoothstep(1.,5.,depth)*(1.-smoothstep(3000.,9000.,depth));
      vec3 col=vec3(.052,.063,.078)*(.52+n);
      if(kind>1.5)col=vec3(.75,.87,.96)*(.52+n);
      else if(kind>.5){
        float hot=smoothstep(.74,1.,density)*smoothstep(.26,.67,n);
        col=mix(col*.34,vec3(2.6,.19+hot*.56,.027+hot*.07),hot);
      }
      gl_FragColor=vec4(col,alpha*(kind>.5?.92:.51));
      #include <colorspace_fragment>
    }`
});

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  }


function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function jitterRing(geo, amp, seed) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    if (Math.hypot(x, z) < 1e-4) continue;
    const a = Math.atan2(z, x);
    const f = 1 + amp * (Math.sin(a * 3 + seed) * 0.6 + Math.sin(a * 5 + seed * 1.7) * 0.4);
    p.setX(i, x * f);
    p.setZ(i, z * f);
  }
  geo.computeVertexNormals();
  return geo;
}

function addIsland(scene, colliders, o, seed) {
  const g = new THREE.Group();
  g.position.set(o.x, 0, o.z);
  const rx = o.w / 2, rz = o.d / 2, h = o.h;

  const land=island(THREE,MAT.land,MAT,o,seed);
  g.add(land.mesh);
  colliders.push({x:o.x,z:o.z,hx:rx*1.2,hz:rz*1.2,heightAt:land.at});
  if (o.lh) {
    const lx = -rx * 0.16, lz = rz * 0.04,baseY=land.at(lx,lz)+7;
    const lh = new THREE.Group();
    lh.position.set(lx, baseY - 12, lz);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 6.8, 58, 9), MAT.lighthouse);
    tower.position.y = 29;
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 3.2, 9), MAT.ship);
    gallery.position.y = 58.6;
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 8, 9), MAT.lamp);
    lamp.position.y = 64.2;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.4, 12, 9), MAT.lightTop);
    roof.position.y = 74.2;
    lh.add(tower, gallery, lamp, roof);
    g.add(lh);
    colliders.push({ x: o.x + lx, z: o.z + lz, hx: 9, hz: 9, top: baseY + 68 });
  }
  if (o.fort) {
    const fx = rx * 0.12, fz = -rz * 0.06,baseY=land.at(fx,fz);
    const keep = new THREE.Mesh(new THREE.CylinderGeometry(12, 16, 26, 10), MAT.chalk);
    keep.position.set(fx, baseY - 2, fz);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 3, 10), MAT.rock);
    cap.position.set(fx, baseY + 12, fz);
    g.add(keep, cap);
    colliders.push({ x: o.x + fx, z: o.z + fz, hx: 15, hz: 15, top: baseY + 14 });
  }
  scene.add(g);

}

function addShip(scene, ships, x, z, rot, len, kind) {
  const grp = new THREE.Group();
  grp.position.set(x, 9, z);
  grp.rotation.y = rot;
  const beam = len * 0.16;
  grp.add(
    box(beam, 8, len, MAT.ship, 0, 2.6, 0),
    box(beam * 0.82, 1.6, len * 0.8, MAT.deck, 0, 7.2, 0),
  );
  if (kind === 'destroyer') {
    grp.add(
      box(beam * 0.62, 7, len * 0.22, MAT.deck, 0, 11.2, -len * 0.08),
      box(beam * 0.42, 5, len * 0.1, MAT.deck, 0, 16.5, -len * 0.08),
      box(2.2, 15, 2.2, MAT.deck, 0, 15, -len * 0.18),
      box(beam * 0.5, 5, len * 0.16, MAT.deck, 0, 9.6, len * 0.2),
    );
  } else {
    grp.add(
      box(beam * 0.72, 12, len * 0.3, MAT.deck, 0, 13, len * 0.12),
      box(beam * 0.4, 11, len * 0.08, MAT.ship, 0, 20, -len * 0.02),
      box(2.6, 24, 2.6, MAT.deck, 0, 18, -len * 0.22),
      box(2.6, 24, 2.6, MAT.deck, 0, 18, len * 0.26),
    );
  }
  // wake astern
  const w1 = box(beam * 0.85, 0.3, len * 1.7, MAT.wake, 0, 0.4, len * 1.12);
  const w2 = box(1.5, 0.3, len * 2.3, MAT.wake, -beam * 0.72, 0.42, len * 1.35);
  w2.rotation.y = -0.17;
  const w3 = box(1.5, 0.3, len * 2.3, MAT.wake, beam * 0.72, 0.42, len * 1.35);
  w3.rotation.y = 0.17;
  grp.add(w1, w2, w3);
  // hull and superstructure are one opaque mesh per material; the transparent
  // wake planes stay separate
  mergeByMaterial(THREE, grp);
  scene.add(grp);
  ships.push({ group: grp, baseY: 9, phase: rnd(0, TAU) });
}

const BASE_CLOUDS = [
  [-2200, 2050, -5600, 1.15], [2400, 2150, -6900, 1.3], [-5400, 2400, -3000, 1.0],
  [4300, 2250, -2100, 1.1], [400, 2650, -10800, 1.45], [-8200, 2450, 600, 1.25],
  [8600, 2500, 1400, 1.25], [-3000, 2750, -14000, 1.6], [6800, 2800, -13000, 1.5],
  [3000, 2550, 6500, 1.2], [-4300, 2500, 7600, 1.2], [9200, 2200, -8200, 1.25],
  [-11000, 2600, -9000, 1.4],
];
const MAP_IDS = ['channel', 'fjord', 'desert'];
const MAP_LIST = [
  { id: 'channel', name: 'THE CHANNEL' },
  { id: 'fjord', name: 'NORWEGIAN FJORDS' },
  { id: 'desert', name: 'SUNSET GULF' },
];
const MAPS = {
  channel: {
    name: 'THE CHANNEL',
    sky: { top: 0x3a6b9e, horizon: 0xd3dad8, sunDir: [0.45, 0.38, 0.8], sunCol: 0xffd9a6 },
    sea: [0x27516f, 0x2d5c7e, 0x376a90, 0x214662],
    terrain: { rock: 0x6b6a5e, grass: 0x56613f, sand: 0xa79a76, chalk: 0xd3ccb8 },
    cliffs: { seed: 4406, count: 9, x0: -16800, step: 4200, z: 13300, w0: 4200, wv: 900, h0: 170, hv: 130, d0: 900, dv: 400, dir: 1 },
    islands: [
      { x: -2800, z: -8800, w: 3900, d: 2700, h: 220, lh: true },
      { x: 4700, z: -5600, w: 2200, d: 1700, h: 130, fort: true },
      { x: -6800, z: -2600, w: 2700, d: 2000, h: 160 },
      { x: 8800, z: 1700, w: 3100, d: 2300, h: 190 },
    ],
    ships: [[1250, -4300, 0.35, 92, 'destroyer'], [-1000, -6100, -0.28, 78, 'cargo'], [2800, -8200, 0.85, 86, 'cargo'], [-3900, 1400, 2.3, 80, 'cargo']],
    clouds: BASE_CLOUDS,
  },
  fjord: {
    name: 'NORWEGIAN FJORDS',
    sky: { top: 0x2f5878, horizon: 0xbfd3dd, sunDir: [-0.4, 0.3, 0.75], sunCol: 0xe8eef2 },
    sea: [0x183a50, 0x1d465e, 0x25566f, 0x143144],
    terrain: { rock: 0x5a636b, grass: 0x4a5c50, sand: 0x8b9498, chalk: 0xc4ced4 },
    cliffs: { seed: 8123, count: 7, x0: -14000, step: 4600, z: -13500, w0: 5200, wv: 700, h0: 300, hv: 180, d0: 1300, dv: 420, dir: 1 },
    islands: [
      { x: -5200, z: -6200, w: 4600, d: 2800, h: 420, lh: true },
      { x: 3800, z: -8000, w: 3400, d: 2400, h: 360, fort: true },
      { x: -8800, z: 1800, w: 3600, d: 2600, h: 300 },
      { x: 7200, z: 3600, w: 4200, d: 3000, h: 340 },
    ],
    ships: [[-1600, -3600, 0.6, 96, 'destroyer'], [1500, -5400, -0.5, 82, 'cargo'], [-4600, 900, 1.9, 84, 'cargo'], [3600, 5200, 2.6, 78, 'destroyer']],
    clouds: BASE_CLOUDS.map(([x, y, z, s], i) => [x * 0.86 + (i % 2 ? 520 : -460), y + (i % 3) * 90, z * 0.92 - 800, s * 1.08]),
  },
  desert: {
    name: 'SUNSET GULF',
    sky: { top: 0x4a78a6, horizon: 0xe6d2ad, sunDir: [0.5, 0.5, 0.55], sunCol: 0xffe0b0 },
    sea: [0x1f6f7e, 0x287e8c, 0x2f8e99, 0x1a5b69],
    terrain: { rock: 0x9a7a55, grass: 0x8a8050, sand: 0xc7ae7e, chalk: 0xcbb58c },
    cliffs: { seed: 5507, count: 8, x0: -15000, step: 4300, z: -14200, w0: 4600, wv: 800, h0: 150, hv: 110, d0: 1100, dv: 380, dir: -1 },
    islands: [
      { x: -5600, z: -4800, w: 4200, d: 3000, h: 180, lh: true },
      { x: 5200, z: -6200, w: 3600, d: 2600, h: 150, fort: true },
      { x: -1800, z: 2400, w: 3000, d: 2200, h: 140 },
      { x: 8600, z: 2600, w: 3800, d: 2600, h: 210 },
    ],
    ships: [[2400, -3600, 0.2, 94, 'destroyer'], [-2400, -6800, 0.4, 80, 'cargo'], [4200, 4200, 2.0, 84, 'cargo'], [-6200, 2800, 1.2, 78, 'destroyer']],
    clouds: BASE_CLOUDS.filter((_, i) => i % 2 === 0).map(([x, y, z, s], i) => [x * 0.9 + (i % 2 ? 900 : -700), y + 240, z * 0.9 + 900, s * 0.9]),
  },
};

function buildWorld(scene, mapId) {
  const MAP = MAPS[mapId] || MAPS.channel;
  const colliders = [];
  MAT.rock.color.setHex(MAP.terrain.rock);
  MAT.grass.color.setHex(MAP.terrain.grass);
  MAT.sand.color.setHex(MAP.terrain.sand);
  MAT.chalk.side=THREE.DoubleSide;
  MAT.chalk.color.setHex(MAP.terrain.chalk);

  const {sky,sea,clock}=environment(THREE,scene,MAP);
  MAT.land ??= new THREE.MeshLambertMaterial({vertexColors:true});
  groundMaterials(THREE,[MAT.land,MAT.rock,MAT.grass,MAT.chalk,MAT.sand]);

  // cliffs and islands are static scenery: batch every opaque part sharing a
  // material into one mesh (chalk, grass, rock, sand, lighthouse, ship, lamp)
  const staticRoot = new THREE.Group();
  staticRoot.name = 'static-scenery';

  // chalk / fjord / sand cliffs along the map edge
  const CL = MAP.cliffs;
  const cr = makeRng(CL.seed), ridgeRandom=makeRng(CL.seed+43);
  for (let i = 0; i < CL.count; i++) {
    const w = CL.w0 + cr() * CL.wv, h = CL.h0 + cr() * CL.hv, d = CL.d0 + cr() * CL.dv;
    const x = CL.x0 + i * CL.step + (cr() - 0.5) * 300;
    const z = CL.z + CL.dir * (cr() * 900 + (i % 2) * 350);
    staticRoot.add(ridge(THREE,MAT.chalk,x,z,w,h,d,ridgeRandom));
    colliders.push({ x, z, hx: w / 2, hz: d / 2, top: h });
  }

  // islands to navigate by
  const iseed = [3.1, 7.7, 11.3, 15.9];
  MAP.islands.forEach((o, i) => addIsland(staticRoot, colliders, o, iseed[i]));

  mergeByMaterial(THREE, staticRoot);
  scene.add(staticRoot);

  // Soft cloud banks share a single instanced draw.
  const CLOUDS = MAP.clouds;
  const clr = makeRng(1944);
  const _cp = new THREE.Vector3(), _cq = new THREE.Quaternion(), _ce = new THREE.Euler(), _cs = new THREE.Vector3();
  const cloudMats = [];
  for (const [cx, cy, cz, s] of CLOUDS) {
    const n = 6 + Math.floor(clr() * 2);
    for (let j = 0; j < n; j++) {
      const u = (j / (n - 1)) * 2 - 1;
      _cp.set(
        cx + u * 150 * s + (clr() - 0.5) * 70 * s,
        cy + (clr() - 0.35) * 36 * s,
        cz + (clr() - 0.5) * 130 * s,
      );
      const sc = 1 - Math.abs(u) * 0.42;
      _cs.set((110 + clr() * 70) * s * sc, (50 + clr() * 32) * s * sc, (88 + clr() * 48) * s * sc);
      _cq.setFromEuler(_ce.set(clr() * 0.5, clr() * TAU, clr() * 0.5));
      cloudMats.push(new THREE.Matrix4().compose(_cp, _cq, _cs));
    }
  }
  const clouds=cloudBanks(THREE,cloudMats);
  scene.add(clouds);

  // ships with wakes
  const ships = [];
  for (const [x, z, rot, len, kind] of MAP.ships) addShip(scene, ships, x, z, rot, len, kind);

  // barrage balloon and its tender
  const balloonGroup = new THREE.Group();
  balloonGroup.position.set(-1100, 9, -5200);
  const tender = box(44, 9, 15, MAT.ship, 0, 4, 0);
  const cabin = box(12, 7, 9, MAT.deck, -7, 11, 0);
  const mast = box(1.2, 24, 1.2, MAT.ship, 0, 18, 0);
  const balloon = new THREE.Mesh(new THREE.SphereGeometry(14, 12, 8), MAT.balloon);
  balloon.scale.set(0.95, 0.82, 1.45);
  balloon.position.y = 620;
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3;
    const fin = box(1.1, 12, 12, MAT.balloon, Math.cos(a) * 13, Math.sin(a) * 11, 20);
    fin.rotation.z = a + Math.PI / 2;
    balloon.add(fin);
  }
  const pts = [];
  for (let i = 0; i <= 20; i++) pts.push(new THREE.Vector3(0, 24 + i * 29.2, 0));
  const cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), MAT.cable);
  balloonGroup.add(tender, cabin, mast, balloon, cable);
  mergeByMaterial(THREE, balloonGroup, { skip: [balloon] });
  scene.add(balloonGroup);

  return { sky, sea, clock, colliders, balloonGroup, balloon, ships, clouds, staticRoot, mapId: MAPS[mapId] ? mapId : 'channel', mapName: MAP.name };
}

/* ======================================================= particle pools */
// scratch objects shared by the instanced FX writers (single-threaded update)
const _im = new THREE.Matrix4(), _ip = new THREE.Vector3(), _iq = new THREE.Quaternion(), _is = new THREE.Vector3(), _ie = new THREE.Euler();
function zeroMatrix() { _im.makeScale(0, 0, 0); return _im; }
function writeSmoke(pool, s) {
  _ip.set(s.x, s.y, s.z); _ie.set(s.rx, s.ry, s.rz); _iq.setFromEuler(_ie); _is.setScalar(s.size);
  _im.compose(_ip, _iq, _is);
  pool.smokeInst.setMatrixAt(s.idx, _im);
  pool.smokeOpacity.array[s.idx] = s.op+2*s.kind;
}
function writeSpark(pool, s) {
  _ip.set(s.x, s.y, s.z); _ie.set(s.rx, s.ry, 0); _iq.setFromEuler(_ie); _is.set(1, 1, 1);
  _im.compose(_ip, _iq, _is);
  pool.sparkInst.setMatrixAt(s.idx, _im);
}

function makePools(scene) {
  const Z = zeroMatrix();
  // --- smoke: one instanced mesh, per-instance opacity in aOpacity
  const SMOKE_N = 220, smokes = [];
  const smokeGeo = new THREE.PlaneGeometry(2,2);
  const smokeOpacity = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE_N), 1);
  smokeOpacity.setUsage(THREE.DynamicDrawUsage);
  smokeGeo.setAttribute('aOpacity', smokeOpacity);
  const smokeInst = new THREE.InstancedMesh(smokeGeo, MAT.smoke, SMOKE_N);
  smokeInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeInst.frustumCulled = false; smokeInst.count = 0;
  smokeInst.renderOrder = 4;
  for (let i = 0; i < SMOKE_N; i++) {
    smokeInst.setMatrixAt(i, Z);
    smokes.push({ idx: i, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, t: 0, life: 0, vx: 0, vy: 0, vz: 0, grow: 1, spin: 0, size: 1, op: 0 });
  }
  smokeInst.instanceMatrix.needsUpdate = true;
  scene.add(smokeInst);

  // --- tracers: unit bar along -Z; each live round owns one instance matrix
  // (position + orientation + stretch) and one additive instance colour
  const TRACER_N = 560, tracers = [];
  const tg = new THREE.BoxGeometry(1, 1, 1);
  tg.translate(0, 0, -0.5);
  const tracerInst = new THREE.InstancedMesh(tg, MAT.tracer, TRACER_N);
  tracerInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tracerInst.frustumCulled = false; tracerInst.count = 0;
  tracerInst.renderOrder = 5;
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < TRACER_N; i++) {
    tracerInst.setMatrixAt(i, Z);
    tracerInst.setColorAt(i, white);
    tracers.push({
      idx: i, mat: new THREE.Matrix4().makeScale(0, 0, 0), vel: new THREE.Vector3(), life: 0, max: 1,
      from: new THREE.Vector3(), to: new THREE.Vector3(), mine: true, prev: new THREE.Vector3(),
      cur: new THREE.Vector3(), size: 0.12, curT: 0, gun: null,
    });
  }
  tracerInst.instanceMatrix.needsUpdate = true;
  if (tracerInst.instanceColor) tracerInst.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(tracerInst);

  // --- impact sparks: one instanced mesh
  const SPARK_N = 150, sparks = [];
  const sparkGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
  const sparkInst = new THREE.InstancedMesh(sparkGeo, MAT.flame, SPARK_N);
  sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkInst.frustumCulled = false; sparkInst.count = 0;
  for (let i = 0; i < SPARK_N; i++) {
    sparkInst.setMatrixAt(i, Z);
    sparks.push({ idx: i, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, life: 0, on: false });
  }
  sparkInst.instanceMatrix.needsUpdate = true;
  scene.add(sparkInst);

  // --- wreck debris: torn-off wing panels, tailplanes, canopies and cowlings
  // tumbling under gravity. One instanced box, per-instance colour and scale.
  const DEBRIS_N = 56, debris = [];
  const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  const debrisMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_N);
  debrisInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisInst.frustumCulled = false; debrisInst.count = 0;
  const dwhite = new THREE.Color(1, 1, 1);
  for (let i = 0; i < DEBRIS_N; i++) {
    debrisInst.setMatrixAt(i, Z);
    debrisInst.setColorAt(i, dwhite);
    debris.push({
      idx: i, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, sx: 1, sy: 1, sz: 1,
      quat: new THREE.Quaternion(), wx: 0, wy: 0, wz: 0, life: 0, maxLife: 1,
    });
  }
  debrisInst.instanceMatrix.needsUpdate = true;
  if (debrisInst.instanceColor) debrisInst.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(debrisInst);

  return { smokes, tracers, sparks, debris, smokeInst, smokeOpacity, tracerInst, sparkInst, debrisInst, ground: null };
}

const _dcol = new THREE.Color();
// Launch one torn airframe component. `spin` is the initial tumble rate (rad/s).
function spawnDebris(pool, pos, vel, sx, sy, sz, color, spin = 3.5) {
  let d = null;
  for (const q of pool.debris) { if (q.life <= 0) { d = q; break; } }
  if (!d) {
    d = pool.debris[0];
    for (const q of pool.debris) if (q.life < d.life) d = q;
  }
  d.life = d.maxLife = 13;
  d.x = pos.x; d.y = pos.y; d.z = pos.z;
  d.vx = vel.x; d.vy = vel.y; d.vz = vel.z;
  d.sx = sx; d.sy = sy; d.sz = sz;
  d.quat.setFromEuler(_ie.set(rnd(-0.5, 0.5), rnd(0, TAU), rnd(-0.6, 0.6)));
  d.wx = rnd(-spin, spin); d.wy = rnd(-spin, spin); d.wz = rnd(-spin, spin);
  pool.debrisInst.setColorAt(d.idx, _dcol.setHex(color));
  if (pool.debrisInst.instanceColor) pool.debrisInst.instanceColor.needsUpdate = true;
  _ip.set(d.x, d.y, d.z); _is.set(d.sx, d.sy, d.sz);
  _im.compose(_ip, d.quat, _is);
  pool.debrisInst.setMatrixAt(d.idx, _im);
  pool.debrisInst.instanceMatrix.needsUpdate = true;
}

function updateDebris(pool, dt) {
  let count = 0, dirty = false;
  for (const d of pool.debris) {
    if (d.life <= 0) continue;
    d.life -= dt;
    d.vy -= 9.81 * dt;
    const drag = Math.exp(-0.085 * dt);
    d.vx *= drag; d.vy *= drag; d.vz *= drag;
    d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    const w = Math.hypot(d.wx, d.wy, d.wz);
    if (w > 1e-4) {
      _iq.setFromAxisAngle(_ip.set(d.wx / w, d.wy / w, d.wz / w), w * dt);
      d.quat.premultiply(_iq).normalize();
    }
    const ground = d.y <= 1.2 || (pool.ground && pool.ground(d.x, d.y, d.z));
    if (d.life <= 0 || ground) {
      if (ground) {
        for (let i = 0; i < 2; i++) emitSmoke(pool, d.x, Math.max(1, d.y) + 1, d.z, false);
      }
      d.life = 0;
      pool.debrisInst.setMatrixAt(d.idx, zeroMatrix());
      dirty = true;
      continue;
    }
    _ip.set(d.x, d.y, d.z); _is.set(d.sx, d.sy, d.sz);
    _im.compose(_ip, d.quat, _is);
    pool.debrisInst.setMatrixAt(d.idx, _im);
    count = d.idx+1;
    dirty = true;
  }
  pool.debrisInst.count = count;
  if (dirty) pool.debrisInst.instanceMatrix.needsUpdate = true;
}

function emitSmoke(pool, x, y, z, big, kind=0, velocity=null) {
  for (const s of pool.smokes) {
    if (s.t < s.life) continue;
    s.t = 0;
    s.life = big ? rnd(1.3, 2.2) : rnd(0.7, 1.2);
    s.x = x + rnd(-0.7, 0.7); s.y = y + rnd(-0.7, 0.7); s.z = z + rnd(-0.7, 0.7);
    s.size = big ? rnd(1.5, 2.6) : rnd(0.45, 0.9);
    s.rx = rnd(0, TAU); s.ry = rnd(0, TAU); s.rz = rnd(0, TAU);
    s.vy = rnd(1.2, 2.6) * (big ? 2.1 : 1);
    s.vx = rnd(-1, 1);
    s.vz = rnd(-1, 1);
    s.kind=kind;
    if(velocity){s.vx+=velocity.x*.27;s.vy+=velocity.y*.27;s.vz+=velocity.z*.27;}
    if(kind===2){s.vx=rnd(-17,17);s.vz=rnd(-17,17);s.vy=rnd(13,36);s.life=2.3;}
    s.grow = kind===2?5:big ? 3.6 : 1.3;
    s.spin = rnd(-1, 1);
    s.op = 1;
    writeSmoke(pool, s);
    return;
  }
}

function updateSmokes(pool, dt) {
  let count = 0, dirty = false;
  for (const s of pool.smokes) {
    if (s.t >= s.life) {
      if (s.op > 0) {
        s.op = 0;
        pool.smokeOpacity.array[s.idx] = 0;
        pool.smokeInst.setMatrixAt(s.idx, zeroMatrix());
        dirty = true;
      }
      continue;
    }
    s.t += dt;
    if (s.t >= s.life) {
      s.op = 0;
      pool.smokeOpacity.array[s.idx] = 0;
      pool.smokeInst.setMatrixAt(s.idx, zeroMatrix());
      dirty = true;
      continue;
    }
    if(s.kind===2)s.vy-=9.81*dt;
    else if(s.kind===1){const k=Math.exp(-3*dt);s.vx*=k;s.vz*=k;s.vy=6+(s.vy-6)*k;}
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    s.size += s.grow * dt;
    s.ry += s.spin * dt;
    s.op = 1 - s.t / s.life;
    writeSmoke(pool, s);
    count = s.idx+1;
    dirty = true;
  }
  pool.smokeInst.count = count;
  if (dirty) {
    pool.smokeInst.instanceMatrix.needsUpdate = true;
    pool.smokeOpacity.needsUpdate = true;
  }
}

function burstSparks(pool, pos, n) {
  let used = 0, dirty = false;
  for (const s of pool.sparks) {
    if (s.life > 0) continue;
    s.life = rnd(0.22, 0.55);
    s.on = true;
    s.x = pos.x; s.y = pos.y; s.z = pos.z;
    _ip.set(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(10, 30));
    s.vx = _ip.x; s.vy = _ip.y; s.vz = _ip.z;
    writeSpark(pool, s);
    dirty = true;
    if (++used >= n) break;
  }
  if (dirty) pool.sparkInst.instanceMatrix.needsUpdate = true;
}

function updateSparks(pool, dt) {
  let count = 0, dirty = false;
  for (const s of pool.sparks) {
    if (s.life <= 0) {
      if (s.on) {
        s.on = false;
        pool.sparkInst.setMatrixAt(s.idx, zeroMatrix());
        dirty = true;
      }
      continue;
    }
    s.life -= dt;
    if (s.life <= 0) {
      s.on = false;
      pool.sparkInst.setMatrixAt(s.idx, zeroMatrix());
      dirty = true;
      continue;
    }
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    s.vy -= 9.81 * dt;
    s.rx += 9 * dt; s.ry += 7 * dt;
    writeSpark(pool, s);
    count = s.idx+1;
    dirty = true;
  }
  pool.sparkInst.count = count;
  if (dirty) pool.sparkInst.instanceMatrix.needsUpdate = true;
}



  return { SFX, MAT, box, buildWorld, makePools, emitSmoke, updateSmokes, burstSparks, updateSparks, spawnDebris, updateDebris, MAP_IDS, MAP_LIST };
}
