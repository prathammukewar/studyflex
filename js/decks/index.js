// The built-in decks, in the order the app lists them.
import { deck as algebra } from './algebra.js';
import { deck as calc1 } from './calc1.js';
import { deck as multi } from './multi.js';
import { deck as linalg } from './linalg.js';
import { deck as ode1 } from './ode1.js';
import { deck as stats } from './stats.js';
import { deck as mech1 } from './mech1.js';
import { deck as em1 } from './em1.js';
import { deck as chem1 } from './chem1.js';
import { deck as contestCounting } from './contest-counting.js';
import { deck as contestNumbers } from './contest-number-theory.js';
import { deck as contestAlgebra } from './contest-algebra.js';
import { deck as contestGeometry } from './contest-geometry.js';
import { deck as techniques } from './techniques.js';

export const DECKS = [algebra, calc1, multi, linalg, ode1, stats, mech1, em1, chem1,
  contestCounting, contestNumbers, contestAlgebra, contestGeometry, techniques];
