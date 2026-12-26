// Works out the answer to every numeric and formula card a second way
// and compares: finite differences for derivatives, Simpson's rule for
// integrals, the equation itself for differential equations, step by
// step simulation or plain counting for the rest. A card whose formula
// is wrong passes its own checker, so it has to be caught here.

import { DECKS } from '../js/decks/index.js';
import { draw } from '../js/template.js';
import { parse, evaluate } from '../js/expr.js';
import { fill } from '../js/template.js';
import { contest } from './contest.mjs';

const { sin, cos, tan, sqrt, exp, log, PI, abs, atan } = Math;
const D = (f, x, h = 1e-4) => (f(x - 2 * h) - 8 * f(x - h) + 8 * f(x + h) - f(x + 2 * h)) / (12 * h);
const D2 = (f, x, h = 1e-3) => (f(x + h) - 2 * f(x) + f(x - h)) / (h * h);
const I = (f, a, b, n = 400) => {
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return s * h / 3;
};
// step a simulation until done(state) and return the state
const run = (state, step, done) => { let n = 0; while (!done(state) && n++ < 4e6) step(state); return state; };
const bisect = (f, a, b) => { for (let i = 0; i < 200; i++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m; } return (a + b) / 2; };
const det = m => (m.length === 1 ? m[0][0] : m[0].reduce((s, v, j) => s + (j % 2 ? -1 : 1) * v * det(m.slice(1).map(r => r.filter((_, k) => k !== j))), 0));
const mul = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const K = 1 / (4 * PI * 8.854e-12), MU0 = 4 * PI * 1e-7, EPS0 = 8.854e-12;

// kinds: {d} derivative of f; {dd} second derivative; {anti} f is the
// integrand; {ode} residual and starting conditions; a function gives
// the number itself.
const deriv = f => ({ d: f }), anti = f => ({ anti: f });

export const second = {
  ...contest,
  'algebra/linear': p => (p.c - p.b) / p.a,
  'algebra/linear-both': p => bisect(x => p.a * x + p.b - p.c * x - p.d, -50, 50),
  'algebra/slope': p => (p.q - p.s) / (p.p - p.r),
  'algebra/line': { same: (x, p) => p.q + p.m * (x - p.p) },
  'algebra/system': p => det([[p.e, p.b], [p.f, p.d]]) / det([[p.a, p.b], [p.c, p.d]]),
  'algebra/factor': p => (-p.b + sqrt(p.b ** 2 - 4 * p.c)) / 2,
  'algebra/discriminant': p => p.b * p.b - 4 * p.a * p.c,
  'algebra/min-value': p => { const f = x => x * x + p.b * x + p.c; return f(-p.b / 2); },
  'algebra/exponents': { same: (x, p) => x ** p.a * x ** p.b / x ** p.c },
  'algebra/rational-exponent': p => exp(log(p.n) * p.q.top / p.q.bottom),
  'algebra/percent-chain': p => { const up = p.p + p.p * p.a / 100; return up - up * p.b / 100; },
  'algebra/growth': p => { let x = p.p; for (let i = 0; i < p.n; i++) x += x * p.r / 100; return x; },
  'algebra/logs': p => log(p.n) / log(p.b),
  'algebra/average': p => bisect(x => (p.m * p.n + x) / (p.n + 1) - p.t, -1e4, 1e4),
  'algebra/circle': p => sqrt(p.d ** 2 / 4 + p.e ** 2 / 4 - p.f),
  'algebra/compose': p => { const f = x => p.a * x + p.b, g = x => x * x + p.c; return f(g(p.n)); },

  'calc1/power-rule': deriv((x, p) => p.a * x ** p.n),
  'calc1/chain-sin': deriv((x, p) => sin(p.a * x)),
  'calc1/chain-power': deriv((x, p) => (p.a * x + p.b) ** p.n),
  'calc1/product-xe': deriv((x, p) => x ** p.a * exp(p.b * x)),
  'calc1/quotient-at-point': p => D(x => (p.a * x + p.b) / (p.c * x + p.d), 0),
  'calc1/ln-derivative': deriv((x, p) => log(p.a * x + p.b)),
  'calc1/tan-derivative': deriv((x, p) => tan(p.a * x)),
  'calc1/quotient-ln': deriv((x, p) => log(p.a * x) / x),
  'calc1/second-derivative': { dd: (x, p) => p.a * x ** 3 + p.b * x ** 2 },
  'calc1/tangent-slope': p => D(x => x * x + p.a * x, p.b),
  'calc1/vertex': p => bisect(x => D(t => p.p * t * t + p.q * t + p.r, x), -20, 21),
  'calc1/limit-factor': p => (((p.a + 1e-6) ** 2 - p.a ** 2) / 1e-6),
  'calc1/limit-sin': p => sin(p.a * 1e-6) / 1e-6,
  'calc1/limit-exp': p => Math.expm1(p.a * 1e-8) / 1e-8,
  'calc1/reverse-power': anti((x, p) => (p.a * x + p.b) ** p.n),
  'calc1/int-cos': anti((x, p) => cos(p.a * x)),
  'calc1/u-sub-xe': anti((x, p) => x * exp(p.a * x * x)),
  'calc1/parts-xe': anti((x, p) => x * exp(p.a * x)),
  'calc1/parts-xcos': anti((x, p) => x * cos(p.a * x)),
  'calc1/definite-power': p => I(x => x ** p.n, 0, p.b),
  'calc1/definite-cos': p => I(x => cos(p.a * x), 0, PI / (2 * p.a)),
  'calc1/trig-recall': p => ({ '\\sin': sin, '\\cos': cos, '\\tan': tan })[p.q.fn](PI / Number(/\{(\d)\}$/.exec(p.q.ang)[1])),
  'calc1/arctan': deriv((x, p) => atan(p.a * x)),
  'calc1/int-reciprocal': anti((x, p) => p.c / (p.a * x + p.b)),
  'calc1/average-value': p => I(x => p.a * x * x, 0, p.b) / p.b,
  'calc1/area-between': p => I(x => p.a * x - x * x, 0, p.a),
  'calc1/linear-approx': p => sqrt(p.n) + D(sqrt, p.n) * (p.m - p.n),
  'calc1/implicit': p => { const s = Math.sign(p.q.y); return D(x => s * sqrt(p.q.r2 - x * x), p.q.x); },
  'calc1/related-rates': p => D(t => 4 / 3 * PI * (p.r + p.v * t) ** 3, 0),
  'calc1/geometric-series': p => { let s = 0, x = p.a; for (let i = 0; i < 4000; i++) { s += x; x *= p.p / p.q; } return s; },
  'calc1/lhopital': p => (1 - cos(p.a * 1e-3)) / 1e-6,

  'multi/partial': p => D(x => p.a * x * x * p.q + p.b * p.q ** 2, p.p),
  'multi/gradient-length': p => { let best = 0; const f = (x, y) => p.a * x * x + p.b * y * y;
    for (let i = 0; i < 7200; i++) { const t = i * PI / 3600; best = Math.max(best, D(s => f(p.p + s * cos(t), p.q + s * sin(t)), 0)); } return best; },
  'multi/directional': p => D(s => { const x = p.p + s * 0.6, y = p.q + s * 0.8; return x * x + p.a * x * y; }, 0),
  'multi/tangent-plane': { plane: (x, y, p) => x * x + p.a * y * y, at: p => [p.p, p.q] },
  'multi/critical-point': p => { let x = 0, y = 0; for (let i = 0; i < 4000; i++) { x -= 0.1 * (2 * x + y + p.c); y -= 0.1 * (x + 2 * y + p.d); } return x; },
  'multi/second-test': p => { const f = (x, y) => p.a * x * x + p.b * x * y + p.c * y * y;
    const xy = (f(1, 1) - f(1, -1) - f(-1, 1) + f(-1, -1)) / 4; return D2(x => f(x, 0), 0, 0.1) * D2(y => f(0, y), 0, 0.1) - xy ** 2; },
  'multi/chain-rule': { d: (t, p) => (p.a * t) ** 2 * t ** p.n },
  'multi/lagrange': p => { let best = 0; for (let i = 1; i < 20000; i++) { const x = (p.c / p.a) * i / 20000; best = Math.max(best, x * (p.c - p.a * x) / p.b); } return best; },
  'multi/double-rectangle': p => I(x => I(y => p.k * x * y, 0, p.b, 40), 0, p.a, 40),
  'multi/triangle': p => I(x => I(y => p.k * y, 0, x, 40), 0, p.a, 40),
  'multi/polar': p => I(r => 2 * PI * r * r * r, 0, p.r),
  'multi/line-integral': p => I(t => p.a * p.q * t * p.p + p.b * p.p * t * p.q, 0, 1),
  'multi/potential': p => { const g = (x, y) => [2 * x * y, x * x + p.c]; // a bent path: along x first, then up
    return I(x => g(x, 0)[0], 0, p.p) + I(y => g(p.p, y)[1], 0, p.q); },
  'multi/green': p => I(t => p.a * p.r * sin(t) * -p.r * sin(t) + p.b * p.r * cos(t) * p.r * cos(t), 0, 2 * PI),
  'multi/divergence': p => D(x => p.a * x * x, p.p) + D(y => p.b * p.p * y, p.q) + D(z => p.c * z, p.r),

  'linalg/det2': p => det([[p.a, p.b], [p.c, p.d]]),
  'linalg/det3': p => det([[p.a, p.b, 0], [p.c, p.d, p.e], [0, p.f, p.g]]),
  'linalg/matvec': p => mul([[p.a, p.b], [p.c, p.d]], [[p.p], [p.q]])[1][0],
  'linalg/matmul': p => mul([[p.a, p.b], [p.c, p.d]], [[p.p, p.q], [p.r, p.s]])[0][1],
  'linalg/inverse-entry': p => det([[1, p.b], [0, p.d]]) / det([[p.a, p.b], [p.c, p.d]]),
  'linalg/solve': p => det([[p.e, p.b], [p.f, p.d]]) / det([[p.a, p.b], [p.c, p.d]]),
  'linalg/singular': p => bisect(k => det([[p.a, p.b], [p.c, k]]), -200, 201),
  'linalg/eigen-symmetric': p => { let v = [1, 0.3]; const s = 50; for (let i = 0; i < 9000; i++) { const w = [(p.a + s) * v[0] + p.b * v[1], p.b * v[0] + (p.a + s) * v[1]]; const n = Math.hypot(...w); v = w.map(x => x / n); }
    return v[0] * (p.a * v[0] + p.b * v[1]) + v[1] * (p.b * v[0] + p.a * v[1]); },
  'linalg/eigen-trace': p => { if (abs(det([[p.a - p.r, p.b], [p.c, p.d - p.r]])) > 1e-9) return NaN; return det([[p.a, p.b], [p.c, p.d]]) / p.r || (p.a + p.d - p.r); },
  'linalg/projection': p => { const a = [p.a, p.b, p.c], b = [p.p, p.q, p.r]; return bisect(m => a.reduce((s, v, i) => s + v * (b[i] - m * v), 0), -50, 51); },
  'linalg/angle': p => abs(Math.atan2(p.a * p.d - p.b * p.c, p.a * p.c + p.b * p.d)) * 180 / PI,
  'linalg/least-squares': p => bisect(m => D(k => (k - p.p) ** 2 + (2 * k - p.q) ** 2 + (3 * k - p.r) ** 2, m), -50, 51),
  'linalg/power-trace': p => { const A = [[0, -p.d], [1, p.t]], B = mul(A, A); return B[0][0] + B[1][1]; },
  'linalg/cross': p => { const s = [Math.hypot(p.a, p.b), Math.hypot(p.c, p.d), Math.hypot(p.a - p.c, p.b - p.d)], h = (s[0] + s[1] + s[2]) / 2; return sqrt(Math.max(0, h * (h - s[0]) * (h - s[1]) * (h - s[2]))); },

  'stats/combinations': p => { let n = 0; for (let m = 0; m < 1 << p.n; m++) if (bits(m) === p.k) n++; return n; },
  'stats/binomial': p => { let n = 0; for (let m = 0; m < 1 << p.n; m++) if (bits(m) === p.k) n++; return n / (1 << p.n); },
  'stats/at-least-one': p => { let q = 0, none = 1; for (let i = 0; i < p.n; i++) { q += none / 6; none *= 5 / 6; } return q; },
  'stats/bayes': p => { const N = 1e6, sick = N * p.p / 100, tp = sick * p.s / 100, fp = (N - sick) * p.f / 100; return tp / (tp + fp); },
  'stats/expected-value': p => (p.a - p.b - p.b - p.b - p.b - p.b) / 6,
  'stats/geometric-wait': p => { let m = 0, left = 1; const q = p.p / 100; for (let i = 1; i < 5000; i++) { m += i * left * q; left *= 1 - q; } return m; },
  'stats/z-score': p => (p.x - p.m) / p.s,
  'stats/empirical-rule': p => 100 * I(z => exp(-z * z / 2) / sqrt(2 * PI), (p.a - p.m) / p.s, (p.b - p.m) / p.s),
  'stats/standard-error': p => sqrt(p.s ** 2 / p.n),
  'stats/margin': p => 100 * 1.95996 * sqrt((p.p / 100) * (1 - p.p / 100) / p.n),
  'stats/sd-sum': p => Math.hypot(p.a, p.b),
  'stats/binomial-sd': p => { const q = p.p / 100; let pmf = (1 - q) ** p.n, m = 0, s = 0; for (let k = 0; k <= p.n; k++) { m += k * pmf; s += k * k * pmf; pmf *= (p.n - k) / (k + 1) * q / (1 - q); } return sqrt(s - m * m); },
  'stats/regression': p => p.r * p.a * p.b / p.a ** 2,
  'stats/poisson-none': p => (1 - p.l / 1e7) ** 1e7,

  'ode1/growth': { ode: (y, t, p) => D(y, t) - p.k * y(t), y0: p => p.a },
  'ode1/relax': { ode: (y, t, p) => D(y, t) - p.k * (p.m - y(t)), y0: () => 0 },
  'ode1/separable': { ode: (y, t, p) => D(y, t) - p.a * t * y(t), y0: p => p.b },
  'ode1/integrating-factor': { ode: (y, t, p) => D(y, t) + p.a * y(t) - p.b * exp(p.c * t), y0: () => 0 },
  'ode1/char-roots': p => bisect(r => r * r + p.b * r + p.c, -p.b / 2, 40),
  'ode1/oscillator': { ode: (y, t, p) => D2(y, t) + p.w2 * y(t), y0: p => p.a, v0: p => p.v },
  'ode1/repeated-root': { ode: (y, t, p) => D2(y, t) + p.b * D(y, t) + p.c * y(t), y0: p => p.p, v0: p => p.v },
  'ode1/critical-damping': p => bisect(b => b * b - 4 * p.m * p.k, 0, 1e4),
  'ode1/resonant-response': p => bisect(A => { const y = t => A * cos(p.w * t); return D2(y, 0) + p.k * y(0) - p.f; }, -200, 201),
  'ode1/laplace': { same: (s, p) => I(t => exp(-s * t) * (p.a * exp(p.k * t) + p.b * t), 0, 30, 6000), tol: 1e-4 },
  'ode1/euler': p => p.y + p.h * (p.a * p.t + p.b * p.y),
  'ode1/newton-cooling': p => { const n = 20000; let T = p.c; for (let i = 0; i < n; i++) T -= p.k * (T - p.r) * p.t / n; return T; },

  'mech1/speed-after-accel': p => { let v = p.v0; for (let i = 0; i < p.t; i++) v += p.a; return v; },
  'mech1/free-fall-time': p => run({ y: p.h, v: 0, t: 0 }, s => { s.v += 9.8e-4; s.y -= s.v * 1e-4; s.t += 1e-4; }, s => s.y <= 0).t,
  'mech1/stopping-distance': p => run({ x: 0, v: p.v }, s => { s.x += s.v * 1e-4; s.v -= p.a * 1e-4; }, s => s.v <= 0).x,
  'mech1/range-45': p => run({ x: 0, y: 0, v: p.v / sqrt(2), up: p.v / sqrt(2) }, s => { s.x += s.v * 1e-4; s.y += s.up * 1e-4; s.up -= 9.8e-4; }, s => s.y < 0).x,
  'mech1/flight-time-30': p => run({ y: 0, up: p.v / 2, t: 0 }, s => { s.y += s.up * 1e-4; s.up -= 9.8e-4; s.t += 1e-4; }, s => s.y < 0).t,
  'mech1/push-with-friction': p => p.f / p.m - p.mu * 9.8,
  'mech1/incline': p => { const r = p.d * PI / 180; return 9.8 * tan(r) / sqrt(1 + tan(r) ** 2); },
  'mech1/speed-from-height': p => run({ y: p.h, v: 0 }, s => { s.v += 9.8e-4; s.y -= s.v * 1e-4; }, s => s.y <= 0).v,
  'mech1/spring-launch': p => run({ x: -p.c / 100, v: 0 }, s => { s.v += -p.k * s.x / p.m * 1e-6; s.x += s.v * 1e-6; }, s => s.x >= 0).v,
  'mech1/power-lift': p => p.m * 9.8 * (p.h / p.t),
  'mech1/inelastic-collision': p => bisect(v => p.m1 * p.v1 + p.m2 * p.v2 - (p.m1 + p.m2) * v, -50, 51),
  'mech1/impulse': p => p.m * (p.u - -p.w) * 1000 / p.t,
  'mech1/centripetal': p => { const w = p.v / p.r, h = 1e-3; return Math.hypot(D2(t => p.r * cos(w * t), 0, h), D2(t => p.r * sin(w * t), 0, h)); },
  'mech1/seesaw': p => bisect(x => p.m * 9.8 * p.d - p.n * 9.8 * x, 0, 100),
  'mech1/spin-disk': p => p.t / I(r => r * r * (p.m / (PI * p.r ** 2)) * 2 * PI * r, 0, p.r),
  'mech1/pendulum': p => 4 * run({ a: 0.001, w: 0, t: 0 }, s => { s.w -= 9.8 / p.l * s.a * 1e-5; s.a += s.w * 1e-5; s.t += 1e-5; }, s => s.a <= 0).t,
  'mech1/gravity-altitude': p => { const R = 6.371e6, GM = 9.8 * R * R; return GM / (R + p.q.n * R) ** 2; },

  'em1/coulomb': p => K * p.p * 1e-6 * p.q * 1e-6 / (p.r * 0.01) ** 2,
  'em1/point-field': p => -D(r => K * p.q * 1e-9 / r, p.r * 0.01),
  'em1/point-potential': p => I(u => K * p.q * 1e-9, 0, 1 / (p.r * 0.01)),
  'em1/gauss-flux': p => { const R = 0.37; return I(th => K * p.q * 1e-9 / R ** 2 * 2 * PI * R * R * sin(th), 0, PI); },
  'em1/line-field': p => { const d = p.r * 0.01; return I(a => K * p.l * 1e-9 / d * cos(a), -PI / 2, PI / 2); },
  'em1/plate-field': p => p.v * 1000 / p.d,
  'em1/plate-capacitance': p => EPS0 * (p.a / 1e4) / (p.d / 1e3) * 1e12,
  'em1/capacitor-energy': p => I(v => p.c * 1e-6 * v, 0, p.v) * 1000,
  'em1/resistors': p => p.a + 1 / (1 / p.b + 1 / p.c),
  'em1/internal-resistance': p => p.e - p.r * p.e / (p.r + p.l),
  'em1/rc-charging': p => { const n = 40000, dt = p.t * 1e-3 / n; let q = 0; for (let i = 0; i < n; i++) q += (p.v - q / (p.c * 1e-6)) / (p.r * 1e3) * dt; return q / (p.c * 1e-6); },
  'em1/cyclotron': p => { const T = 2 * PI * 1.67e-27 / (1.6e-19 * p.b); return p.v * 1e6 * T / (2 * PI) * 100; },
  'em1/wire-force': p => p.i * (p.l / 100) * p.b * sin(p.d * PI / 180),
  'em1/wire-field': p => { const d = p.r * 0.01; return MU0 * p.i / (4 * PI * d) * I(cos, -PI / 2, PI / 2) * 1e6; },
  'em1/solenoid': p => MU0 * p.n / (p.l / 100) * p.i * 1000,
  'em1/faraday': p => p.n * D(t => p.b * t / (p.t * 1e-3) * p.a * 1e-4, 0, 1e-5),
  'em1/motional': p => p.b * (p.l / 100) * p.v / p.r * 1000,
  'em1/rl-time': p => { const n = 40000, dt = p.t * 1e-3 / n; let i = 0; for (let k = 0; k < n; k++) i += (p.v - i * p.r) / (p.l * 1e-3) * dt; return i; },
  'em1/lc-frequency': p => { const L = p.l * 1e-3, C = p.c * 1e-6, T = 2 * PI * sqrt(L * C), h = T / 4e5; return 1 / (4 * run({ q: 1, i: 0, t: 0 }, s => { s.i -= s.q / (L * C) * h; s.q += s.i * h; s.t += h; }, s => s.q <= 0).t); },
  'em1/wave-intensity': p => EPS0 * 2.998e8 * p.e ** 2 * I(t => sin(t) ** 2, 0, 2 * PI) / (2 * PI),

  'chem1/grams-to-moles': p => p.g / p.q.m,
  'chem1/water-from-hydrogen': p => p.g * (2 * 18.015) / (2 * 2.016),
  'chem1/limiting': p => { let a = p.a, b = p.b, n = 0; while (a >= 1e-3 && b >= 3e-3 - 1e-12) { a -= 1e-3; b -= 3e-3; n += 2e-3; } return n; },
  'chem1/molarity': p => p.g / 40 * 1000 / p.v,
  'chem1/dilution': p => bisect(x => p.a * x - p.b * p.v, 0, 1e5),
  'chem1/strong-acid': p => -log(p.c * 10 ** -p.q.n) / Math.LN10,
  'chem1/strong-base': p => -log(1e-14 / (p.c * 10 ** -p.q.n)) / Math.LN10,
  'chem1/weak-acid': p => { const Ka = p.q.k * 10 ** -p.q.n; return -Math.log10(bisect(h => h * h / (p.c - h) - Ka, 0, p.c * 0.99)); },
  'chem1/buffer': p => -Math.log10(10 ** -4.74 * p.a / p.b),
  'chem1/ideal-gas': p => p.n * 0.082057 * (p.t + 273.15) / p.v,
  'chem1/charles': p => p.v * (1 + (p.b - p.a) / (p.a + 273.15)),
  'chem1/calorimetry': p => p.m / 1000 * 4.18 * p.d,
  'chem1/gibbs': p => (p.h * 1000 - p.t * p.s) / 1000,
  'chem1/k-from-g': p => bisect(g => exp(-g * 1000 / (8.314 * 298)) - p.k, -60, 10),
  'chem1/half-life': p => { const n = 100000, k = Math.LN2 / p.h; let m = p.m; for (let i = 0; i < n; i++) m -= m * k * p.t / n; return m; },
  'chem1/rate-constant': p => bisect(k => exp(-k * p.h) - 0.5, 1e-6, 5),
  'chem1/cell-potential': p => abs(p.q.x - p.q.y),
  'chem1/photon': p => 6.626e-34 * 2.998e8 / (p.w * 1e-9) / 1.602e-19,
  'chem1/hydrogen-line': p => { const E = n => -13.6 / n ** 2; return E(p.b) - E(p.a); },
};

function bits(m) { let n = 0; while (m) { n += m & 1; m >>= 1; } return n; }

export function verifyDecks(report) {
  let checked = 0;
  for (const deck of DECKS) {
    for (const tpl of deck.templates) {
      const a = tpl.answer;
      if (a.type !== 'number' && a.type !== 'expression') continue;
      const way = second[tpl.id];
      if (!way) { report(false, `${tpl.id} has no second derivation`); continue; }
      let bad = '';
      for (let seed = 1; seed <= 12 && !bad; seed++) {
        const p = draw(tpl, seed);
        const env = Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === 'number'));
        const ast = parse(fill(a.expr, p), [...(a.vars || []), ...Object.keys(env)]);
        const near = (got, want, tol) => Number.isFinite(got) && abs(got - want) <= tol * Math.max(abs(want), 1e-3);
        if (a.type === 'number') {
          const got = evaluate(ast, env), want = way(p);
          // as tight as the card itself, but no looser than one percent;
          // a count has to match exactly
          const tol = a.tol < 1e-6 ? 1e-9 : Math.min(0.01, Math.max(a.tol ?? 0, 2e-4));
          if (!near(got, want, tol)) bad = `seed ${seed}: card says ${got}, second way says ${want}`;
          continue;
        }
        const y = x => evaluate(ast, { ...env, [a.vars[0]]: x });
        const [lo, hi] = a.domain || [-2, 2];
        for (const f of [0.17, 0.43, 0.81]) {
          const x = lo + f * (hi - lo);
          let got, want;
          if (way.d) { got = y(x); want = D(t => way.d(t, p), x); }
          else if (way.dd) { got = y(x); want = D2(t => way.dd(t, p), x); }
          else if (way.anti) { got = D(y, x); want = way.anti(x, p); }
          else if (way.same) { got = y(x); want = way.same(x, p); }
          else if (way.ode) {
            const size = 1 + abs(y(x)) + abs(D(y, x)) + abs(D2(y, x));
            if (abs(way.ode(y, x, p)) > 1e-4 * size) bad = `seed ${seed}: does not satisfy its equation at t=${x}`;
            if (abs(y(0) - way.y0(p)) > 1e-9) bad = `seed ${seed}: wrong starting value`;
            if (way.v0 && abs(D(y, 0) - way.v0(p)) > 1e-5 * (1 + abs(way.v0(p)))) bad = `seed ${seed}: wrong starting slope`;
            continue;
          } else if (way.plane) {
            const [u, v] = way.at(p), z = (s, t) => evaluate(ast, { ...env, x: s, y: t });
            const s = (q, r) => way.plane(q, r, p);
            if (!near(z(u, v), s(u, v), 1e-9) || !near(z(u + 1, v) - z(u, v), D(q => s(q, v), u), 1e-5) || !near(z(u, v + 1) - z(u, v), D(r => s(u, r), v), 1e-5)) bad = `seed ${seed}: not tangent`;
            continue;
          }
          if (!near(got, want, way.tol || 1e-5)) bad = `seed ${seed} at ${x.toFixed(2)}: card says ${got}, second way says ${want}`;
        }
      }
      report(!bad, `${tpl.id}: ${bad}`);
      checked++;
    }
  }
  return checked;
}
