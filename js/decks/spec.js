// Short names for the four ways a card's values are drawn.
export const int = (min, max, ne) => ({ type: 'int', min, max, ...(ne ? { ne } : {}) });
export const dec = (min, max, dp = 1) => ({ type: 'float', min, max, dp });
export const calc = expr => ({ type: 'computed', expr });
export const pick = from => ({ type: 'pick', from });
// A numeric answer in a unit, forgiving of rounding along the way.
export const num = (expr, unit, tol = 0.02) => ({ type: 'number', expr, tol, ...(unit ? { unit } : {}) });
export const exact = (expr, unit) => ({ type: 'number', expr, ...(unit ? { unit } : {}) });
export const formula = (expr, display, more = {}) => ({ type: 'expression', expr, vars: ['x'], display, ...more });
// A count or a whole number that has to be hit exactly. Off by one is wrong.
export const whole = (expr, unit) => ({ type: 'number', expr, tol: 1e-9, ...(unit ? { unit } : {}) });
// n choose k, written out for the evaluator.
export const choose = (n, k) => `fact(${n})/(fact(${k})*fact((${n})-(${k})))`;
