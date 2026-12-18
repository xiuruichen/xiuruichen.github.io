/* Iron Skies - serverless peer-to-peer squadron dogfight network layer.
 *
 * Transport: Trystero 0.27 (WebRTC data channels, signalling over public
 * Nostr relays) pulled straight from the jsDelivr ESM CDN at runtime, so the
 * whole game stays static and runs unchanged on GitHub Pages. If the CDN or
 * signalling cannot be reached the game simply keeps flying single-player.
 *
 * Wire protocol (tiny JSON packets over four ordered data channels):
 *   st  (20 Hz)  telemetry: airframe, position, velocity, quaternion, body
 *                rates, throttle, hull, dead/active flags, callsign, kills
 *   fr  (event)  firing bursts: { g: gunId, n: rounds } so peers draw tracers
 *   hi  (event)  shooter-side hit: { t: targetId, d: damage, g: gunId, c: comp }
 *   ev  (event)  down / spawn: { k: 'down', by, cause } | { k: 'spawn', ts, p, q, v, i }
 *
 * Remote motion is dead-reckoned (pos += vel * dt, quaternion integrated
 * with the sender's body rates) and the rendered body is then lerped /
 * slerped toward the predicted stream, which keeps flight fluid at any
 * frame rate with no rubber-banding.
 *
 * Trystero 0.27 API notes (verified against @trystero-p2p/core 0.27.0):
 *   const room = joinRoom({ appId, rtcConfig, relayConfig }, roomId)
 *   const act = room.makeAction(name); act.onMessage((data, { peerId }) => {})
 *   act.send(data[, { target: peerId }]); await room.leave()
 *   room.onPeerJoin(({ peerId }) => {}); room.getPeers(); room.ready;
 *   const self = await room.getSelf(); // { peerId, userId, ... }
 */

export const MP_APP_ID = 'xiuruichen-ironskies-1944';
export const MP_RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};
// Pinned builds so a future Trystero release cannot silently change the
// protocol underneath the game. Three CDN entry points are raced in parallel
// and the first working one wins: jsDelivr's ESM build (three chained module
// fetches), esm.sh's single-file bundle (one 220 KB fetch, different CDN) and
// the unversioned esm.run entry as a last resort.
const TRYSTERO_URLS = [
  'https://esm.run/trystero@0.27.0',
  'https://esm.sh/trystero@0.27.0?bundle',
  'https://esm.run/trystero',
];
const TRYSTERO_LOAD_TIMEOUT_MS = 13000;
const TRYSTERO_JOIN_TIMEOUT_MS = 16000;
// Optional override for self-hosted / offline testing (window.__DF_TRYSTERO_URL).
const trysteroUrls = () => {
  try {
    const u = typeof window !== 'undefined' && window.__DF_TRYSTERO_URL;
    if (u) return [u];
  } catch {}
  return TRYSTERO_URLS;
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeRoomCode(n = 4) {
  let s = '';
  for (let i = 0; i < n; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return s;
}
export function normRoomCode(s) {
  return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

/* Deterministic fighter-pilot callsign from a peer id, so every machine
 * shows the same name for the same pilot without a name exchange. */
const CALL_A = ['FALCON', 'VIPER', 'RAVEN', 'GHOST', 'TALON', 'SABRE', 'DUKE', 'ACE', 'HAWK', 'WOLF', 'COBRA', 'LYNX', 'ORCA', 'KESTREL'];
export function callsignFor(id) {
  const s = String(id || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h >>>= 0;
  return CALL_A[h % CALL_A.length] + '-' + String(10 + ((h >>> 8) % 89));
}

let trysteroLoaded = null, trysteroInflight = null;
function loadTrystero() {
  if (trysteroLoaded) return Promise.resolve(trysteroLoaded);
  if (trysteroInflight) return trysteroInflight;
  const attempt = (url) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out loading ' + url)), TRYSTERO_LOAD_TIMEOUT_MS);
    import(/* webpackIgnore: true */ /* @vite-ignore */ url).then((mod) => {
      clearTimeout(timer);
      const joinRoom = mod.joinRoom || (mod.default && mod.default.joinRoom);
      if (typeof joinRoom !== 'function') { reject(new Error('joinRoom export missing from ' + url)); return; }
      resolve({ joinRoom, url });
    }, (e) => { clearTimeout(timer); reject(e); });
  });
  const urls = trysteroUrls();
  trysteroInflight = Promise.any(urls.map(attempt)).then((r) => {
    trysteroLoaded = r; trysteroInflight = null;
    return r;
  }, (agg) => {
    trysteroInflight = null;
    const errs = (agg && agg.errors) || [];
    throw errs[0] || agg || new Error('Trystero failed to load');
  });
  return trysteroInflight;
}

/* callbacks:
 *   getState(now) -> plain object telemetry (or null to skip a tick)
 *   onStatus(kind, text)       kind: 'solo' | 'connecting' | 'joined' | 'error'
 *   onPeerJoin(peerId, label)
 *   onPeerLeave(peerId)
 *   onState(peerId, msg, recvAt)
 *   onFire(peerId, msg)
 *   onHit(peerId, msg)
 *   onEv(peerId, msg)
 */
export function createNet(h) {
  const net = {
    joined: false, connecting: false, connectingCode: '', roomId: '',
    selfId: '', userId: '', label: '', err: '', url: '',
    peers: new Map(),
    stats: {
      sent: 0, recv: 0, fireSent: 0, fireRecv: 0, hits: 0, hitRecv: 0, evSent: 0, evRecv: 0,
      lastStateBytes: 0, lastStateAt: 0, errors: 0, lastError: '', timerHz: 0,
    },
  };
  let room = null, joinP = null, tickTimer = null;
  // Telemetry runs off an absolute 20 Hz schedule (nextSt). Both this timer
  // and the rAF loop call net.update(); whichever reaches the schedule first
  // sends, the other is a no-op. Using absolute targets instead of "50 ms
  // after the last send" matters on frame-quantised pages (e.g. 30 fps → the
  // timer only runs between 33 ms frames): every tick then alternates 1- and
  // 2-frame gaps and still averages 20 Hz, instead of rounding up to two
  // frames every time (which would cap the stream at 15 Hz).
  function startTick() {
    if (tickTimer) return;
    const loop = () => {
      tickTimer = null;
      if (!net.joined) return;
      const now = performance.now();
      net.update(now);
      const wait = Math.max(4, Math.min(60, nextSt - performance.now()));
      tickTimer = setTimeout(loop, wait);
    };
    tickTimer = setTimeout(loop, 25);
  }
  function stopTick() { if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; } }
  let actSt = null, actFr = null, actHi = null, actEv = null;
  let lastSt = 0, lastFr = 0, nextSt = 0;
  const pendingFire = new Map();
  const STATE_HZ = 20, STATE_MS = 1000 / STATE_HZ;

  // Pre-fetch the Trystero module while the pilot is still reading the
  // briefing so the first room join does not wait on the CDN. Safe to call
  // repeatedly; failures are silent and retried on the next join.
  net.warm = function warm() {
    if (net.joined || net.connecting) return;
    loadTrystero().then((r) => { if (!net.url) net.url = r.url; }, () => {});
  };

  function emitStatus(kind, text) { try { h.onStatus(kind, text || ''); } catch (e) { console.error(e); } }
  function peerLabel(id) { return callsignFor(id); }

  function addPeer(id) {
    if (!id || id === net.selfId || net.peers.has(id)) return;
    const p = { id, label: peerLabel(id), joinedAt: performance.now() };
    net.peers.set(id, p);
    try { h.onPeerJoin(id, p.label); } catch (e) { console.error(e); }
    emitStatus('joined', '');
  }
  function dropPeer(id) {
    if (!net.peers.has(id)) return;
    net.peers.delete(id);
    try { h.onPeerLeave(id); } catch (e) { console.error(e); }
    emitStatus('joined', '');
  }
  function rx(kind, d, ctx) {
    const id = ctx && ctx.peerId;
    if (!d || !id || id === net.selfId) return;
    if (!net.peers.has(id)) addPeer(id);
    if (kind === 'st') {
      net.stats.recv++;
      try { h.onState(id, d, performance.now()); } catch (e) { console.error(e); }
    } else if (kind === 'fr') {
      net.stats.fireRecv++;
      try { h.onFire(id, d); } catch (e) { console.error(e); }
    } else if (kind === 'hi') {
      net.stats.hitRecv++;
      try { h.onHit(id, d); } catch (e) { console.error(e); }
    } else if (kind === 'ev') {
      net.stats.evRecv++;
      try { h.onEv(id, d); } catch (e) { console.error(e); }
    }
  }

  net.join = async function join(code) {
    code = normRoomCode(code);
    if (!code) { net.leave(); return { ok: false, err: 'empty room code' }; }
    if (net.joined && net.roomId === code) return { ok: true, roomId: code };
    if (net.connecting && joinP && net.connectingCode === code) return joinP;
    if (net.joined || net.connecting) net.leave();
    net.connecting = true; net.connectingCode = code; net.err = '';
    emitStatus('connecting', code);
    joinP = (async () => {
      let r = null;
      try {
        const t = await loadTrystero();
        net.url = t.url;
        if (net.connectingCode !== code) return { ok: false, err: 'cancelled' };
        r = t.joinRoom({
          appId: MP_APP_ID,
          rtcConfig: MP_RTC_CONFIG,
          relayConfig: { warnOnRelayFailure: false },
        }, code);
        room = r;
        // register every action and listener before any peer can connect
        actSt = r.makeAction('st'); actFr = r.makeAction('fr');
        actHi = r.makeAction('hi'); actEv = r.makeAction('ev');
        actSt.onMessage((d, ctx) => rx('st', d, ctx));
        actFr.onMessage((d, ctx) => rx('fr', d, ctx));
        actHi.onMessage((d, ctx) => rx('hi', d, ctx));
        actEv.onMessage((d, ctx) => rx('ev', d, ctx));
        r.onPeerJoin((ctx) => {
          const id = ctx && ctx.peerId;
          if (room === r && id) addPeer(id);
        });
        r.onPeerLeave((ctx) => {
          const id = ctx && ctx.peerId;
          if (room === r && id) dropPeer(id);
        });
        if (r.onError) r.onError((e) => {
          net.stats.errors++;
          net.stats.lastError = String((e && (e.code || e.message)) || e || '');
        });
        if (r.ready) await r.ready;
        let self = null;
        try { self = await r.getSelf(); } catch (e) { self = null; }
        if (net.connectingCode !== code || room !== r) return { ok: false, err: 'cancelled' };
        net.selfId = String((self && self.peerId) || ('p' + Math.random().toString(36).slice(2, 12)));
        net.userId = String((self && self.userId) || '');
        net.label = peerLabel(net.selfId);
        net.joined = true; net.connecting = false; net.roomId = code; net.err = '';
        lastSt = 0; lastFr = 0; nextSt = 0; pendingFire.clear();
        try {
          const have = r.getPeers ? r.getPeers() : {};
          for (const id of Object.keys(have || {})) addPeer(id);
        } catch {}
        emitStatus('joined', '');
        // introduce ourselves immediately so late joiners spawn without a wait
        startTick();
        net.flushState(performance.now(), true);
        return { ok: true, roomId: code };
      } catch (e) {
        let msg = String((e && e.message) || e || 'network error');
        if (r && room === r) { room = null; try { await r.leave(); } catch (_) {} }
        if (net.connectingCode === code) {
          net.connecting = false; net.joined = false; net.err = msg;
          net.connectingCode = ''; emitStatus('error', msg);
        }
        return { ok: false, err: msg };
      }
    })();
    // A join must never hang the briefing: if the signalling relays do not
    // answer within 15 s the attempt is cancelled and the caller can fall
    // back to single-player.
    return await new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        if (net.connecting && net.connectingCode === code) {
          const r = room; room = null; joinP = null;
          net.connecting = false; net.connectingCode = ''; net.joined = false;
          net.err = 'room connection timed out';
          emitStatus('error', net.err);
          if (r) { try { const p = r.leave(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
        }
        resolve({ ok: false, err: 'room connection timed out' });
      }, TRYSTERO_JOIN_TIMEOUT_MS);
      joinP.then((res) => { if (done) return; done = true; clearTimeout(timer); resolve(res); });
    });
  };

  net.leave = function leave() {
    const old = room; room = null;
    stopTick();
    net.joined = false; net.connecting = false; net.connectingCode = '';
    net.roomId = ''; net.err = '';
    nextSt = 0; lastSt = 0; lastFr = 0;
    actSt = actFr = actHi = actEv = null;
    pendingFire.clear();
    const ids = [...net.peers.keys()];
    net.peers.clear();
    for (const id of ids) { try { h.onPeerLeave(id); } catch (e) { console.error(e); } }
    if (old) { try { const p = old.leave(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
    emitStatus('solo', '');
  };

  net.flushState = function flushState(now, force) {
    if (!net.joined || !actSt) return;
    if (force) {
      nextSt = now + STATE_MS;
    } else {
      if (!nextSt) nextSt = now + STATE_MS;
      if (now < nextSt - 1) return;
      nextSt += STATE_MS;
      // after a long stall (tab switch, GC pause) restart the cadence from now
      if (nextSt < now) nextSt = now + STATE_MS;
    }
    lastSt = now;
    let st = null;
    try { st = h.getState ? h.getState(now) : null; } catch (e) { console.error(e); }
    if (!st) return;
    st.ts = Math.round(now);
    try {
      const p = actSt.send(st);
      if (p && p.catch) p.catch(() => { net.stats.errors++; });
      net.stats.sent++;
      net.stats.lastStateAt = now;
      net.stats.lastStateBytes = JSON.stringify(st).length;
    } catch (e) {}
  };

  // 20 Hz telemetry tick + batched muzzle events.
  net.update = function update(now) {
    if (!net.joined) return;
    net.flushState(now, false);
    if (pendingFire.size && now - lastFr >= 45) {
      lastFr = now;
      for (const [g, n] of pendingFire) {
        try {
          const p = actFr.send({ g, n: Math.min(40, n) });
          if (p && p.catch) p.catch(() => {});
          net.stats.fireSent++;
        } catch (e) {}
      }
      pendingFire.clear();
    }
  };

  net.sendFire = function sendFire(gunId, n) {
    if (!net.joined || !actFr || !n || !gunId) return;
    pendingFire.set(gunId, (pendingFire.get(gunId) || 0) + n);
  };
  net.sendHit = function sendHit(targetId, dmg, gunId, comp) {
    if (!net.joined || !actHi || !targetId) return;
    try {
      const msg = { t: targetId, d: Math.round(dmg * 100) / 100, g: gunId };
      if (comp) msg.c = comp;
      const p = actHi.send(msg, { target: targetId });
      if (p && p.catch) p.catch(() => { net.stats.errors++; });
      net.stats.hits++;
    } catch (e) {}
  };
  net.sendEv = function sendEv(msg) {
    if (!net.joined || !actEv || !msg) return;
    try {
      const p = actEv.send(msg);
      if (p && p.catch) p.catch(() => {});
      net.stats.evSent++;
    } catch (e) {}
  };
  return net;
}
