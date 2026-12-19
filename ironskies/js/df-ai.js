/* Iron Skies - opposing pilot.
 * The enemy flies through exactly the same 6-DOF instructor as the player:
 * the AI only moves a virtual stick and pulls the trigger. It reads the fight
 * in three dimensions: lead pursuit with an imperfect gunnery solution, lag
 * pursuit and yo-yos to stop overshooting, defensive break turns and scissors
 * when an attacker gets on its six, extensions to reset energy, and a varied
 * opening bounce chosen before each sortie. No physics or DOM dependencies. */

export function createAI(THREE) {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const wrapPi = (a) => {
    while (a > Math.PI) a -= TAU;
    while (a < -Math.PI) a += TAU;
    return a;
  };

  const V = () => new THREE.Vector3();
  const _toT = V(), _dir = V(), _fwd = V(), _right = V(), _up = V(), _tFwd = V();
  const _lead = V(), _goalPt = V(), _goal = V(), _sol = V(), _aim = V(), _err = V(), _tmp = V();
  const _rel = V(), _relV = V(), _hr = V();
  const _worldUp = new THREE.Vector3(0, 1, 0);

  function newPilot(skill, opts = {}) {
    const s = opts.seed != null ? opts.seed : (Math.random() * 1e9) >>> 0;
    return {
      skill: clamp(skill || 0.8, 0.45, 1),
      state: 'engage', stateT: 0, opening: true,
      seed: (s | 1) >>> 0,
      sx: 0, sy: 0, turnSide: 1, yoT: 0, yo: 0, aimSm: V(), aimInit: false,
      aimT: 0, ex: 0.4, ey: 0.2, ez: 0.1,
      burst: 0, burstCd: 0.6 + Math.random() * 0.7, fireLock: opts.fireLock != null ? opts.fireLock : 0.9,
      evadeT: 1.8, evadeSide: 1, evadeDive: false, jinkT: 0,
      lastDef: -9, lastHitT: -9, seenHits: 0, extendT: 1.5,
      extendHdg: 0, extendPhase: 0, extendElev: 0, extendStart: -9,
      fire: false, aligned: false, dist: 0, sixDot: 0, noseDot: 0, targetState: 'engage',
      attackMinT: 3, attackMaxT: 8, spoilT: 0, lastFireT: -9, passSide: 1, evadeChain: 0, ej: 0.7, onSolT: 0,
      tAx: 0, tAy: 0, tAz: 0, tvx: 0, tvy: 0, tvz: 0, tvInit: false, burn: false,
      debugGoal: { x: 0, y: -1, z: 0 },
    };
  }

  function rnd(P, a, b) {
    P.seed = (Math.imul(P.seed, 1664525) + 1013904223) >>> 0;
    const u = P.seed / 4294967296;
    return a == null ? u : a + (b - a) * u;
  }

  function enter(P, s) {
    if (P.state === s) return;
    P.state = s;
    P.stateT = 0;
    P.burst = 0;
    if (s === 'evade') P.evadeChain = 0;
  }

  // extension away from the fight: the heading is captured once, at entry, and
  // held (a steering loop that re-aims at the live velocity vector never
  // converges and turns the "run" into an endless maximum-g spiral).
  //   zoom:  a climbing turn off the pass (pitchback) flown until the speed
  //          has bled, then a straight level run for the rest of the timing
  //   flat:  a straight full-power run with a small course offset
  function enterExtend(P, bot, time, zoom, side, dur) {
    let vx = bot.vel.x, vz = bot.vel.z;
    if (vx * vx + vz * vz < 16) {
      _tmp.set(0, 0, -1).applyQuaternion(bot.quat);
      vx = _tmp.x; vz = _tmp.z;
    }
    const base = Math.atan2(vx, -vz);
    enter(P, 'extend');
    P.extendZoom = !!zoom;
    P.extendSide = side;
    P.extendHdg = base + side * (zoom ? 0.80 : 0.26);
    P.extendPhase = zoom ? 1 : 0;      // 1 = still in the climbing pitchback
    P.extendElev = zoom ? 0.44 : -0.03;
    P.extendT = dur != null ? dur : zoom ? 1.5 + rnd(P) * 0.6 : 1.7 + rnd(P) * 0.9;
    P.extendStart = time;
  }

  const _spawn = { pos: V(), dir: V(), speed: 0 };

  // Relative opening geometry (metres along the player's nose, right wing and up).
  const OPENINGS = {
    headon_high:   { f: 1550, r: 300,  u: 540,  speed: 174, lead: 0.90, label: 'HIGH HEAD-ON' },
    bounce_high:   { f: -780, r: 280,  u: 540,  speed: 222, lead: 1.25, label: 'HIGH BOUNCE' },
    beam_cross:    { f: 180,  r: 1750, u: 320,  speed: 168, lead: 0.50, label: 'BEAM CROSSING' },
    low_climb:     { f: 1400, r: 280,  u: -380, speed: 176, lead: 0.92, label: 'LOW CLIMBER' },
    bounce_close:  { f: -560, r: -140, u: 300,  speed: 212, lead: 1.12, label: 'CLOSE BOUNCE' },
    front_quarter: { f: 930,  r: 640,  u: 660,  speed: 190, lead: 1.00, label: 'FRONT QUARTER' },
    headon_offset: { f: 1300, r: -460, u: 130,  speed: 180, lead: 0.94, label: 'OFFSET HEAD-ON' },
    rear_low:      { f: -620, r: 240,  u: -150, speed: 208, lead: 1.18, label: 'LOW REAR' },
  };
  const PATTERNS = Object.keys(OPENINGS);

  const _bF = V(), _bR = V(), _bU = V();
  function openingSpawn(pattern, player, out) {
    const o = OPENINGS[pattern] || OPENINGS.headon_high;
    const res = out || _spawn;
    _bF.set(0, 0, -1).applyQuaternion(player.quat);
    _bR.set(1, 0, 0).applyQuaternion(player.quat);
    _bU.set(0, 1, 0).applyQuaternion(player.quat);
    res.pos.copy(player.pos)
      .addScaledVector(_bF, o.f).addScaledVector(_bR, o.r).addScaledVector(_bU, o.u);
    res.pos.y = Math.max(res.pos.y, 260);
    const d = res.pos.distanceTo(player.pos);
    const ft = d / Math.max(50, o.speed);
    // head-on starts (target ahead): point the nose right at the bandit so the
    // opening is a clean firing pass; tail / beam starts lead the target so the
    // opening converges on its future position
    const lf = o.f > 0 ? 0.12 : o.lead * 0.86;
    _tmp.copy(player.pos).addScaledVector(player.vel, ft * lf);
    res.dir.copy(_tmp).sub(res.pos).normalize();
    res.speed = o.speed;
    res.pattern = pattern;
    res.label = o.label;
    return res;
  }

  function think(P, ctx) {
    const bot = ctx.bot, tgt = ctx.target, T = ctx.T, tT = ctx.tT;
    const dt = Math.min(ctx.dt, 0.05), time = ctx.time;
    const ceil = ctx.ceiling || 4500;
    if (ctx.forceState) enter(P, ctx.forceState);
    P.stateT += dt;
    if (ctx.hits != null && ctx.hits > P.seenHits) { P.seenHits = ctx.hits; P.lastHitT = time; }
    const justHit = time - P.lastHitT < 0.22;

    const toT = _toT.subVectors(tgt.pos, bot.pos);
    const dist = Math.max(0.01, toT.length());
    const dir = _dir.copy(toT).divideScalar(dist);
    const fwd = _fwd.set(0, 0, -1).applyQuaternion(bot.quat);
    const right = _right.set(1, 0, 0).applyQuaternion(bot.quat);
    const up = _up.set(0, 1, 0).applyQuaternion(bot.quat);
    const tFwd = _tFwd.set(0, 0, -1).applyQuaternion(tgt.quat);
    const sixDot = tFwd.dot(dir);                // +1: bot on target's six, -1: bot in front of target
    const noseDot = fwd.dot(dir);
    const lat = dir.dot(right);
    // horizon right of the current heading: breaks and extensions are flown in
    // the world's horizontal plane so they mean the same thing upright or inverted
    const hRight = _hr.set(-fwd.z, 0, fwd.x);
    if (hRight.lengthSq() < 1e-4) hRight.copy(right); else hRight.normalize();
    P.dist = dist; P.sixDot = sixDot; P.noseDot = noseDot;
    const targetAlive = !tgt.dead && !tgt.splashed && !ctx.targetDead;
    P.targetState = targetAlive ? P.state : 'cruise';

    P.aimT -= dt;
    if (P.aimT <= 0) {
      P.aimT = 0.40 + 0.60 * rnd(P);
      P.ex = rnd(P, -1, 1); P.ey = rnd(P, -1, 1); P.ez = rnd(P, -1, 1);
      // most holds are a decent sight picture, now and then the aim is off
      // by a full bead (a burst that walks across the target instead of on it)
      P.ej = 0.30 + 0.95 * rnd(P) * rnd(P);
    }
    // gunnery wander: a human pilot's aim point drifts around the solution,
    // holding one offset for a fraction of a second before it wanders again
    // tracking gets harder when the bandit is pulling hard across the sight
    // (line-of-sight rotation): a fighter flying straight is a far easier
    // target than one in a maximum-rate break
    _relV.subVectors(tgt.vel, bot.vel);
    const losP = _tmp.copy(dir).multiplyScalar(_relV.dot(dir));
    const losRate = _relV.sub(losP).length() / dist;
    const trackHard = 1 + 0.45 * clamp(losRate / 0.26, 0, 1);
    const errA = ((1 - P.skill) * 0.070 + 0.008) * trackHard * (P.state === 'evade' ? 1.5 : 1) * (0.55 + 0.65 * (P.ej || 0.7));
    const err = _err.set(P.ex, P.ey * 0.75, P.ez).normalize().multiplyScalar(errA);
    // bandit acceleration (a hard turn), smoothed: the lead has to allow for
    // the bandit curving away during the round's flight time
    if (!P.tvInit) { P.tvx = tgt.vel.x; P.tvy = tgt.vel.y; P.tvz = tgt.vel.z; P.tvInit = true; }
    const invDt = 1 / Math.max(dt, 0.008);
    const ax = clamp((tgt.vel.x - P.tvx) * invDt, -80, 80);
    const ay = clamp((tgt.vel.y - P.tvy) * invDt, -80, 80);
    const az = clamp((tgt.vel.z - P.tvz) * invDt, -80, 80);
    P.tvx = tgt.vel.x; P.tvy = tgt.vel.y; P.tvz = tgt.vel.z;
    const kA = 0.22;
    P.tAx += (ax - P.tAx) * kA; P.tAy += (ay - P.tAy) * kA; P.tAz += (az - P.tAz) * kA;

    /* ---------------------------------------------------- state machine */
    // terrain: start the pull-out while there is still height for the turn
    // radius (a fast jet-fighter diving at the sea needs several hundred metres)
    const lowPred = bot.pos.y + bot.vel.y * 2.6;
    const lowAltUrgent = (bot.pos.y < 260 && bot.vel.y < -9) || (lowPred < 330 && bot.vel.y < -20);
    const tooSlow = bot.speed < bot.vStall * 1.24 || (bot.speed < 0.5 * T.topSpeed && bot.gamma > 0.34);
    if (P.state !== 'recover' && (tooSlow || lowAltUrgent) && (P.state !== 'evade' || lowPred < 230 || bot.pos.y < 240)) enter(P, 'recover');

    // he is behind us only when we are flying away from him and he is still
    // coming after us: closing head-on (bot.vel toward the bandit) is not a
    // defensive situation, and neither is the moment just after a merge when
    // the bandit's nose is still pointing at the spot we just left while he
    // flies on away from us (no immediate threat, keep the pass going)
    // (while extending the run is kept unless the bandit is right on top of us:
    // breaking into an evade at long range just turns the run into a spiral)
    const defRange = P.state === 'extend' ? 270 : 480;
    const defThreat = targetAlive && dist < defRange && sixDot < -0.36 && bot.vel.dot(dir) < 30 &&
      tgt.vel.dot(dir) < -0.06 * tgt.speed;
    const canReact = time > 0.85 && P.state !== 'recover';
    if (canReact && P.state !== 'evade') {
      const cooldown = bot.hullFrac != null && bot.hullFrac < 0.45 ? 1.5 : 3.0;
      if (defThreat && time - P.lastDef > cooldown &&
          (justHit || rnd(P) < dt * (1.4 + 2.8 * P.skill))) {
        enter(P, 'evade');
        P.evadeT = 1.2 + rnd(P) * (1.3 - 0.5 * P.skill);
        const fresh = lat > 0.10 ? -1 : lat < -0.10 ? 1 : (rnd(P) < 0.5 ? 1 : -1);
        // commit to the break direction for a few seconds (a bank reversal
        // costs more than a second of turning, so flipping every evade just
        // rocks the wings without going anywhere)
        P.evadeSide = P.lastEvadeSide && time - P.lastEvadeT < 4 ? (rnd(P) < 0.75 ? P.lastEvadeSide : fresh) : fresh;
        P.lastEvadeSide = P.evadeSide; P.lastEvadeT = time;
        P.evadeDive = bot.pos.y > 1500 && dist > 430 && rnd(P) < 0.38;
        P.jinkT = 0.85 + rnd(P) * 0.4;
        P.lastDef = time;
      } else if (justHit && dist < (P.state === 'extend' ? 300 : 700) && time - P.lastDef > 1.2 && rnd(P) < dt * 6 &&
                 !(noseDot > 0.8 && sixDot < 0.35)) {
        // (not when the nose is already on him in a head-on pass: trading
        // rounds with the bandit is the whole point of the pass, not a cue
        // to break off before the burst lands)
        enter(P, 'evade');
        P.evadeT = 1.0 + rnd(P) * 0.7;
        P.evadeSide = P.lastEvadeSide && time - P.lastEvadeT < 4 ? (rnd(P) < 0.7 ? P.lastEvadeSide : -P.lastEvadeSide) : (lat > 0 ? -1 : 1);
        P.lastEvadeSide = P.evadeSide; P.lastEvadeT = time;
        P.evadeDive = false; P.jinkT = 0.8; P.lastDef = time;
      }
    }

    if (P.state === 'recover') {
      if (P.stateT > 0.6 && bot.speed > Math.max(bot.vStall * 1.42, T.topSpeed * 0.56) && bot.pos.y > 360 && bot.gamma > -0.38) enter(P, 'engage');
    } else if (P.state === 'evade') {
      if (P.stateT > P.evadeT) {
        // at most a couple of reversals, and only while the attacker is still
        // close and the fighter still has the speed to break; then unload and
        // re-engage (a break that never ends bleeds the last of the energy and
        // leaves it hanging on the propeller while the attacker flies away)
        const stillClose = defThreat && dist < 480;
        if (stillClose && (P.evadeChain || 0) < 1 && bot.speed > bot.vStall * 1.55 && rnd(P) < 0.4) {
          P.evadeChain = (P.evadeChain || 0) + 1;
          P.evadeT = 0.9 + rnd(P) * 0.9;
          P.evadeSide = -P.evadeSide; P.jinkT = 0.4; P.lastDef = time; P.stateT = 0;
        } else {
          P.evadeChain = 0;
          P.lastDef = time;
          if (targetAlive && sixDot < 0.05 && dist < 950) {
            // still on the defensive: run out of the turning circle for a
            // couple of seconds (opening the range and building speed) before
            // reversing back for the merge, instead of turning in the same
            // circle as the pursuer
            enterExtend(P, bot, time, false, P.evadeSide || 1, 2.1 + rnd(P) * 1.0);
          } else enter(P, 'engage');
        }
      }
    } else if (P.state === 'extend') {
      // the zoom phase of a pitchback ends as soon as the speed is spent (or
      // the climb gets high); the rest of the extension is a straight run
      if (P.extendPhase === 1 && (bot.speed < bot.vStall * 2.35 || bot.pos.y > Math.min(2500, ceil - 700))) {
        P.extendPhase = 0;
        P.extendT = Math.max(P.extendT, P.stateT + 0.9);
      }
      if (P.stateT > P.extendT) enter(P, 'engage');
      else if (targetAlive && P.extendPhase !== 1 && P.stateT > 0.9 && sixDot > 0.28 && dist < 900) enter(P, 'engage');
    } else if (P.state === 'attack') {
      const closingNow = tgt.vel.dot(dir) - bot.vel.dot(dir);
      // the shot is gone once the pipper has been off the bandit for a while
      // (a hard break that the nose cannot follow) -> break off and reset
      // (solAng is refreshed below; use last frame's value here)
      const solPrev = P.solAng || 0;
      if (dist < 500 && (solPrev > 0.22 || noseDot < 0.60)) P.spoilT += dt;
      else P.spoilT = Math.max(0, P.spoilT - dt * 2.5);
      const spoiled = P.spoilT > 1.2 && dist < 620;
      const recentFire = P.lastFireT != null && time - P.lastFireT < 1.6;
      // carry the pass through: stay behind a bandit in the pipper and keep
      // the bursts going until the shot is spoiled, the pass overshoots, or
      // the pass has run its course (then extend and come round for a merge)
      // instead of either breaking off mid-approach or gluing onto the six
      // (an overtake only matters when the fighter is genuinely faster than the
      // bandit: a slower pursuer whose nose is simply swung off the target has
      // a positive closing rate too, and must not be thrown out of the pass)
      const fasterBy = bot.speed - tgt.speed;
      const overshoot = (fasterBy > 8 && dist < 90 + fasterBy * 6 && closingNow > 12 && sixDot > 0.2) ||
        (dist < 110 && closingNow > 40 && fasterBy > 4) ||
        (dist < 330 && sixDot < 0.12 && closingNow > 140);
      // a long stern chase (> 520 m) is not a "pass": keep closing until the
      // bandit is inside firing range before breaking off
      const passDone = P.stateT > P.attackMaxT && dist < 520 && !(recentFire && solPrev < 0.12 && dist > 260);
      // stalemate breaker: a turning chase that has run past its time box
      // without getting rounds off is not a firing pass -- unload and reset
      const stale = P.stateT > P.attackMaxT + 1.2 && !recentFire && solPrev > 0.16;
      if (overshoot) {
        // shot through the pass: zoom-climb off the speed of the dive, then
        // turn back down onto him (extend pulls the nose up and bleeds the
        // speed into height, so the reversal is short and starts above him)
        enterExtend(P, bot, time, true,
          lat > 0.05 ? 1 : lat < -0.05 ? -1 : (P.passSide || (rnd(P) < 0.5 ? 1 : -1)), 2.4 + rnd(P) * 0.8);
        P.passSide = -(P.extendSide || 1);
      } else if (spoiled || stale || (passDone && P.stateT > P.attackMinT)) {
        const side = P.passSide || (rnd(P) < 0.5 ? 1 : -1);
        // a spoiled / timed-out chase opens the range with a straight run of
        // 2.5-3.5 s: long enough to really separate before the merge
        enterExtend(P, bot, time, !stale && bot.speed > T.topSpeed * 0.95 && dist < 420, side,
          stale ? 2.5 + rnd(P) * 1.0 : 2.0 + rnd(P) * 1.0);
        P.passSide = -side;
      } else if (noseDot < 0.12 || dist > 1800) enter(P, 'engage');
    } else if (P.state === 'engage') {
      // only commit to the firing pass when the nose is actually pointed near
      // the bandit (sixDot alone flips attack on while the nose is 140 deg off)
      const noseOn = noseDot > 0.35 || (P.solAng || 0) < 1.15;
      if (targetAlive && sixDot > 0.34 && dist < 1300 && noseOn) {
        enter(P, 'attack');
        P.attackMinT = 3.0 + rnd(P) * 1.5;
        P.attackMaxT = 4.6 + rnd(P) * 2.0 + 1.5 * P.skill;
        P.spoilT = 0;
      } else if (targetAlive && P.stateT > 3.0 && time - P.lastFireT > 1.0 && (P.solAng || 0) > 0.30 &&
                 ((dist > 320 && dist < 1150 && sixDot > 0.15 && tgt.vel.dot(dir) - bot.vel.dot(dir) < 70 && noseDot < 0.5) ||
                  (dist > 850 && (P.solAng || 0) > 0.50 && noseDot < 0.35))) {
        // turned back but still not round on the bandit (a turning fight or
        // being chased), or trailing him a kilometre out: unload and run
        // straight for a few seconds, then come back for a fresh merging pass
        // rather than orbiting on the same circle
        enterExtend(P, bot, time, false, rnd(P) < 0.5 ? 1 : -1, 2.8 + rnd(P) * 1.0);
      } else if (targetAlive && P.stateT > 4.6 + 1.6 * ((P.seed % 97) / 97) && dist < 950 && dist > 260 && (P.solAng || 0) > 0.42 && P.noseDot < 0.35 &&
                 sixDot < 0.3 && time - P.lastFireT > 1.5) {
        // still in front of him / in a turning fight with no shot after a long
        // spell: unload; a fast fighter zooms up over the pass, a slow one runs
        enterExtend(P, bot, time, bot.speed > T.topSpeed * 1.02 && dist < 420, rnd(P) < 0.5 ? 1 : -1, 2.6 + rnd(P) * 0.9);
      }
    }

    /* ------------------------------------------------------------ steering */
    let thr = 1, chaseDip = 0;
    const goal = _goal; // desired direction of travel (world)

    // pursuit aim point shared by engage / attack
    // exact lead for the round the guns fire: it leaves at muzzle speed (no
    // inherited aircraft velocity) and drops under gravity, so the intercept
    // time solves |rel + tgtVel t| = muzzle t and the aim point is raised by
    // the drop over that flight (same solution the player's sight uses)
    const mz = T.muzzle;
    const rel = _rel.subVectors(tgt.pos, bot.pos);
    const relV = _relV.copy(tgt.vel);
    const qA = Math.max(1, mz * mz - relV.lengthSq());
    const qB = rel.dot(relV);
    const leadFull = (qB + Math.sqrt(Math.max(0, qB * qB + qA * rel.lengthSq()))) / qA;
    _lead.copy(rel).addScaledVector(relV, leadFull);   // lead point relative to the bot
    _lead.y += 0.5 * 4.2 * leadFull * leadFull;
    // allow for the bandit's turn over the flight time (half a t^2 of his
    // current acceleration; zero for a bandit flying straight)
    { const tA = Math.min(leadFull, 2.5), tA2 = 0.5 * tA * tA;
      _lead.x += P.tAx * tA2; _lead.y += P.tAy * tA2; _lead.z += P.tAz * tA2; }
    // firing solution direction (from bot) including the pilot's aim wander
    _sol.copy(_lead).addScaledVector(err, dist).normalize();
    const solAng = Math.acos(clamp(fwd.dot(_sol), -1, 1));
    P.solAng = solAng; P.errA = errA;

    if (P.state === 'recover') {
      // unload onto a fixed shallow dive (or a gentle climb when low), wings level
      thr = 1;
      goal.set(fwd.x, 0, fwd.z);
      if (goal.lengthSq() < 0.01) goal.set(0, 0, -1);
      goal.normalize();
      let wantGam = bot.pos.y > 1500 ? -0.34 : bot.pos.y > 600 ? -0.18 : bot.pos.y > 380 ? -0.04 : 0.16;
      if (bot.vel.y < -22 && lowPred < 430) wantGam = 0.30;   // dive recovery: climb away
      goal.multiplyScalar(Math.cos(wantGam));
      goal.y = Math.sin(wantGam);
    } else if (P.state === 'evade') {
      // break across the attacker's nose; at close range reverse and slice to spoil his shot
      const side = P.evadeSide;
      if (dist < 330) {
        P.jinkT -= dt;
        if (P.jinkT <= 0) {
          P.jinkT = 0.75 + 0.6 * rnd(P);
          if (rnd(P) < 0.68) P.evadeSide = -P.evadeSide;
          P.lastEvadeSide = P.evadeSide; P.lastEvadeT = time;
        }
        const slice = Math.sin(time * 4.6 + (P.seed % 13));
        goal.set(0, 0, 0)
          .addScaledVector(fwd, 0.22)
          .addScaledVector(hRight, P.evadeSide * 1.05)
          .addScaledVector(_worldUp, (P.evadeDive ? -0.14 : 0.10) + 0.24 * (slice > 0.15 ? 1 : -0.35));
      } else if (dist > 540) {
        // attacker still far behind: a break that stays level (no zoom climb)
        goal.set(0, 0, 0)
          .addScaledVector(fwd, 0.30)
          .addScaledVector(hRight, side * 0.92)
          .addScaledVector(_worldUp, P.evadeDive ? -0.18 : 0.02);
      } else {
        goal.set(0, 0, 0)
          .addScaledVector(fwd, 0.16)
          .addScaledVector(hRight, side)
          .addScaledVector(_worldUp, P.evadeDive ? -0.30 : 0.24 + 0.10 * Math.sin(time * 2.6 + P.seed % 9));
      }
      goal.normalize();
      // a hard break bleeds speed fast: once the fighter is getting slow, stop
      // climbing and let the nose fall out of the break so it accelerates away
      const vRelE = bot.speed / Math.max(1, T.topSpeed);
      if (vRelE < 0.66) { goal.y = Math.min(goal.y, -0.08); goal.normalize(); }
      if (bot.pos.y < 420) { goal.y = Math.max(goal.y, 0.35); goal.normalize(); }
      thr = bot.speed > tgt.speed + 8 && bot.pos.y > 700 ? 0.25 : 1;
    } else if (P.state === 'extend') {
      // extension: open the range with full power and reset the fight.
      //  - after a pass (extendZoom): a pitchback -- pull the nose up and round
      //    while the speed is still high, converting the zoom into height and
      //    reversing inside the bandit's turn so the fight resumes with height
      //    and a short re-engagement instead of a wide flat arc that leaves
      //    everyone a kilometre apart;
      //  - otherwise (breaking off a turning fight): a level acceleration run
      //    with a gentle drift to one side, then turn back for the merge
      // fixed course captured at entry: level run, or the climbing pitchback
      // turn while zooming; as the nose comes onto the captured course the
      // aircraft settles instead of chasing its own velocity vector
      const zooming = P.extendPhase === 1;
      const elev = zooming ? P.extendElev : -0.03;
      const ch = Math.cos(elev);
      goal.set(Math.sin(P.extendHdg || 0) * ch, Math.sin(elev), -Math.cos(P.extendHdg || 0) * ch);
      if (bot.pos.y < 500) { goal.y = Math.max(goal.y, 0.22); goal.normalize(); }
      thr = 1;
    } else {
      // engage: pure pursuit (fly at the bandit, not at a far-off firing lead).
      // attack: blend into the firing solution as the nose comes onto it, so the
      // aircraft settles behind and on the pipper instead of diving under it.
      // in attack, blend into the firing lead as the nose comes onto it; on a
      // head-on / front-quarter pass (sixDot low) fly right at the bandit so the
      // nose tracks him through the merge instead of chasing a far-off lead point
      // (front pass: fly at the bandit out of range, then swing onto the gun
      // solution as he closes inside firing range so the burst is on the pipper)
      // attack: fly the firing solution itself once the nose is anywhere near
      // it (only easing back to a partial lead while still swinging round)
      const lf = P.state === 'attack'
        ? 1 - 0.30 * clamp(solAng / 0.45, 0, 1)
        : sixDot < 0.2 ? 0.08 + 0.92 * clamp((1350 - dist) / 500, 0, 1)
        : 0.30 + 0.40 * P.skill;
      // aim point in the world: the bandit's position at intercept, raised by
      // the round's drop over that flight
      const tl = Math.min(leadFull, 3.0) * lf;
      P.dbgLead = leadFull; P.dbgTl = tl; P.dbgLf = lf;
      _goalPt.copy(tgt.pos).addScaledVector(tgt.vel, tl);
      _goalPt.y += 0.5 * 4.2 * tl * tl;
      const closing = (tgt.vel.dot(dir) - bot.vel.dot(dir)); // + = bot closing on target
      P.yoT -= dt;
      if (P.state !== 'attack') {
        // high yo-yo when overshooting from above, low yo-yo when energy-poor
        if (sixDot > 0.5 && dist < 430 && closing > 10) {
          _goalPt.addScaledVector(_worldUp, 40 + clamp(closing * 1.4, 0, 90));
          _goalPt.addScaledVector(tgt.vel, -0.10);
        }
      } else {
        // a little lag + height only while still swinging onto the solution,
        // sized to the range (a fixed metre offset would park the pipper beside
        // the bandit at close range); once the nose is near, fly the solution
        const targetRate = Math.hypot(tgt.rates.roll, tgt.rates.pitch, tgt.rates.yaw);
        if (dist < 420 && targetRate > 0.20 && solAng > 0.14 && closing > 4) {
          _goalPt.addScaledVector(tgt.vel, -0.11).addScaledVector(_worldUp, 0.055 * dist);
        }
      }
      _goalPt.addScaledVector(err, dist * 0.9);
      if (bot.pos.y < 520) _goalPt.y = Math.max(_goalPt.y, bot.pos.y + 230);
      if (bot.pos.y < 330) _goalPt.y = Math.max(_goalPt.y, bot.pos.y + 420);
      if (bot.pos.y > ceil) _goalPt.y = Math.min(_goalPt.y, ceil - 240);
      goal.subVectors(_goalPt, bot.pos);
      if (goal.lengthSq() < 1) goal.copy(fwd);
      goal.normalize();
      // throttle discipline: ease off when closing fast at close range so the
      // firing position is held instead of blown through, and shed a big
      // speed excess inside the fight (a slower fighter turns inside the
      // bandit while a 190 m/s fighter sails past on a radius twice as wide);
      // out of gun range, always keep full power
      // (only when we are the one behind the bandit: a defender wants every
      // knot of energy to break away and turn back)
      if (sixDot > 0.15) {
        if (dist < 340 && closing > 8) thr = closing > 30 ? 0.42 : closing > 16 ? 0.58 : 0.78;
        else if (dist < 640 && bot.speed - tgt.speed > 12) thr = 0.45;
        if (bot.speed > T.topSpeed * 1.15 && dist < 500) thr = Math.min(thr, 0.3);
      } else if (bot.speed > T.topSpeed * 1.15 && dist < 650) thr = 0.65;

      // the aim ray is the gun line (the nose) itself: the instructor swings the
      // nose onto this direction and tows the flight path after it, so the lead
      // point computed above goes straight in with no angle-of-attack offset
      goal.normalize();
      // a stern chase out of gun range: only climb as steeply as the wing's
      // current energy allows, so a slow pursuer dips its nose and accelerates
      // instead of hanging on the prop trying to match the bandit's altitude
      const distH = Math.hypot(rel.x, rel.z);
      if ((P.state === 'engage' || P.state === 'attack') && sixDot > 0.15 &&
          bot.pos.y > 650 && bot.pos.y < tgt.pos.y + 80 &&
          (distH > 650 || (P.state === 'engage' && distH > 420))) {
        // energy chase: climb only as steeply as the speed can pay for.  Above
        // corner speed the excess buys altitude (a zoom that closes the height
        // gap); near corner speed the cap falls to the sustained climb, and
        // below it the nose dips to rebuild speed.  Inside firing range the
        // nose simply flies the gun solution
        const vCorner = bot.vStall * 2.7;
        const gyCap = clamp(0.08 + (bot.speed - vCorner) * 0.024, -0.14, 0.5);
        if (goal.y > Math.sin(gyCap)) chaseDip = Math.max(chaseDip, Math.asin(clamp(goal.y, -1, 1)) - gyCap);
      }
      if (chaseDip > 0) {
        // trade height for speed while the bandit is still out of reach: fly
        // the line of sight tilted down so the wing can keep accelerating
        const gy = Math.asin(clamp(goal.y, -1, 1));
        const wantY = Math.sin(gy - chaseDip);
        const kxz = Math.hypot(goal.x, goal.z) || 1;
        const kk = Math.sqrt(Math.max(0.01, 1 - wantY * wantY)) / kxz;
        goal.x *= kk; goal.z *= kk; goal.y = wantY;
      }
    }

    // desired nose (gun line) direction -> aim ray for the instructor. The
    // instructor banks the wing, pulls/pushes the load, protects the envelope
    // and converges the nose onto the ray; the AI only adds a pilot reaction
    // lag (smooth rotation of the aim direction toward the wanted one) and
    // terrain / ceiling / energy guards on that direction.
    if (bot.pos.y < 360) {
      const u = clamp((360 - bot.pos.y) / 240, 0, 1);
      if (bot.vel.y < 2 || bot.pos.y < 260) goal.y = Math.max(goal.y, 0.30 + 0.65 * u);
    }
    if (bot.pos.y < 130) goal.y = Math.max(goal.y, 0.92);
    if (bot.pos.y > ceil) goal.y = Math.min(goal.y, -0.25);
    if (P.state === 'recover') goal.y = clamp(goal.y, -0.34, 0.22);
    else {
      // energy protection: only climb as steeply as the engine can hold.  The
      // corner speed is about 2.7 stall speeds, so below that a climbing turn
      // just bleeds the wing mushy; easing the climb (and finally nosing down
      // a little) keeps the fighter turning inside its best-rate band
      const vRel = bot.speed / Math.max(1, T.topSpeed);
      let maxClimb = 0.42;
      if (vRel < 0.96) maxClimb = 0.34;
      if (vRel < 0.86) maxClimb = 0.24;
      if (vRel < 0.76) maxClimb = 0.12;
      if (vRel < 0.66) maxClimb = 0.02;
      if (vRel < 0.58) maxClimb = -0.08;
      if (bot.speed < bot.vStall * 1.3) maxClimb = Math.min(maxClimb, -0.04);
      // never trade the last of the height for speed
      if (bot.pos.y < 380) maxClimb = Math.max(maxClimb, 0.12);
      if (goal.y > maxClimb) {
        // cap the climb angle while keeping the goal's azimuth (a nearly
        // vertical goal falls back to the current heading's horizontal line)
        let hx = goal.x, hz = goal.z;
        if (Math.hypot(hx, hz) < 1e-3) { hx = fwd.x; hz = fwd.z; }
        if (Math.hypot(hx, hz) < 1e-3) { hx = 0; hz = -1; }
        const kh = Math.sqrt(Math.max(0, 1 - maxClimb * maxClimb)) / Math.hypot(hx, hz);
        goal.set(hx * kh, maxClimb, hz * kh);
      }

      // energy protection: on the back side of the power curve, ease the nose
      // toward the flight path (unload the wing) so the turn demand cannot
      // bleed the last of the speed, and hold full power
      // (thresholds sit above the alpha / speed of an ordinary maximum-rate
      // turning fight, so the guard only steps in when the wing is really
      // mushing -- easing every turn would keep the nose off the bandit)
      const g2 = clamp((0.80 - vRel) / 0.22, 0, 1);
      // mushing at a high angle of attack: ease the nose back toward the flight
      // path instead of dragging the wing through a maximum-g pull
      const aE = bot.speed < bot.vStall * 2.6 ? clamp((bot.alpha - 0.19) / 0.10, 0, 1) : 0;
      const ease = Math.max(g2, aE * 0.8);
      P.dbgEase = ease; P.dbgAE = aE; P.dbgG2 = g2;
      if (ease > 0.01) {
        const vd = _tmp.copy(bot.vel);
        if (vd.lengthSq() > 1) {
          vd.normalize();
          goal.lerp(vd, 0.6 * ease);
          // never pull far above the flight path: level or dive out to regain
          // speed (and never above the energy climb cap)
          goal.y = Math.min(goal.y, maxClimb, Math.max(vd.y + 0.2 * (1 - ease), maxClimb < 0 ? maxClimb : 0));
          goal.normalize();
        }
        thr = 1;
      }
    }
    if (goal.lengthSq() < 1e-4) goal.copy(fwd);
    goal.normalize();
    const lag = 1 - Math.exp(-dt * (7.0 + 6.0 * P.skill));
    if (!P.aimInit) { P.aimSm.copy(goal); P.aimInit = true; }
    else {
      const dotA = clamp(P.aimSm.dot(goal), -1, 1);
      const angA = Math.acos(dotA);
      if (angA > 1e-4) {
        _aim.crossVectors(P.aimSm, goal);
        if (_aim.lengthSq() < 1e-8) P.aimSm.copy(goal);
        else P.aimSm.applyAxisAngle(_aim.normalize(), angA * lag).normalize();
      }
    }
    // the old stick readouts are kept for the trace harnesses: sx/sy now hold
    // the smoothed aim direction and the legacy turn rate limit is still used
    P.sx = P.aimSm.x; P.sy = P.aimSm.y;
    const gh = Math.hypot(goal.x, goal.z);
    if (gh > 0.02) {
      const dHdg = wrapPi(Math.atan2(goal.x, -goal.z) - bot.hdg);
      if (Math.abs(dHdg) > 0.08) P.turnSide = Math.sign(dHdg);
    }

    /* ------------------------------------------------------------- guns */
    P.fire = false;
    P.aligned = false;
    // effective gunnery range: the guns reach further, but a pilot does not
    // spray at a manoeuvring fighter a kilometre away (the round takes over a
    // second to get there and the lead is stale before it leaves the muzzle)
    const fireRange = Math.min(600, Math.max(...T.guns.map((g) => g.range)) * 0.72);
    const canShoot = targetAlive && P.state !== 'recover' && P.state !== 'evade' && time > P.fireLock;
    P.burstCd -= dt;
    if (canShoot && dist < fireRange && dist > 40) {
      const tol = Math.atan2(tT.hitRadius * 0.7 + 1.2, dist) + 0.006;
      P.aligned = solAng < tol;
      // the pilot's own aim wander (errA) is part of solAng, so the trigger
      // window has to be wider than the raw dispersion cone or most snapshots
      // are judged "off target" and never fired
      const sprayTol = Math.max(tol * 2.2, 0.045);
      // head-on and front-quarter passes are fleeting: open up a little earlier
      const trigTol = sixDot < 0.25 ? Math.max(tol * 3.0, 0.062) : Math.max(tol * 2.2, 0.052);
      // the sight has to settle on the solution for a moment before the
      // trigger goes (no instant snapshot as the nose sweeps through)
      P.onSolT = solAng < trigTol && noseDot > 0.8 ? (P.onSolT || 0) + dt : 0;
      if (P.burst <= 0 && P.onSolT > 0.11 && P.burstCd <= 0) {
        P.burst = 0.32 + 0.40 * rnd(P) + 0.20 * P.skill;
        P.burstCd = 0.34 + (0.80 - 0.45 * P.skill) + 0.26 * rnd(P);
      }
      if (P.burst > 0) {
        P.burst -= dt;
        if (solAng < sprayTol && noseDot > 0.86) { P.fire = true; P.lastFireT = time; }
      }
    } else {
      P.onSolT = 0;
      if (P.burst > 0) P.burst = Math.max(0, P.burst - dt);
    }
    if (P.state === 'extend' && dist < 430 && solAng < 0.05 && canShoot) P.fire = true;

    P.debugGoal.x = goal.x; P.debugGoal.y = goal.y; P.debugGoal.z = goal.z;
    P.dbgSol = [_sol.x, _sol.y, _sol.z]; P.dbgLeadV = [_lead.x, _lead.y, _lead.z];
    P.dbgGoalSol = Math.acos(clamp(goal.dot(_sol), -1, 1));
    P.dbgAimSol = Math.acos(clamp(P.aimSm.dot(_sol), -1, 1));
    P.noseToGoal = Math.acos(clamp(fwd.dot(goal), -1, 1));
    P.velToGoal = Math.acos(clamp(bot.vel.clone().normalize().dot(goal), -1, 1));
    P.bankToGoal = wrapPi(Math.atan2(goal.x, -goal.z) - bot.hdg);
    P.goalElev = Math.asin(clamp(goal.y, -1, 1));
    // jets light the afterburner when they need to run or close: extending,
    // breaking off an evade, or chasing a bandit at long range (never while
    // slow-turning on the back side of the power curve)
    P.burn = !!(T.jet && bot.speed < T.topSpeed * (T.abMult || 1.7) * 0.94 &&
      (P.state === 'extend' || (P.state === 'evade' && bot.speed > bot.vStall * 1.7) ||
       ((P.state === 'engage' || P.state === 'attack') && sixDot > 0.2 && dist > 520 && bot.pos.y > 420)));
    return { aimDir: P.aimSm, thr, fire: P.fire, burn: P.burn };
  }

  return { newPilot, think, openingSpawn, PATTERNS, OPENINGS };
}
