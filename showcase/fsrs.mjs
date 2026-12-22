// owner: Wave-1 G5 (FSRS-6 scheduler). Pure, no dependency, no I/O.
//
// FSRS-6 spaced-repetition scheduler with the default 21 weights, desired retention 0.9, no fuzz, no short-term
// (same-day) learning steps, and two grades: 'again' (forgot) and 'good' (remembered).
// Formulas follow ts-fsrs v5.4.2 (FSRS-6.0, LongTermScheduler, enable_short_term:false, enable_fuzz:false),
// https://github.com/open-spaced-repetition/ts-fsrs, MIT licence, (c) open-spaced-repetition. Our test vectors
// (tools/fsrs-vectors.json) were generated with that package; tools/test-fsrs.mjs checks we match to 1e-4.
// One deliberate difference: with two buttons, the interval of a Good is max(interval(S_good), interval(S_again)+1).
// ts-fsrs's four-button scheduler also forces again <= hard < good, so its first Good is 3 days (hard 1 -> 2, good 2 -> 3);
// ours is round(w2) = 2 days. Stability, difficulty and retrievability are identical; only that day count differs.
//
// API (times are ms since epoch or Date; days are whole UTC calendar days, as ts-fsrs counts them):
//   init(now)                  -> card  a new card: { state:'new', due:now, stability:0, difficulty:0, reps:0, lapses:0,
//                                                     last:null, elapsed_days:0, scheduled_days:0 }
//   next(card, grade, now)     -> card  a NEW card object after a review at `now`; grade is 'again' | 'good'
//                                       (1 and 3, ts-fsrs Rating numbers, are accepted too). The input is not mutated.
//                                       First 'good' on a new card: stability 2.3065, due in 2 days.
//   retrievability(card, now)  -> 0..1  chance of recall now (0 for a new card); elapsed = floor((now-last)/1 day)
//   interval(stability)        -> days  whole days until R falls to 0.9: clamp(round(S * modifier), 1, 36500)
// Also exported: W (weights), RETENTION, DECAY, FACTOR, MAX_INTERVAL, DAY.

export const W = Object.freeze([0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]);
export const RETENTION = 0.9, MAX_INTERVAL = 36500, DAY = 864e5;
const S_MIN = 0.001, S_MAX = 36500;
const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4;                                   // ts-fsrs Rating numbers

const round8 = x => Math.round(x * 1e8) / 1e8;
const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const ms = t => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : Number(t));

export const DECAY = -W[20];
export const FACTOR = round8(Math.pow(0.9, 1 / DECAY) - 1);                       // so that R(S, S) = 0.9
const MODIFIER = round8((Math.pow(RETENTION, 1 / DECAY) - 1) / FACTOR);            // 1 at retention 0.9

const curve = (t, s) => round8(Math.pow(1 + FACTOR * t / s, DECAY));             // R(t, S)
const initS = g => Math.max(W[g - 1], 0.1);
const initD = g => round8(W[4] - Math.exp((g - 1) * W[5]) + 1);
const nextD = (d, g) => {
  const delta = -W[6] * (g - 3);
  const nd = d + round8(delta * (10 - d) / 9);                                      // linear damping
  return clamp(round8(W[7] * initD(EASY) + (1 - W[7]) * nd), 1, 10);               // mean reversion towards D0(easy)
};
const recallS = (d, s, r, g) => round8(clamp(s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) *
  (Math.exp((1 - r) * W[10]) - 1) * (g === HARD ? W[15] : 1) * (g === EASY ? W[16] : 1)), S_MIN, S_MAX));
const forgetS = (d, s, r) => round8(clamp(W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]), S_MIN, S_MAX));

function state(d, s, t, g, r) {                                                    // ts-fsrs next_state, short-term off
  if (!d && !s) return { d: clamp(initD(g), 1, 10), s: initS(g) };
  return { d: nextD(d, g), s: g === AGAIN ? clamp(round8(s), S_MIN, forgetS(d, s, r)) : recallS(d, s, r, g) };
}

export function interval(stability) {
  return Math.min(Math.max(1, Math.round(stability * MODIFIER)), MAX_INTERVAL);
}

const utcDays = (a, b) => {                                                         // whole UTC calendar days a -> b
  const da = new Date(a), db = new Date(b);
  return Math.floor((Date.UTC(db.getUTCFullYear(), db.getUTCMonth(), db.getUTCDate()) -
    Date.UTC(da.getUTCFullYear(), da.getUTCMonth(), da.getUTCDate())) / DAY);
};

export function init(now = Date.now()) {
  return { state: 'new', due: ms(now), stability: 0, difficulty: 0, reps: 0, lapses: 0, last: null, elapsed_days: 0, scheduled_days: 0 };
}

export function retrievability(card, now = Date.now()) {
  if (!card || card.state === 'new' || card.last == null) return 0;
  const t = Math.max(Math.floor((ms(now) - ms(card.last)) / DAY), 0);
  return curve(t, +Number(card.stability).toFixed(8));
}

export function next(card, grade, now = Date.now()) {
  const g = grade === 'again' || grade === AGAIN ? AGAIN : grade === 'good' || grade === GOOD ? GOOD : 0;
  if (!g) throw new Error(`fsrs: grade must be 'again' or 'good', got ${JSON.stringify(grade)}`);
  const at = ms(now);
  if (!Number.isFinite(at)) throw new Error('fsrs: invalid time');
  const isNew = !card || card.state === 'new';
  const t = isNew || card.last == null ? 0 : utcDays(ms(card.last), at);
  if (t < 0) throw new Error('fsrs: review before the last review');
  const d0 = isNew ? 0 : card.difficulty, s0 = isNew ? 0 : card.stability;
  const r = isNew ? 0 : curve(t, s0);
  // Two buttons: the only order kept is again < good. (ts-fsrs with four buttons also squeezes hard in between,
  // which turns a first Good into 3 days; see the header.)
  const sA = state(d0, s0, t, AGAIN, r), sG = state(d0, s0, t, GOOD, r);
  const iA = interval(sA.s), iG = Math.max(interval(sG.s), iA + 1);
  const pick = g === AGAIN ? sA : sG, days = g === AGAIN ? iA : iG;
  return {
    state: 'review', due: at + days * DAY, stability: pick.s, difficulty: pick.d,
    reps: (card?.reps || 0) + 1, lapses: (card?.lapses || 0) + (g === AGAIN && !isNew ? 1 : 0),
    last: at, elapsed_days: t, scheduled_days: days,
  };
}

export default { init, next, retrievability, interval, W, RETENTION, DECAY, FACTOR, MAX_INTERVAL, DAY };
