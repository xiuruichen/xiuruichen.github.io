// Shared formula helpers used identically by the server (real simulation),
// the client (live preview) and the test suite: validation, cleaning, and
// conversion of typed formulas to LaTeX (Desmos-style typesetting via KaTeX).

const MAX_LENGTH = 120;
const MAX_NODES = 300;

const ALLOWED_SYMBOLS = ['x', 'pi', 'e', 'tau', 'phi', 'Infinity', 'NaN', 'true', 'false'];

const ALLOWED_FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot',
  'asin', 'acos', 'atan', 'atan2',
  'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'exp', 'log', 'log10', 'log2', 'sqrt', 'cbrt',
  'abs', 'floor', 'ceil', 'round', 'sign',
  'max', 'min', 'mod', 'pow', 'hypot',
]);

/** Normalises user input before parsing: allows `**` for powers and `y = ...`. */
function cleanFormula(formula) {
  return String(formula).replace(/\*\*/g, '^').replace(/^\s*y\s*=\s*/, '');
}

function validateTree(node) {
  let count = 0;
  const walk = (n) => {
    if (++count > MAX_NODES) throw new Error('Function too complex.');
    switch (n.type) {
      case 'ConstantNode':
        return;
      case 'ParenthesisNode':
        return walk(n.content);
      case 'OperatorNode':
        return n.args.forEach(walk);
      case 'SymbolNode':
        if (!ALLOWED_SYMBOLS.includes(n.name)) {
          throw new Error(`Unknown symbol "${n.name}" — only x and constants like pi are allowed.`);
        }
        return;
      case 'FunctionNode':
        if (!ALLOWED_FUNCTIONS.has(n.fn.name)) {
          throw new Error(`Function "${n.fn.name}" is not allowed.`);
        }
        return n.args.forEach(walk);
      default:
        throw new Error('That expression is not allowed (no assignments, conditionals, etc.).');
    }
  };
  walk(node);
}

/**
 * Returns a parse(formula) -> { evaluate({x}) } factory bound to the given
 * mathjs instance. Throws human-readable errors for anything disallowed.
 */
function createScopedParser(mathjs) {
  return function parse(formula) {
    if (typeof formula !== 'string' || !formula.trim()) {
      throw new Error('Enter a function of x.');
    }
    if (formula.length > MAX_LENGTH) {
      throw new Error(`Function too long (max ${MAX_LENGTH} characters).`);
    }
    const cleaned = cleanFormula(formula);
    let node;
    try {
      node = mathjs.parse(cleaned);
    } catch (err) {
      throw new Error('Could not understand that function.');
    }
    validateTree(node);
    const code = node.compile();
    return {
      evaluate(scope) {
        const v = code.evaluate(scope);
        // Complex numbers, matrices, etc. count as "undefined here".
        return typeof v === 'number' ? v : undefined;
      },
    };
  };
}

// ---------------------------------------------------------------------------
// Desmos-style LaTeX conversion
// Typed AST from mathjs -> LaTeX: stacked fractions, exponents, radicals,
// |absolute values|, upright sin/cos/ln, × 10^n scientific notation, etc.
// ---------------------------------------------------------------------------

const SYMBOL_TEX = {
  x: 'x',
  pi: '\\pi',
  tau: '\\tau',
  e: 'e',
  phi: '\\phi',
  Infinity: '\\infty',
  NaN: '\\mathrm{NaN}',
  true: '1',
  false: '0',
};

const FUNCTION_TEX = {
  sin: '\\sin',
  cos: '\\cos',
  tan: '\\tan',
  sec: '\\sec',
  csc: '\\csc',
  cot: '\\cot',
  asin: '\\arcsin',
  acos: '\\arccos',
  atan: '\\arctan',
  atan2: '\\operatorname{atan2}',
  sinh: '\\sinh',
  cosh: '\\cosh',
  tanh: '\\tanh',
  asinh: '\\operatorname{arsinh}',
  acosh: '\\operatorname{arcosh}',
  atanh: '\\operatorname{artanh}',
  log: '\\ln',
  log10: '\\log_{10}',
  log2: '\\log_{2}',
  min: '\\min',
  max: '\\max',
  mod: '\\operatorname{mod}',
  hypot: '\\operatorname{hypot}',
  pow: '\\operatorname{pow}',
  round: '\\operatorname{round}',
  sign: '\\operatorname{sign}',
  exp: '\\exp',
};

function formatNumberTex(n) {
  const s = String(n);
  const m = s.match(/^(-?[\d.]+)e([+-]?\d+)$/i);
  if (m) {
    const mant = m[1];
    const lead = mant === '1' ? '' : mant === '-1' ? '-' : mant + '\\times ';
    return `${lead}10^{${Number(m[2])}}`;
  }
  return s;
}

function nodePrec(node) {
  if (node.type !== 'OperatorNode') return 9; // atoms, calls, parentheses
  switch (node.fn) {
    case 'add':
    case 'subtract':
      return 1;
    case 'multiply':
    case 'divide':
    case 'mod':
      return 2;
    case 'unaryMinus':
    case 'unaryPlus':
      return 3;
    case 'pow':
      return 4;
    default:
      return 2;
  }
}

function isUnary(node) {
  return (
    node.type === 'OperatorNode' && (node.fn === 'unaryMinus' || node.fn === 'unaryPlus')
  );
}

function nodeToLatex(node) {
  switch (node.type) {
    case 'ConstantNode':
      return formatNumberTex(node.value);
    case 'SymbolNode':
      return SYMBOL_TEX[node.name] || node.name;
    case 'ParenthesisNode':
      return `\\left(${nodeToLatex(node.content)}\\right)`;
    case 'FunctionNode':
      return functionToLatex(node);
    case 'OperatorNode':
      return operatorToLatex(node);
    default:
      throw new Error('Unsupported expression');
  }
}

function functionToLatex(node) {
  const name = node.fn.name;
  const args = node.args.map(nodeToLatex);
  const a = args[0];
  switch (name) {
    case 'sqrt':
      return `\\sqrt{${a}}`;
    case 'cbrt':
      return `\\sqrt[3]{${a}}`;
    case 'abs':
      return `\\left|${a}\\right|`;
    case 'floor':
      return `\\left\\lfloor ${a} \\right\\rfloor`;
    case 'ceil':
      return `\\left\\lceil ${a} \\right\\rceil`;
    case 'exp':
      return `e^{${a}}`;
    default: {
      const fn = FUNCTION_TEX[name] || `\\operatorname{${name}}`;
      return `${fn}\\left(${args.join(',\\,')}\\right)`;
    }
  }
}

function operatorToLatex(node) {
  const fn = node.fn;

  if (fn === 'unaryMinus' || fn === 'unaryPlus') {
    const child = node.args[0];
    const inner = nodeToLatex(child);
    const sign = fn === 'unaryMinus' ? '-' : '+';
    const needsParens =
      child.type === 'OperatorNode' &&
      (nodePrec(child) <= 1 || isUnary(child));
    return needsParens ? `${sign}\\left(${inner}\\right)` : sign + inner;
  }

  const [a, b] = node.args;
  const ta = nodeToLatex(a);
  const tb = nodeToLatex(b);
  const p = nodePrec(node);
  const pa = nodePrec(a);
  const pb = nodePrec(b);

  switch (fn) {
    case 'add': {
      const L = pa < p ? `\\left(${ta}\\right)` : ta;
      const R = pb < p ? `\\left(${tb}\\right)` : tb;
      return `${L} + ${R}`;
    }
    case 'subtract': {
      const L = pa < p ? `\\left(${ta}\\right)` : ta;
      const R = pb <= p || isUnary(b) ? `\\left(${tb}\\right)` : tb;
      return `${L} - ${R}`;
    }
    case 'multiply': {
      const implicit = node.implicit === true;
      const L = isUnary(a) ? `\\left(${ta}\\right)` : pa < p ? `\\left(${ta}\\right)` : ta;
      const R = isUnary(b) ? `\\left(${tb}\\right)` : pb < p ? `\\left(${tb}\\right)` : tb;
      if (!implicit) return `${L} \\cdot ${R}`;
      // implicit multiplication: tight after a number (2x, 3sin(x)),
      // tight before brackets (x(x+1), 3(1-x)), thin space otherwise.
      if (a.type === 'ConstantNode') return `${L}${R}`;
      if (b.type === 'ParenthesisNode' && (a.type === 'SymbolNode' || a.type === 'FunctionNode')) {
        return `${L}${R}`;
      }
      if (a.type === 'SymbolNode' && b.type === 'SymbolNode') return `${L}${R}`;
      return `${L}\\,${R}`;
    }
    case 'divide':
      return `\\frac{${ta}}{${tb}}`;
    case 'pow': {
      // exponent braces already group visually; the base may need parentheses
      const atomBase =
        a.type === 'ParenthesisNode' ||
        a.type === 'FunctionNode' ||
        a.type === 'SymbolNode' ||
        a.type === 'ConstantNode';
      const baseTex = atomBase ? ta : `\\left(${ta}\\right)`;
      return `${baseTex}^{${tb}}`;
    }
    case 'mod': {
      const L = pa < p ? `\\left(${ta}\\right)` : ta;
      const R = pb < p ? `\\left(${tb}\\right)` : tb;
      return `${L} \\bmod ${R}`;
    }
    default: {
      const L = pa < p ? `\\left(${ta}\\right)` : ta;
      const R = pb < p ? `\\left(${tb}\\right)` : tb;
      return `${L} ${node.op} ${R}`;
    }
  }
}

/** Returns LaTeX for a typed formula. Throws if the formula doesn't parse. */
function formulaToLatex(mathjs, formula) {
  const cleaned = cleanFormula(formula);
  if (!cleaned.trim()) throw new Error('Empty formula');
  const node = mathjs.parse(cleaned);
  validateTree(node);
  return nodeToLatex(node);
}

// ---------------------------------------------------------------------------
// Shared shot simulation
// The server uses this as the single source of truth and the client runs the
// exact same function for its live preview — including ricochets off the
// circular obstacles. A shot follows f(x) until it touches an obstacle, then
// bounces like a billiard ball in a straight line (up to MAX_BOUNCES times).
// ---------------------------------------------------------------------------

const SAMPLE_STEP = 0.75; // px between consecutive samples
const MAX_POINTS = 4500; // path budget (≈ 3375 px, plenty for ricochets)
const MAX_BOUNCES = 5; // ricochets before a shot is stopped by an obstacle
const UNIT_HIT_PAD = 6; // forgiving extra hit radius around soldiers (px)

/** First point where segment p0→p1 crosses the circle boundary. */
function segmentCircleEntry(p0, p1, cx, cy, r) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const fx = p0.x - cx;
  const fy = p0.y - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return { x: p0.x, y: p0.y };
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * c;
  let t = 1;
  if (disc >= 0) {
    const sq = Math.sqrt(disc);
    const t1 = (-b - sq) / (2 * a);
    const t2 = (-b + sq) / (2 * a);
    if (t1 >= 0 && t1 <= 1) t = t1;
    else if (t2 >= 0 && t2 <= 1) t = t2;
  }
  return { x: p0.x + dx * t, y: p0.y + dy * t };
}

/**
 * Simulate one shot.
 *   compiled : { evaluate({x}) } from createScopedParser
 *   origin   : firing soldier { id, x, y } (its own graph origin)
 *   dir      : +1 when shooting toward +x (P1), -1 toward −x (P2)
 *   arena    : { obstacles: [{cx, cy, r}] }
 *   units    : flat array of all soldiers (only `alive` ones can be hit;
 *              the shooter itself is skipped)
 *   width, height : arena size in px
 * Returns { points, hitId, edge, bounces, bounceIndices }.
 */
function simulateTrajectory(opts) {
  const { compiled, origin, dir, arena, units, width, height } = opts;
  const ox = origin.x;
  const oy = origin.y;
  const points = [{ x: ox, y: oy }];
  const bounceIndices = [];
  let hitId = null;
  let edge = null;
  let bounces = 0;
  let pos = null; // current position while travelling in a straight line
  let lineDir = null; // unit direction while travelling in a straight line

  function hitUnitAt(x, y) {
    for (const u of units) {
      if (!u.alive || u.id === origin.id) continue;
      if (Math.hypot(u.x - x, u.y - y) <= u.r + UNIT_HIT_PAD) return u;
    }
    return null;
  }

  function obstacleAt(x, y) {
    for (const o of arena.obstacles) {
      if (Math.hypot(o.cx - x, o.cy - y) <= o.r) return o;
    }
    return null;
  }

  function pushDistinct(p) {
    const last = points[points.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-9 && Math.abs(last.y - p.y) < 1e-9) {
      return points.length - 1;
    }
    points.push(p);
    return points.length - 1;
  }

  /**
   * Process candidate sample `pt` coming from `prev`.
   * Returns 'point' (normal), 'bounce' (ricocheted: mode switches to line) or
   * 'stop' (hit a soldier or ran out of bounces).
   */
  function stepCandidate(prev, pt) {
    // Soldiers are checked before obstacles, as in the classic game.
    const unit = hitUnitAt(pt.x, pt.y);
    if (unit) {
      points.push(pt);
      hitId = unit.id;
      return 'stop';
    }

    const ob = obstacleAt(pt.x, pt.y);
    if (!ob) {
      points.push(pt);
      return 'point';
    }

    const entry = segmentCircleEntry(prev, pt, ob.cx, ob.cy, ob.r);

    // A ricochet landing on a soldier still counts as a hit.
    const unitAtEntry = hitUnitAt(entry.x, entry.y);
    if (unitAtEntry) {
      pushDistinct(entry);
      hitId = unitAtEntry.id;
      return 'stop';
    }

    if (bounces >= MAX_BOUNCES) {
      pushDistinct(entry);
      edge = 'obstacle';
      return 'stop';
    }

    const len = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    if (!(len > 1e-9)) {
      edge = 'out-of-domain';
      return 'stop';
    }
    const vx = (pt.x - prev.x) / len;
    const vy = (pt.y - prev.y) / len;
    const nx = (entry.x - ob.cx) / ob.r;
    const ny = (entry.y - ob.cy) / ob.r;
    const dot = vx * nx + vy * ny;
    if (dot >= 0) {
      // Not actually entering the circle (numerical edge case) — stop safely.
      pushDistinct(entry);
      edge = 'obstacle';
      return 'stop';
    }
    // Specular reflection off the tangent: r = v − 2(v·n)n
    const rx = vx - 2 * dot * nx;
    const ry = vy - 2 * dot * ny;
    const idx = pushDistinct(entry);
    bounceIndices.push(idx);
    bounces++;
    pos = { x: entry.x + nx * 0.05, y: entry.y + ny * 0.05 };
    lineDir = { x: rx, y: ry };
    return 'bounce';
  }

  let mode = 'function';
  let i = 0;
  let guard = 0;
  while (points.length < MAX_POINTS && guard++ < MAX_POINTS * 2) {
    if (mode === 'function') {
      i++;
      const dx = i * SAMPLE_STEP;
      const px = ox + dir * dx;
      if (px < 0 || px > width) {
        edge = 'out-of-range';
        break;
      }
      let rel;
      try {
        rel = compiled.evaluate({ x: dx });
      } catch {
        edge = 'out-of-domain';
        break;
      }
      if (typeof rel !== 'number' || Number.isNaN(rel)) {
        edge = 'out-of-domain';
        break;
      }
      if (!Number.isFinite(rel) || Math.abs(rel) > 1e5) {
        edge = 'out-of-range';
        break;
      }
      const pt = { x: px, y: oy + rel };
      if (pt.y > height) {
        points.push(pt);
        edge = 'out-of-range';
        break;
      }
      const prev = points[points.length - 1];
      const res = stepCandidate(prev, pt);
      if (res === 'bounce') mode = 'line';
      else if (res === 'stop') break;
    } else {
      const next = {
        x: pos.x + lineDir.x * SAMPLE_STEP,
        y: pos.y + lineDir.y * SAMPLE_STEP,
      };
      if (next.x < 0 || next.x > width || next.y > height || next.y < 0) {
        edge = 'out-of-range';
        break;
      }
      const prev = points[points.length - 1];
      const res = stepCandidate(prev, next);
      if (res === 'stop') break;
      if (res === 'point') pos = next;
      // 'bounce' already updated pos + lineDir; keep travelling in a line.
    }
  }
  if (!hitId && !edge) edge = 'out-of-range';
  return { points, hitId, edge, bounces, bounceIndices };
}

// ---------------------------------------------------------------------------
// Auto-aim helper (used by the client's click-to-aim)
// Given a firing origin and a target soldier, find a formula that is simulated
// (with the same simulateTrajectory) to actually hit that soldier:
//   1. the direct straight line,
//   2. one-bounce bank shots off each obstacle (shortest detour first),
//   3. curved arcs through the target (in case cover blocks all banks).
// Falls back to the direct line (or the first candidate that hits any enemy).
// ---------------------------------------------------------------------------

/** Point E on an obstacle circle minimising |origin→E| + |E→target|. */
function bankPointOn(origin, target, ob, dir) {
  const f = (th) => {
    const ex = ob.cx + ob.r * Math.cos(th);
    const ey = ob.cy + ob.r * Math.sin(th);
    return Math.hypot(ex - origin.x, ey - origin.y) + Math.hypot(target.x - ex, target.y - ey);
  };
  const N = 72;
  let bestTh = 0;
  let bestV = Infinity;
  for (let k = 0; k < N; k++) {
    const th = (k / N) * Math.PI * 2;
    const v = f(th);
    if (v < bestV) {
      bestV = v;
      bestTh = th;
    }
  }
  const step = (Math.PI * 2) / N;
  let a = bestTh - step;
  let b = bestTh + step;
  const gr = (Math.sqrt(5) - 1) / 2;
  let c = b - gr * (b - a);
  let d = a + gr * (b - a);
  let fc = f(c);
  let fd = f(d);
  for (let it = 0; it < 36; it++) {
    if (fc < fd) {
      b = d; d = c; fd = fc;
      c = b - gr * (b - a); fc = f(c);
    } else {
      a = c; c = d; fc = fd;
      d = a + gr * (b - a); fd = f(d);
    }
  }
  const th = (a + b) / 2;
  const ex = ob.cx + ob.r * Math.cos(th);
  const ey = ob.cy + ob.r * Math.sin(th);
  const dx = (ex - origin.x) * dir;
  if (dx < 40) return null;
  return { ex, ey, len: f(th) };
}

const ARC_CURVATURES = [
  0.00012, 0.0002, 0.0003, 0.00045, 0.00065, 0.0009, 0.0012, 0.0016, 0.0021,
  0.0027, 0.0035, 0.0045, 0.006, 0.008, 0.011, 0.015, 0.02,
];

function findAutoAim(opts) {
  const { parse, origin, target, dir, enemyPrefix, arena, units, width, height } = opts;
  const simulate = (formula) => {
    let compiled;
    try {
      compiled = parse(formula);
    } catch {
      return null;
    }
    return simulateTrajectory({ compiled, origin, dir, arena, units, width, height });
  };
  const dx = (target.x - origin.x) * dir;
  if (dx < 30) return null;
  const dy = target.y - origin.y;
  const slope = dy / dx;
  const sn = String(Number(slope.toFixed(4)));
  const dxn = String(Number(dx.toFixed(3)));
  const hitsEnemy = (res) => !!(res && res.hitId && res.hitId.startsWith(enemyPrefix));

  const directFormula = `${sn}*x`;
  const directRes = simulate(directFormula);
  if (directRes && directRes.hitId === target.id) return directFormula;
  let fallback = hitsEnemy(directRes) ? directFormula : null;

  // One-bounce bank shots off each obstacle, shortest detour first.
  const banks = [];
  for (const ob of (arena && arena.obstacles) || []) {
    const bp = bankPointOn(origin, target, ob, dir);
    if (!bp) continue;
    banks.push({
      slope: (bp.ey - origin.y) / ((bp.ex - origin.x) * dir),
      len: bp.len,
    });
  }
  banks.sort((p, q) => p.len - q.len);
  for (const b of banks.slice(0, 10)) {
    const bs = String(Number(b.slope.toFixed(4)));
    const formula = `${bs}*x`;
    const res = simulate(formula);
    if (res && res.hitId === target.id) return formula;
    if (!fallback && hitsEnemy(res)) fallback = formula;
  }

  // Curved arcs through the target: slope*x + k*x*(x − dx).
  for (const m of ARC_CURVATURES) {
    for (const k of [m, -m]) {
      const formula = `${sn}*x + (${k})*x*(x-(${dxn}))`;
      const res = simulate(formula);
      if (res && res.hitId === target.id) return formula;
      if (!fallback && hitsEnemy(res)) fallback = formula;
    }
  }
  return fallback || directFormula;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    createScopedParser,
    cleanFormula,
    formulaToLatex,
    simulateTrajectory,
    findAutoAim,
    SAMPLE_STEP,
    MAX_POINTS,
    MAX_BOUNCES,
    UNIT_HIT_PAD,
  };
}
