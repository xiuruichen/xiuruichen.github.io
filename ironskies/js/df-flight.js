/* Iron Skies — 6-DOF rigid-body flight model with model-inversion instructor.
 *
 * The pilot never rotates the airframe directly. A virtual stick sets a bank
 * goal and a flight-path-angle goal; outer loops turn those into desired body
 * rates, inner loops into angular accelerations, and inverse dynamics solves
 * the aileron / elevator / rudder deflections needed to produce them from the
 * airframe's mass, inertia, airspeed and the natural aerodynamic moments at
 * this instant. Control surfaces move at a finite rate, lift and drag follow
 * a polar with a stall blend, and Euler's equations (with gyroscopic coupling)
 * integrate the attitude at 120 Hz substeps independent of frame rate. */
export function createFlight(THREE) {
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const TAU = Math.PI * 2;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const FLIGHT_HZ = 120;

  const _fwd = new THREE.Vector3();
  const _fUp = new THREE.Vector3();
  const _fRight = new THREE.Vector3();
  const _qi = new THREE.Quaternion();
  const _vb = new THREE.Vector3();
  const _vbDir = new THREE.Vector3();
  const _upProj = new THREE.Vector3();
  const _rightProj = new THREE.Vector3();
  const _aeroBody = new THREE.Vector3();
  const _forceBody = new THREE.Vector3();
  const _forceWorld = new THREE.Vector3();
  const _torque = new THREE.Vector3();
  const _gyro = new THREE.Vector3();
  const _Iw = new THREE.Vector3();
  const _dq = new THREE.Quaternion();
  const _axis = new THREE.Vector3();
  const _r0 = new THREE.Vector3();
  const _lvlUp = new THREE.Vector3();
  const _eul = new THREE.Euler();
  // pointer-aim instructor temps
  const _yAxis = new THREE.Vector3(0, 1, 0);
  const _tgtDir = new THREE.Vector3();
  const _hz = new THREE.Vector3();
  const _hup = new THREE.Vector3();
  const _wUpB = new THREE.Vector3();
  const _fBody = new THREE.Vector3();
  const _upProjB = new THREE.Vector3();
  const _lHat = new THREE.Vector3();
  const _axisB = new THREE.Vector3();
  const _gComp = new THREE.Vector3();
  const _rightB = new THREE.Vector3();
  const _vbW = new THREE.Vector3();
  const _omegaV = new THREE.Vector3();
  const _needW = new THREE.Vector3();
  const _viewAxis = new THREE.Vector3();
  const _uRef = new THREE.Vector3();
  const _rRef = new THREE.Vector3();
  const _fP1 = new THREE.Vector3();
  const _fP0 = new THREE.Vector3();
  const _wDem = new THREE.Vector3();
  const _axisAim = new THREE.Vector3();
  const _vHatW = new THREE.Vector3();

  const wrapPi = (a) => {
    while (a > Math.PI) a -= TAU;
    while (a < -Math.PI) a += TAU;
    return a;
  };

  // Attitude read from the airframe quaternion: heading, pitch, flight-path
  // angle and bank against the horizon (+ = right wing down).
  function attitudeOf(p) {
    _fwd.set(0, 0, -1).applyQuaternion(p.quat);
    _fUp.set(0, 1, 0).applyQuaternion(p.quat);
    p.hdg = Math.atan2(_fwd.x, -_fwd.z);
    p.pitch = Math.asin(clamp(_fwd.y, -1, 1));
    const v = p.vel.length();
    p.gamma = v > 1e-3 ? Math.asin(clamp(p.vel.y / v, -1, 1)) : p.pitch;
    _r0.set(-_fwd.z, 0, _fwd.x);
    const l = Math.hypot(_r0.x, _r0.z);
    if (l > 1e-4) {
      _r0.divideScalar(l);
      _lvlUp.crossVectors(_r0, _fwd).normalize();
      p.bank = Math.atan2(_fUp.dot(_r0), _fUp.dot(_lvlUp));
    } else {
      p.bank = 0;
    }
  }

  // Body rates as the pilot reads them (+roll right, +pitch up, +yaw right).
  function ratesOf(p) {
    p.rates.roll = -p.omega.z;
    p.rates.pitch = p.omega.x;
    p.rates.yaw = -p.omega.y;
    return p.rates;
  }

  function aimPlaneAlong(p, dir, speed) {
    const hdg = Math.atan2(dir.x, -dir.z);
    const pitch = Math.asin(clamp(dir.y, -1, 1));
    p.quat.setFromEuler(_eul.set(pitch, -hdg, 0, 'YXZ'));
    p.vel.copy(dir).multiplyScalar(speed);
    p.speed = speed;
    p.viewFwd.copy(dir).normalize(); p.viewInit = true;
    attitudeOf(p);
  }

  // Thrust available along the nose. Props: power / V capped by static thrust.
  // Modern arcade tuning. Give the jet enough excess thrust at corner
  // speed to sustain a break, tapering to the original level-flight limit.
  function thrustOf(p, T, V, thr) {
    if (T.jet) {
      const dry = T.staticThrust * (0.10 + 0.90 * Math.pow(clamp(thr, 0.02, 1.0), 1.15));
      const ab = clamp(p.abFrac || 0, 0, 1);
      const gain = ab * ((T.abMult || 1.7) - 1) * (0.55 + 0.45 * clamp(thr, 0, 1));
      const recovery = 1-smooth(.68,1,V/T.topSpeed);
      const boost = T.mass*4.8*recovery*thr*(T.staticThrust/T.dryThrust);
      return (dry+boost)*(1+gain);
    }
    const P = T.power * (T.idlePower + (1 - T.idlePower) * Math.pow(clamp(thr, 0.01, 1.5), 1.2));
    return Math.min(T.staticThrust, P / Math.max(30, V));
  }

  function stepOnce(p, input, T, dt) {
    const F = T.fcs, m = T.mass, S = T.wingArea, b = T.span, c = T.chord, I = T.inertia;

    // engine spool (+ afterburner light-up lag for jets)
    p.sThr += (input.thr - p.sThr) * (1 - Math.exp(-dt * T.thrRate));
    p.thr = p.sThr;
    const abTarget = T.jet && input.burn ? 1 : 0;
    p.abFrac = (p.abFrac || 0) + (abTarget - (p.abFrac || 0)) * (1 - Math.exp(-dt * (abTarget ? 2.6 : 4.0)));
    if (!T.jet) p.abFrac = 0;
    p.burn = abTarget > 0 && p.abFrac > 0.02;

    // ---------- air data ----------
    const V = Math.max(0.5, p.vel.length());
    const rho = 1.225 * Math.exp(-Math.max(0, p.pos.y) / 8500);
    const qbar = 0.5 * rho * V * V;
    p.speed = V; p.rho = rho; p.qbar = qbar;
    _qi.copy(p.quat).invert();
    _vb.copy(p.vel).applyQuaternion(_qi);           // velocity in body axes
    _vbDir.copy(_vb).divideScalar(V);
    const Vf = Math.max(0, -_vb.z);
    const alpha = Math.atan2(-_vb.y, Math.max(2, Vf));
    const beta = Math.asin(clamp(_vb.x / V, -0.9, 0.9));
    p.alpha = alpha; p.beta = beta;
    const rates = ratesOf(p);
    const gamDot = p._gamInit ? clamp((p.gamma - p._lastGam) / dt, -0.6, 0.6) : 0;
    p._lastGam = p.gamma;

    // ---------- aerodynamic loads ----------
    const qS = qbar * S, qSc = qS * c, qSb = qS * b;
    // Low-speed stall: slower than the speed at which the wing can carry 1 g
    // with the protected lift coefficient, the nose can no longer hold the sky.
    const clProt = Math.min(F.clProtect, F.gLimit * m * T.gravity / Math.max(1, qS));
    const vStall = Math.sqrt(2 * m * T.gravity / Math.max(1e-3, rho * S * Math.max(0.5, clProt)));
    p.vStall = vStall;
    const aoaSt = smooth(T.alphaStall - 0.03, T.alphaStall + T.stallBlend, alpha);
    const lowSt = smooth(1.045, 0.95, V / vStall);
    const st = Math.max(aoaSt, lowSt);
    const stalled = st > 0.035 && V > 8;
    p.stalled = stalled;
    p.buffet = stalled ? clamp(st * 0.85 + Math.max(0, 1.05 - V / vStall) * 0.5, 0.2, 1) : 0;
    const CL = (T.CL0 + T.CLalpha * alpha) * (1 - T.stallDrop * st);
    const AR = b * b / S;
    // Use the same induced drag for forces and the instructor's load cap.
    const authority=T.jet ? clamp((p.sThr-.6)*1.9,0,.72)+.28*p.abFrac : 0;
    const kInd = (T.jet ? .33-.09*authority : 1) / (Math.PI*T.oswald*AR);
    const CD = T.CD0 + CL*CL*kInd + T.stallDrag*st;
    const CY = -T.CYbeta * beta;
    // Extra lift authority models powered high-angle turns in the modern game.
    const liftQ=qS*(1+authority*(.28+Math.min(.16,Math.max(0,m/S-420)/2200)));
    const L = liftQ * CL, D = qS * CD, Ys = qS * CY;
    p.gLoad = L / (m * T.gravity);
    if (p.dbg) { p.dbg.D = D; p.dbg.CD = CD; }

    // ---------- attitude in the world frame ----------
    _fwd.set(0, 0, -1).applyQuaternion(p.quat);
    _fUp.set(0, 1, 0).applyQuaternion(p.quat);
    _fRight.set(1, 0, 0).applyQuaternion(p.quat);

    // ---------- instructor: pointer-following fly-by-wire (virtual stick) ----------
    // The pointer is a stick in the pilot's own frame, never a camera ray:
    //   x > 0 rolls the lift vector right and holds a right turn (bank-to-turn),
    //   y > 0 pulls the nose up, y < 0 pushes it down.
    // Pointer down always drops the nose, pointer right always turns right, and
    // centred the wings roll level and the flight path holds. The pointer alone
    // never rolls the aircraft past the bank cap (no flipping over); A/D are the
    // manual roll control for deliberate rolls, loops and inverted flight.
    // Bank / load are commanded, not pursued through the camera, so the feel
    // is identical in chase and cockpit views and cannot spiral or invert.
    const px = clamp(input.x || 0, -1, 1), py = clamp(input.y || 0, -1, 1);
    const rollIn = clamp(input.roll || 0, -1, 1);
    const PUR = F.pursuit;
    const g0 = T.gravity;

    // load-factor and AoA protection at this dynamic pressure
    const clG = F.gLimit * m * g0 / Math.max(1, liftQ);
    const clMax = Math.min(F.clProtect, clG);
    const alphaMax = Math.min(T.alphaStall * F.alphaLimit, (clMax - T.CL0) / T.CLalpha);
    const clNeg = -F.gNeg * m * g0 / Math.max(1, liftQ);
    const alphaMin = Math.max(-0.46 * T.alphaStall, (clNeg - T.CL0) / T.CLalpha);
    const nAvail = Math.max(0.2, (liftQ * clMax) / m * 0.95 / g0);
    const nNegAvail = Math.min(nAvail, F.gNeg * 0.94);
    const vRef = Math.max(45, V);

    // sustainable load: the pull at which drag matches thrust at this speed.
    // At high speed the full instantaneous load is available; as speed falls
    // toward the stall the pull is blended back to the sustainable value, so
    // a held turn settles into a steady level turn instead of bleeding energy
    // into the stall.
    const thrNow = thrustOf(p, T, V, p.thr);
    const clSus = Math.sqrt(Math.max(0, (thrNow * 0.98 / Math.max(1, qS) - T.CD0) / kInd));
    const nSus = Math.min(0.92 * nAvail, Math.max(1.05, liftQ * clSus / (m * g0)));
    const energy = smooth(PUR.vLo * vStall, PUR.vHi * vStall, V);
    const nCap = nSus + (nAvail - nSus) * Math.min(1,energy+.36*authority);

    // Aim instructor: the pointer circle is where the guns are aimed. The view
    // trails the nose (first-order lag), the pointer picks a ray off the view
    // centre, and the nose (gun line) slews straight onto that ray -- the sight
    // converges onto the circle within a fraction of a second and stays there,
    // in chase and cockpit views alike. Because the view keeps trailing the
    // nose while the pointer is held off centre, the aim ray keeps rotating and
    // the aircraft keeps turning at a rate set by the pointer offset. x turns
    // right, y pulls the nose up and a negative y pushes it down, in the
    // pilot's horizon frame from any bank. The wing banks and loads so the
    // flight path follows the aim ray, inside its g / AoA envelope. A/D is the
    // manual roll control for deliberate rolls and inverted flight.
    _fwd.set(0, 0, -1).applyQuaternion(p.quat);
    _fUp.set(0, 1, 0).applyQuaternion(p.quat);
    if (!p.viewInit || p.snapView) { p.viewFwd.copy(_fwd); p.viewInit = true; p.snapView = false; }
    _vHatW.copy(p.vel).divideScalar(V);                      // unit velocity
    // horizon frame of the nose heading (pitch / yaw rates)
    _hz.set(_fwd.x, 0, _fwd.z);
    if (_hz.lengthSq() < 1e-4) {
      _fRight.set(1, 0, 0).applyQuaternion(p.quat); _hz.set(-_fRight.z, 0, _fRight.x);
    }
    if (_hz.lengthSq() < 1e-6) _hz.set(0, 0, -1); else _hz.normalize();
    _hz.crossVectors(_hz, _yAxis).normalize();
    _hup.set(0, 1, 0);

    // reference frame perpendicular to the flight path: u = up-ish, r = right-ish
    _uRef.copy(_yAxis).addScaledVector(_vHatW, -_vHatW.y);
    let cosGv = _uRef.length();
    if (cosGv > 0.02) {
      _uRef.divideScalar(cosGv);
      _rRef.crossVectors(_vHatW, _uRef).normalize();
    } else {
      cosGv = 0.02;
      _rRef.set(1, 0, 0).applyQuaternion(p.quat);
      _rRef.addScaledVector(_vHatW, -_rRef.dot(_vHatW));
      if (_rRef.lengthSq() < 1e-4) _rRef.set(1, 0, 0);
      _rRef.normalize();
      _uRef.crossVectors(_rRef, _vHatW).normalize();
    }
    const nNegEff = Math.max(0.04, -(T.CL0 + T.CLalpha * alphaMin) * liftQ / (m * g0) * 0.90);

    // largest fraction of a rotation w the wing can follow: the specific force
    // the wing would need to swing the flight path at w (acceleration normal
    // to the flight path plus the weight) must stay inside the envelope the
    // wing can actually reach: a pull up to nCap along the lift line (banked
    // up to bankMax either side of the vertical), or a negative-g push up to
    // nNegEff when the demand points straight down with the wings level
    const thCap = Math.max(0.1, Math.min(Math.PI - 0.05, PUR.bankMax));
    const fitTurn = (w) => {
      _fP1.crossVectors(w, p.vel).divideScalar(g0);
      _fP1.addScaledVector(_vHatW, -_fP1.dot(_vHatW));       // acceleration normal to the flight path
      _fP0.copy(_yAxis).addScaledVector(_vHatW, -_vHatW.y);  // gravity compensation, normal to the flight path
      _fP1.add(_fP0);
      const mag = _fP1.length();
      if (mag < 1e-6) return 1;
      const upn = _fP1.dot(_uRef), side = _fP1.dot(_rRef);
      const theta = Math.atan2(side, upn);                   // direction of demand off the vertical
      if (p.dbg) { p.dbg.fitTh = theta; p.dbg.fitMag = mag; p.dbg.fitUp = upn; p.dbg.fitSide = side; }
      const pushAvail = upn < 0 ? nNegEff * (-upn) / mag : 0;
      // steeper-than-thSwitch downward demand: the wings stay (nearly) level and push
      if (upn < 0 && p.pushMode && Math.abs(theta) > 2.1) return clamp(pushAvail / mag, 0, 1);
      const cosDiff = Math.cos(theta - clamp(theta, -thCap, thCap));
      const pullAvail = cosDiff > 0 ? nCap * 0.99 * cosDiff : 0;
      const pushComp = upn < 0 ? nNegEff * (-upn) / mag : 0;
      return clamp(Math.max(pullAvail, pushComp) / mag, 0, 1);
    };
    // --- view: chases the nose with a first-order lag; the chase rate is the
    // turn feed-forward that keeps the sight on the pointer circle in a turn
    _viewAxis.crossVectors(p.viewFwd, _fwd);
    const sv = _viewAxis.length(), cv = p.viewFwd.dot(_fwd);
    _wDem.set(0, 0, 0);                                      // capped view turn rate (world)
    if (sv > 1e-6) {
      const angV = Math.atan2(sv, cv);
      _viewAxis.divideScalar(sv);                            // axis turning the view toward the nose
      const sV = fitTurn(_wDem.copy(_viewAxis).multiplyScalar(angV * (1+.5*authority) / PUR.viewLag));
      _wDem.multiplyScalar(sV);
      if (dt > 0) {
        _dq.setFromAxisAngle(_viewAxis, _wDem.length() * dt);
        p.viewFwd.applyQuaternion(_dq).normalize();
        if (p.viewFwd.y > 0.998) { p.viewFwd.y = 0.998; p.viewFwd.normalize(); }
        else if (p.viewFwd.y < -0.998) { p.viewFwd.y = -0.998; p.viewFwd.normalize(); }
      }
    }

    // --- aim ray through the pointer circle off the view centre
    const kAng = Math.tan(PUR.aimAngle);
    _rightB.crossVectors(p.viewFwd, _yAxis);
    if (_rightB.lengthSq() < 1e-6) _rightB.set(1, 0, 0); else _rightB.normalize();
    _lHat.crossVectors(_rightB, p.viewFwd).normalize();      // view up
    let effX = px, effY = py;
    if (input.aimDir) {
      _tgtDir.copy(input.aimDir).normalize();
      // the same pointer cone applies to a direct aim direction (AI pilot):
      // express it in circle units so "straight down" pushes with the wings level.
      // The cone is a rotation demand, not a plain projection: a target far
      // off the nose (even dead astern) still gets a full-deflection pull in
      // its direction instead of fading to zero as it crosses the six o'clock
      const hx = _tgtDir.dot(_rightB), hy = _tgtDir.dot(_lHat), hz = _tgtDir.dot(p.viewFwd);
      const hl = Math.hypot(hx, hy);
      const angErr = Math.atan2(hl, hz);
      const magA = Math.min(1, Math.tan(Math.min(angErr, 1.45)) / kAng);
      if (hl > 1e-4) { effX = (hx / hl) * magA; effY = (hy / hl) * magA; }
      else { effX = 0; effY = hz < 0 ? 1 : 0; }
      _tgtDir.copy(p.viewFwd).addScaledVector(_rightB, effX * kAng).addScaledVector(_lHat, effY * kAng).normalize();
    } else if (input.aimPt) {
      // the pointer circle selects a world point along the camera ray; the
      // nose aims from the aircraft at that point (no camera parallax)
      _tgtDir.copy(input.aimPt).sub(p.pos);
      if (_tgtDir.lengthSq() < 1) _tgtDir.copy(p.viewFwd); else _tgtDir.normalize();
      effX = _tgtDir.dot(_rightB) / kAng;
      effY = _tgtDir.dot(_lHat) / kAng;
    } else {
      _tgtDir.copy(p.viewFwd).addScaledVector(_rightB, px * kAng).addScaledVector(_lHat, py * kAng).normalize();
    }
    // rotation vector from the gun line (nose) onto the aim ray
    _axisAim.crossVectors(_fwd, _tgtDir);
    const sn = _axisAim.length(), cn = _fwd.dot(_tgtDir);
    const aimErr = sn > 1e-6 ? Math.atan2(sn, cn) : 0;
    if (sn > 1e-6) _axisAim.multiplyScalar(aimErr / sn); else _axisAim.set(0, 0, 0);

    // --- flight path: follow the view turn and pull the flight path onto the
    // aim ray (capped by the wing's load envelope so the aim point never outruns it)
    _omegaV.copy(_wDem).addScaledVector(_axisAim, PUR.kPath);
    const _fitS = fitTurn(_omegaV); const _wPre = _omegaV.length();
    _omegaV.multiplyScalar(_fitS);                // flight-path rotation (world)

    // --- specific force the wing must supply, normal to the flight path
    _needW.crossVectors(_omegaV, p.vel).divideScalar(g0);
    _needW.addScaledVector(_vHatW, -_needW.dot(_vHatW));
    _needW.addScaledVector(_uRef, cosGv);
    const side = _needW.dot(_rRef), upn = _needW.dot(_uRef);
    const pushing = upn < 0.02;
    // bank target: the lift line onto the demanded force. A mostly-down push
    // keeps the wings level and pushes with negative g; a clearly sideways push
    // rolls past the vertical into a diving pull (never a full roll-over)
    let bankRaw;
    if (!pushing) {
      p.pushMode = false;
      bankRaw = clamp(Math.atan2(side, Math.max(upn, 0.04)), -thCap, thCap);
    } else {
      // demand points below the horizon: a mostly-down push keeps the wings
      // level (banked just enough the other way for any sideways part) and
      // pushes with negative g; a clearly sideways downward demand instead
      // banks past the vertical (up to bankMax) and pulls into a diving turn,
      // because a pull can deliver far more force than a negative-g push
      const th = Math.atan2(side, upn);                      // |th| in (pi/2, pi]
      const sgn = th >= 0 ? 1 : -1;
      // a pointer held in the downward cone pushes with the wings level; any
      // sideways component banks over into a diving pull instead
      p.pushMode = effY < -0.2 && Math.abs(effX) < 0.35 * Math.abs(effY);
      bankRaw = p.pushMode && Math.abs(th) > 2.2 ? th - sgn * Math.PI : clamp(th, -thCap, thCap);
    }
    const bankDes = clamp(bankRaw, -PUR.bankMax, PUR.bankMax);

    // roll loop: shortest path to the commanded bank, damped so it settles on
    // the bank without overshooting it (no accidental roll-over). A/D is the
    // manual roll control: it overrides the bank loop, may roll the aircraft
    // all the way over and keep rolling.
    const bankErr = wrapPi(bankDes - p.bank);
    let rollRateDes;
    if (Math.abs(rollIn) > 0.05) {
      rollRateDes = rollIn * F.roll.rateMax * 0.8;
    } else {
      // rate limit with a braking curve into the target bank so the roll
      // arrives without sailing past it
      const rrCap = Math.min(F.roll.rateMax*(1+.18*authority), Math.sqrt(2 * (1+.33*authority) * PUR.rollBrake * Math.abs(bankErr)) + 0.04);
      rollRateDes = Math.abs(bankErr) < PUR.rollDead ? 0
        : clamp(PUR.kRoll * bankErr - PUR.kd * rates.roll, -rrCap, rrCap);
    }

    // load command: projection of the demanded normal force on the actual lift
    // line. A banked wing never goes below a small positive load (it unloads
    // and falls); a level wing may push with negative g
    const bankedLift = Math.abs(Math.sin(p.bank)) > 0.12;
    const nProj = side * Math.sin(p.bank) + upn * Math.cos(p.bank);
    const nCmd = bankedLift ? clamp(nProj, PUR.nFloor, nCap) : clamp(nProj, -nNegEff, nCap);
    const n0 = clamp(cosGv / Math.max(0.2, Math.cos(p.bank)), -nNegEff, nCap);

    const liftDes = nCmd * m * g0;
    const alphaDes = clamp(((liftDes / Math.max(1, liftQ)) - T.CL0) / T.CLalpha, alphaMin, alphaMax);

    // desired body rates: the velocity turns at the flight-path rotation, the
    // nose adds a fast slew onto the aim ray, and the angle-of-attack loop
    // rotates the nose onto the lift line the load needs (in body axes)
    _fBody.copy(_omegaV).applyQuaternion(_qi);
    _axisAim.applyQuaternion(_qi);
    const alphaDotDes = clamp(F.pitch.ka * (alphaDes - alpha), -F.pitch.alphaRateMax, F.pitch.alphaRateMax);
    const pitchRateDes = clamp(_fBody.x + PUR.kAim * _axisAim.x + alphaDotDes, -F.pitch.rateMax, F.pitch.rateMax);
    const yawRateDes = clamp(-_fBody.y - PUR.kAim * _axisAim.y + PUR.kBeta * beta, -F.yaw.rateMax, F.yaw.rateMax);
    p.ff.roll = 0; p.ff.pitch = _fBody.x; p.ff.yaw = -_fBody.y;
    const wPitch = _fBody.x, wYaw = -_fBody.y;
    const viewRate = _wDem.length();
    p.aimTheta = aimErr; p.rollErr = bankErr; p.wCmd = Math.hypot(wPitch, wYaw);
    if (p.dbg) Object.assign(p.dbg, { pushM: p.pushMode ? 1 : 0, effX, effY, th: Math.atan2(side, upn), nCmd, n0, nAvail, nSus, nCap, energy, bankDes, bankErr, wCmd: p.wCmd, wYaw, wPitch, aimErr, viewRate, viewLag: sv > 1e-6 ? Math.atan2(sv, cv) : 0, alphaMin, nNegEff, wF: _omegaV.length(), _wDem: _wDem.length(), fitS: _fitS, wPre: _wPre, needMag: _needW.length(), needSide: side, needUp: upn, wPar: _omegaV.dot(_vHatW), wPerp: _omegaV.clone().addScaledVector(_vHatW, -_omegaV.dot(_vHatW)).length(), CL, st, lowSt, qS, alphaMax, clMax, gamRef: p.gamRef, gamDot });

    // inner loops: desired angular accelerations
    let aRoll = clamp(2 * F.roll.zeta * F.roll.wn * (rollRateDes - rates.roll), -32, 32);
    let aPitch = clamp(2 * F.pitch.zeta * F.pitch.wn * (pitchRateDes - rates.pitch), -26, 26);
    const aYaw = clamp(2 * F.yaw.zeta * F.yaw.wn * (yawRateDes - rates.yaw), -14, 14);

    // envelope protection overrides the pilot right at the AoA / load limits
    p.limiter = 1;
    const overA = alpha - alphaMax;
    const underA = alphaMin - alpha;
    if (overA > 0) {
      const k = clamp(1 - overA * 60, 0, 1);
      if (aPitch > 0) aPitch *= k;
      aPitch = Math.min(aPitch, -70 * overA - 6.0 * Math.max(0, rates.pitch));
      p.limiter = k;
    } else if (underA > 0) {
      const k = clamp(1 - underA * 60, 0, 1);
      if (aPitch < 0) aPitch *= k;
      aPitch = Math.max(aPitch, 70 * underA - 6.0 * Math.min(0, rates.pitch));
      p.limiter = k;
    }

    // ---------- inverse dynamics -> surface commands ----------
    const phat = rates.roll * b / (2 * Math.max(12, V));
    const qhat = rates.pitch * c / (2 * Math.max(12, V));
    const rhat = rates.yaw * b / (2 * Math.max(12, V));
    const da0 = p.ctrl.roll, de0 = p.ctrl.pitch, dr0 = p.ctrl.yaw;
    const ClNat = T.Clbeta * beta + T.Clp * phat + T.Clr * rhat;
    const CmNat = T.Cm0 + T.Cmalpha * alpha + T.Cmq * qhat + T.Cmstall * st;
    const CnNat = T.Cnbeta * beta + T.Cnp * phat + T.Cnr * rhat + T.Cnda * (da0 * T.defl.aileron);
    const MxNat = qSc * CmNat;
    const MyNat = -qSb * CnNat;
    const MzNat = -qSb * ClNat;
    _Iw.set(I.pitch * p.omega.x, I.yaw * p.omega.y, I.roll * p.omega.z);
    _gyro.crossVectors(p.omega, _Iw);
    const MxNeed = I.pitch * aPitch + _gyro.x - MxNat;
    const MyNeed = I.yaw * (-aYaw) + _gyro.y - MyNat;
    const MzNeed = I.roll * (-aRoll) + _gyro.z - MzNat;
    const mxPer = qSc * T.Cmde * T.defl.elevator;
    const myPer = -qSb * T.Cndr * T.defl.rudder;
    const mzPer = -qSb * T.Clda * T.defl.aileron;
    const deCmd = clamp(mxPer > 1 ? MxNeed / mxPer : 0, -1, 1);
    const drCmd = clamp(myPer < -1 ? MyNeed / myPer : 0, -1, 1);
    const daCmd = clamp(mzPer < -1 ? MzNeed / mzPer : 0, -1, 1);
    p.cmd.roll = daCmd; p.cmd.pitch = deCmd; p.cmd.yaw = drCmd;

    // actuator lag (finite surface travel rate)
    const ka = 1 - Math.exp(-dt * T.actRate);
    p.ctrl.roll += (daCmd - p.ctrl.roll) * ka;
    p.ctrl.pitch += (deCmd - p.ctrl.pitch) * ka;
    p.ctrl.yaw += (drCmd - p.ctrl.yaw) * ka;

    // ---------- forces ----------
    _upProj.set(0, 1, 0).addScaledVector(_vbDir, -_vbDir.y);
    if (_upProj.lengthSq() < 1e-6) _upProj.set(0, 1, 0); else _upProj.normalize();
    _rightProj.set(1, 0, 0).addScaledVector(_vbDir, -_vbDir.x);
    if (_rightProj.lengthSq() < 1e-6) _rightProj.set(1, 0, 0); else _rightProj.normalize();
    _aeroBody.copy(_upProj).multiplyScalar(L)
      .addScaledVector(_vbDir, -D)
      .addScaledVector(_rightProj, Ys);
    const thrust = thrustOf(p, T, V, p.thr);
    if (p.dbg) { p.dbg.T = thrust; p.dbg.thr = p.thr; p.dbg.vStall = vStall; p.dbg.lowSt = lowSt; p.dbg.ab = p.abFrac; }
    // thrust acts along the body centreline (-Z in body axes, as _aeroBody is)
    _forceBody.copy(_aeroBody);
    _forceBody.z -= thrust;

    // ---------- moments / rotation ----------
    const Cl = T.Clda * (p.ctrl.roll * T.defl.aileron) + T.Clbeta * beta + T.Clp * phat + T.Clr * rhat;
    const Cm = T.Cm0 + T.Cmalpha * alpha + T.Cmde * (p.ctrl.pitch * T.defl.elevator) + T.Cmq * qhat + T.Cmstall * st;
    const Cn = T.Cnbeta * beta + T.Cnp * phat + T.Cnr * rhat
      + T.Cndr * (p.ctrl.yaw * T.defl.rudder) + T.Cnda * (p.ctrl.roll * T.defl.aileron);
    _torque.set(qSc * Cm, -qSb * Cn, -qSb * Cl);
    _Iw.set(I.pitch * p.omega.x, I.yaw * p.omega.y, I.roll * p.omega.z);
    _gyro.crossVectors(p.omega, _Iw);
    p.omega.x += ((_torque.x - _gyro.x) / I.pitch) * dt;
    p.omega.y += ((_torque.y - _gyro.y) / I.yaw) * dt;
    p.omega.z += ((_torque.z - _gyro.z) / I.roll) * dt;
    const wLen = p.omega.length();
    if (wLen > 1e-9) {
      _axis.copy(p.omega).divideScalar(wLen);
      _dq.setFromAxisAngle(_axis, wLen * dt);
      p.quat.multiply(_dq).normalize();
    }

    // ---------- translation ----------
    _forceWorld.copy(_forceBody).applyQuaternion(p.quat);
    _forceWorld.y -= m * T.gravity;
    if (p.dbg) { const upw = _upProj.clone().applyQuaternion(p.quat); p.dbg.fwx = _forceWorld.x / m; p.dbg.fwy = _forceWorld.y / m; p.dbg.fwz = _forceWorld.z / m; p.dbg.L = L; p.dbg.mass = m; p.dbg.sub = dt; p.dbg.upw = [upw.x, upw.y, upw.z]; p.dbg.vbb = [_vbDir.x, _vbDir.y, _vbDir.z]; p.dbg.fb = [_forceBody.x / m, _forceBody.y / m, _forceBody.z / m]; p.dbg.pitch = p.pitch; }
    p.vel.addScaledVector(_forceWorld, dt / m);
    p.pos.addScaledVector(p.vel, dt);
    p.speed = p.vel.length();
    attitudeOf(p);
  }

  function stepFlight(p, input, T, dt) {
    const n = Math.max(1, Math.ceil(dt * FLIGHT_HZ - 1e-9));
    const h = dt / n;
    for (let i = 0; i < n; i++) stepOnce(p, input, T, h);
  }

  // Fresh rigid-body state (without scene objects).
  function newBody() {
    return {
      pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(),
      omega: new THREE.Vector3(), speed: 0, thr: 0.8, sThr: 0.8, burn: false, abFrac: 0,
      ctrl: { roll: 0, pitch: 0, yaw: 0 }, cmd: { roll: 0, pitch: 0, yaw: 0 },
      rates: { roll: 0, pitch: 0, yaw: 0 }, ff: { roll: 0, pitch: 0, yaw: 0 },
      alpha: 0, beta: 0, bank: 0, pitch: 0, hdg: 0, gamma: 0,
      gLoad: 1, stalled: false, buffet: 0, vStall: 50, qbar: 0, rho: 1.225, limiter: 1,
      gamRef: 0, _lastGam: 0, _gamInit: false,
      viewFwd: new THREE.Vector3(0, 0, -1), viewInit: false, snapView: false, pushMode: false,
      dbg: {},
    };
  }

  return { attitudeOf, ratesOf, aimPlaneAlong, stepOnce, stepFlight, newBody, wrapPi, clamp, smooth, FLIGHT_HZ };
}
