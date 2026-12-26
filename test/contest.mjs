// The contest decks, worked out by listing cases, walking through a
// process, or measuring coordinates. Nothing here uses the formula on
// the card, so a card that counts wrong has nowhere to hide.

const { sqrt, abs, hypot } = Math;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const count = (a, b, test) => { let n = 0; for (let i = a; i <= b; i++) if (test(i)) n++; return n; };
const firstOf = (a, test) => { let n = a; while (!test(n)) n++; return n; };

// every way to pick k of n things, as bit masks
const bits = m => { let n = 0; for (; m; m &= m - 1) n++; return n; };
const picks = (n, k, test) => count(0, 2 ** n - 1, m => bits(m) === k && test(m));

// every different order of a list
function orders(list, test) {
  const left = new Map(), row = [];
  for (const x of list) left.set(x, (left.get(x) || 0) + 1);
  const go = () => {
    if (row.length === list.length) return test(row) ? 1 : 0;
    let n = 0;
    for (const [x, c] of left) {
      if (!c) continue;
      left.set(x, c - 1); row.push(x);
      n += go();
      row.pop(); left.set(x, c);
    }
    return n;
  };
  return go();
}

// shortest walks on a grid, one step at a time, with a rule for corners
function walks(a, b, allowed) {
  const go = (x, y, seen) => {
    if (x > a || y > b || !allowed(x, y)) return 0;
    const s = seen || (x === allowed.via?.[0] && y === allowed.via?.[1]);
    if (x === a && y === b) return allowed.via && !s ? 0 : 1;
    return go(x + 1, y, s) + go(x, y + 1, s);
  };
  return go(0, 0, false);
}

// ways to share n coins among k children, each between lo and hi
const share = (n, k, lo, hi) => (k === 1 ? (n >= lo && n <= hi ? 1 : 0)
  : range(lo, Math.min(hi, n)).reduce((s, x) => s + share(n - x, k - 1, lo, hi), 0));

// remainder of a power, multiplying one factor at a time
const powMod = (a, n, m) => { let r = 1; for (let i = 0; i < n; i++) r = r * a % m; return r; };
// how many times p goes into n!, one factor of the factorial at a time
const inFactorial = (n, p) => { let c = 0; for (let i = 2; i <= n; i++) for (let j = i; j % p === 0; j /= p) c++; return c; };
const divisors = n => range(1, n).filter(d => n % d === 0);
const makes = (n, a, b) => { for (let x = 0; x <= n; x += a) if ((n - x) % b === 0) return true; return false; };

// A matrix whose eigenvalues are the roots of x^3 - a x^2 + b x - c.
// Adding up or multiplying its eigenvalues needs no root finding.
const companion = (a, b, c) => [[0, 0, c], [1, 0, -b], [0, 1, a]];
const mul = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const trace = A => A.reduce((s, r, i) => s + r[i], 0);
const det3 = ([[a, b, c], [d, e, f], [g, h, i]]) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);

// smallest value of a function on an interval where it dips once
function lowest(f, a, b) {
  for (let i = 0; i < 200; i++) { const u = a + (b - a) / 3, v = b - (b - a) / 3; if (f(u) < f(v)) b = v; else a = u; }
  return f((a + b) / 2);
}
const zero = (f, a, b) => { for (let i = 0; i < 200; i++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m; } return (a + b) / 2; };

// a triangle from its sides: B at the origin, C on the axis
const place = (a, b, c) => { const x = (a * a + c * c - b * b) / (2 * a); return { A: [x, sqrt(c * c - x * x)], B: [0, 0], C: [a, 0] }; };
const area = (...pts) => abs(pts.reduce((s, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return s + x * v - u * y; }, 0)) / 2;
const dist = ([a, b], [c, d]) => hypot(a - c, b - d);
const between = (P, Q, t) => [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
const toLine = (P, Q, R) => 2 * area(P, Q, R) / dist(Q, R);

export const contest = {
  'contest-counting/mixed-committee': p => picks(p.a + p.b, p.k, m => m % 2 ** p.a > 0 && m >= 2 ** p.a),
  'contest-counting/paths-through': p => walks(p.a, p.b, Object.assign(() => true, { via: [p.c, p.d] })),
  'contest-counting/letters-apart': p => orders([...p.q.w], r => r.every((x, i) => x !== p.q.d || x !== r[i + 1])),
  'contest-counting/rectangles-with-square': p => {
    let n = 0;
    for (let t = 1; t <= p.m; t++) for (let b = t; b <= p.m; b++) for (let l = 1; l <= p.n; l++) for (let r = l; r <= p.n; r++) {
      if (t <= p.r && p.r <= b && l <= p.c && p.c <= r) n++;
    }
    return n;
  },
  'contest-counting/chairs-apart': p => picks(p.n, p.k, m => !(m & (m >> 1))),
  'contest-counting/coins-minimum': p => share(p.n, p.k, p.m, p.n),
  'contest-counting/rivals-table': p => orders(range(1, p.n - 1), r => r[0] !== 1 && r.at(-1) !== 1), // person 0 stays put
  'contest-counting/paths-avoid': p => walks(p.a, p.b, (x, y) => x !== p.c || y !== p.d),
  'contest-counting/toys-everyone': p => count(0, 3 ** p.n - 1, m => { const got = new Set(); for (let i = 0; i < p.n; i++) { got.add(m % 3); m = Math.floor(m / 3); } return got.size === 3; }),
  'contest-counting/ordered-digits': p => {
    const rule = { 'always go up': (a, b) => a < b, 'always go down': (a, b) => a > b, 'never go down': (a, b) => a <= b }[p.q.w];
    const good = n => { const s = String(n); for (let i = 1; i < s.length; i++) if (!rule(+s[i - 1], +s[i])) return false; return true; };
    return good(p.q.x) ? count(10 ** (p.q.k - 1), 10 ** p.q.k - 1, good) : NaN;
  },
  'contest-counting/color-changes': p => {
    let rows = 0, pairs = 0;
    const n = p.r + p.b;
    for (let m = 0; m < 2 ** n; m++) if (bits(m) === p.r) { rows++; pairs += bits((m ^ (m >> 1)) & (2 ** (n - 1) - 1)); }
    return pairs / rows;
  },
  'contest-counting/first-hit': p => { let still = 1, ana = 0; for (let i = 0; i < 500; i++) { ana += still / p.a; still *= (1 - 1 / p.a) * (1 - 1 / p.b); } return ana; },
  'contest-counting/candy-limit': p => share(p.n, 3, 0, p.m),
  'contest-counting/own-hats': p => orders(range(0, p.n - 1), r => r.filter((x, i) => x === i).length === p.k),
  'contest-counting/round-table-pick': p => picks(p.n, p.k, m => !(m & (m >> 1)) && !(m & 1 && m >> (p.n - 1))),
  'contest-counting/ball-back': ({ q: { m, n } }) => {
    let at = Array.from({ length: m }, (_, i) => (i ? 0 : 1));
    for (let i = 0; i < n; i++) at = at.map((_, j) => at.reduce((s, v, k) => s + (k === j ? 0 : v / (m - 1)), 0));
    return at[0];
  },
  'contest-counting/necklaces': p => {
    const seen = new Set(), n = p.q.p;
    for (let m = 0; m < p.c ** n; m++) {
      const row = m.toString(p.c).padStart(n, '0');
      let least = row;
      for (let i = 1; i < n; i++) { const t = row.slice(i) + row.slice(0, i); if (t < least) least = t; }
      seen.add(least);
    }
    return seen.size;
  },

  'contest-number-theory/missing-digit': p => { const fits = range(0, 9).filter(d => Number(`${p.a}${p.b}${d}${p.c}`) % 9 === 0); return fits.length === 1 ? fits[0] : NaN; },
  'contest-number-theory/last-digit': p => powMod(p.a, p.n, 10),
  'contest-number-theory/factorial-zeros': p => { let f = 1n, z = 0; for (let i = 2n; i <= BigInt(p.n); i++) f *= i; for (; f % 10n === 0n; f /= 10n) z++; return z; },
  'contest-number-theory/divisor-count': p => divisors(p.n).length,
  'contest-number-theory/divisor-sum': p => divisors(p.n).reduce((s, d) => s + d, 0),
  'contest-number-theory/which-base': p => firstOf(Math.max(p.x, p.y) + 1, b => parseInt(`1${p.x}${p.y}`, Math.min(b, 36)) === p.n),
  'contest-number-theory/stamps-largest': p => Math.max(...range(1, p.q.a * p.q.b).filter(n => !makes(n, p.q.a, p.q.b))),
  'contest-number-theory/one-short': p => firstOf(1, n => n % p.q.a === p.x && n % p.q.b === p.y && n % p.q.c === p.z),
  'contest-number-theory/two-remainders': p => firstOf(1, n => n % p.q.a === p.r && n % p.q.b === p.s),
  'contest-number-theory/square-divisors': p => { const n = 2 ** p.a * 3 ** p.b * 5 ** p.c; return count(1, Math.floor(sqrt(n)), r => n % (r * r) === 0); },
  'contest-number-theory/huge-power': p => powMod(p.a, p.n, p.q.p),
  'contest-number-theory/lowest-terms': p => count(1, p.n, k => gcd(k, p.n) === 1),
  'contest-number-theory/factor-trick': p => {
    const sums = [];
    for (let x = 1; x < p.n; x++) { const y = (p.n - x) / (x + 1); if (Number.isInteger(y) && y > x) sums.push(x + y); }
    return sums.length === 1 ? sums[0] : NaN;
  },
  'contest-number-theory/stamps-count': p => count(1, p.q.a * p.q.b, n => !makes(n, p.q.a, p.q.b)),
  'contest-number-theory/gcd-lcm': p => count(1, p.l, a => { const b = p.g * p.l / a; return Number.isInteger(b) && gcd(a, b) === p.g; }),
  'contest-number-theory/twelves-in-factorial': p => { let f = 1n, k = 0; for (let i = 2n; i <= BigInt(p.n); i++) f *= i; for (; f % 12n === 0n; f /= 12n) k++; return k; },
  'contest-number-theory/unit-fractions': p => count(p.n + 1, p.n + p.n * p.n, x => p.n * x % (x - p.n) === 0),
  'contest-number-theory/difference-of-squares': p => count(1, p.n, y => Number.isInteger(sqrt(p.n + y * y))),
  'contest-number-theory/largest-n': p => Math.max(...range(1, 1000).filter(n => (n * n + p.c) % (n + p.b) === 0)),

  'contest-algebra/round-trip': p => { const miles = 60; return 2 * miles / (miles / p.a + miles / p.b); },
  'contest-algebra/consecutive': p => { const first = firstOf(-100, x => range(x, x + p.n - 1).reduce((s, v) => s + v, 0) === p.s); return first + p.n - 1; },
  'contest-algebra/two-variable-minimum': p => { let best = Infinity; for (let x = -20; x <= 20; x++) for (let y = -20; y <= 20; y++) best = Math.min(best, x * x + y * y - p.g * x - p.h * y + p.c); return best; },
  'contest-algebra/sum-of-cubes': p => { const r = sqrt(p.s * p.s - 4 * p.p); return ((p.s + r) / 2) ** 3 + ((p.s - r) / 2) ** 3; },
  'contest-algebra/x-minus-inverse': p => { const x = zero(t => t - 1 / t - p.k, 1, 10); return x ** 4 + x ** -4; },
  'contest-algebra/am-gm': p => lowest(x => p.a * x + p.b / x, 1e-3, 100),
  'contest-algebra/growing-steps': p => { let f = p.a; for (let n = 1; n < p.n; n++) f += p.c * n; return f; },
  'contest-algebra/log-chain': p => { let v = 1; for (let b = p.q.b; b < p.n; b++) v *= Math.log(b + 1) / Math.log(b); return v; },
  'contest-algebra/telescope': p => { let s = 0; for (let x = p.a; x < p.z; x += p.d) s += 1 / (x * (x + p.d)); return s; },
  'contest-algebra/vieta-squares': p => { const M = companion(p.a, p.b, p.c); return trace(mul(M, M)); },
  'contest-algebra/vieta-shifted': p => det3(companion(p.a, p.b, p.c).map((r, i) => r.map((v, j) => v + (i === j ? p.m : 0)))),
  'contest-algebra/line-on-circle': p => { const r = sqrt(p.w); return -lowest(t => -(p.q.a * r * Math.cos(t) + p.q.b * r * Math.sin(t)), 0, Math.PI / 2); },
  'contest-algebra/three-cycle': p => { let x = p.a; for (let i = 1; i < p.n; i++) x = 1 / (1 - x); return x; },
  'contest-algebra/remainder-square': { same: (x, p) => {
    const c = Array(p.n + 1).fill(0); // long division, highest power first
    c[p.n] += 1; c[p.m] += p.a; c[0] += p.b;
    for (let i = p.n; i >= 2; i--) { c[i - 2] += c[i]; c[i] = 0; }
    return c[1] * x + c[0];
  } },
  'contest-algebra/even-coefficients': p => {
    let c = [1];
    for (let i = 0; i < p.n; i++) c = range(0, c.length).map(k => p.b * (c[k] || 0) + p.a * (c[k - 1] || 0));
    return c.reduce((s, v, k) => s + (k % 2 ? 0 : v), 0);
  },
  'contest-algebra/geometric-squares': p => zero(r => {
    let x = p.s * (1 - r), s = 0;
    for (let i = 0; i < 400; i++) { s += x * x; x *= r; }
    return s - p.t;
  }, 0.01, 0.9),
  'contest-algebra/floor-roots': p => range(1, p.n).reduce((s, k) => s + Math.floor(sqrt(k)), 0),

  'contest-geometry/wide-angle': p => { const t = p.q.d * Math.PI / 180; return dist([p.a, 0], [p.b * Math.cos(t), p.b * Math.sin(t)]); },
  'contest-geometry/heron': p => { const { A, B, C } = place(p.a, p.b, p.c); return area(A, B, C); },
  'contest-geometry/altitude-hypotenuse': p => lowest(t => hypot(p.a * (1 - t), p.b * t), 0, 1),
  'contest-geometry/cut-corner': p => { const A = [0, 0], B = [p.s, 0], C = [1, 2]; return area(between(A, B, 1 / p.a), B, C, between(A, C, 1 / p.b)); },
  'contest-geometry/box-volume': p => { for (let x = 1; x <= 9; x++) for (let y = 1; y <= 9; y++) for (let z = 1; z <= 9; z++) if (x * y === p.a && y * z === p.b && z * x === p.c) return x * y * z; return NaN; },
  'contest-geometry/box-diagonal': p => { for (let x = 1; x <= 9; x++) for (let y = x; y <= 9; y++) for (let z = y; z <= 9; z++) if (4 * (x + y + z) === p.l && 2 * (x * y + y * z + z * x) === p.f) return hypot(x, y, z) ** 2; return NaN; },
  'contest-geometry/inradius': p => {
    const { A, B, C } = place(p.a, p.b, p.c); // walk up the bisector from B until both sides are equally far
    const half = Math.atan2(A[1], A[0]) / 2, at = t => [t * Math.cos(half), t * Math.sin(half)];
    return at(zero(t => toLine(at(t), A, C) - at(t)[1], 1e-6, dist(A, C) + dist(A, B)))[1];
  },
  'contest-geometry/bisector': p => {
    const { A, B, C } = place(p.a, p.b, p.c);
    return zero(x => { const D = [x, 0], angle = Q => Math.acos(((D[0] - A[0]) * (Q[0] - A[0]) + (D[1] - A[1]) * (Q[1] - A[1])) / (dist(D, A) * dist(Q, A))); return angle(B) - angle(C); }, 1e-6, p.a - 1e-6);
  },
  'contest-geometry/tangent-secant': p => {
    // a circle of radius r whose tangent from P has the right length, cut by a line that starts at the right distance
    const r = 50, d = hypot(p.t, r);
    const near = t => { const b = d * Math.cos(t), q = Math.max(0, r * r - (d * Math.sin(t)) ** 2); return [b - sqrt(q), 2 * sqrt(q)]; };
    const t = zero(u => near(u)[0] - p.x, 0, Math.asin(r / d));
    return near(t)[0] > p.x - 1e-6 ? near(t)[1] : NaN;
  },
  'contest-geometry/median': p => { const { A, B, C } = place(p.a, p.b, p.c); return dist(A, between(B, C, 0.5)) ** 2; },
  'contest-geometry/trapezoid-diagonal': p => { const h = sqrt(p.c ** 2 - ((p.a - p.b) / 2) ** 2); return dist([0, 0], [(p.a + p.b) / 2, h]) ** 2; },
  'contest-geometry/inside-equilateral': p => zero(s => {
    // the point sits p above the base and q from the left side; how far is it from the right side?
    const A = [0, 0], B = [s, 0], C = [s / 2, s * Math.sin(Math.PI / 3)], y = p.p, x = (p.q + y / 2) / Math.sin(Math.PI / 3);
    return ((C[0] - B[0]) * (y - B[1]) - (C[1] - B[1]) * (x - B[0])) / dist(B, C) - p.r;
  }, 1e-3, 1e3),
  'contest-geometry/three-polygons': p => { const f = range(3, 60).filter(n => abs([p.q.a, p.q.b, n].reduce((s, k) => s + (k - 2) * 180 / k, 0) - 360) < 1e-9); return f.length === 1 ? f[0] : NaN; },
  'contest-geometry/touching-circles': p => zero(x => dist([0, p.r], [x, p.s]) - (p.r + p.s), 0, 1e4),
  'contest-geometry/lattice-inside': p => { let n = 0; for (let x = 1; x < p.a; x++) for (let y = 1; y < p.b; y++) if (p.b * x + p.a * y < p.a * p.b) n++; return n; },
  'contest-geometry/crossing-cevians': p => {
    const A = [0, 0], B = [7, 1], C = [2, 9], D = between(B, C, p.m / (p.m + p.n)), E = between(C, A, p.p / (p.p + p.q));
    const side = P => (E[0] - B[0]) * (P[1] - B[1]) - (E[1] - B[1]) * (P[0] - B[0]);
    const P = between(A, D, zero(t => side(between(A, D, t)), 0, 1));
    return dist(A, P) / dist(P, D);
  },
  'contest-geometry/ant-on-box': p => {
    // cross one edge, at the best point along it, for each kind of edge
    const across = (e, u, v) => lowest(t => hypot(u, t) + hypot(v, e - t), 0, e);
    return Math.min(across(p.a, p.b, p.c), across(p.b, p.c, p.a), across(p.c, p.a, p.b));
  },
  'contest-geometry/circle-in-gap': p => {
    const apart = zero(x => dist([0, p.r], [x, p.s]) - (p.r + p.s), 0, 1e4);
    const reach = (r, x) => zero(t => dist([0, r], [t, x]) - (r + x), 0, 1e4); // where a circle of radius x touches the line
    return zero(x => reach(p.r, x) + reach(p.s, x) - apart, 1e-9, Math.min(p.r, p.s));
  },
};
