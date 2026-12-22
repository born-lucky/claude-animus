// Quiet gate: may Animus pop, speak or open on its own right now?
// The host (AnimaShowcase.exe) posts a report every 2 s to POST /api/quiet:
//   { quns: <SHQueryUserNotificationState, 0..7>, fullscreen: <foreground window covers its monitor frameless>, fg: <process name or ''> }
// The avatar stage may add { stage: 1 } (a game/busy flag) the same way, or the server calls report({ stage }) for it.
// ok() is true only when a host report is under staleMs old, quns === 5 (QUNS_ACCEPTS_NOTIFICATIONS) or a soft 2/7, not full screen,
// and the stage flag is not set. No report, an old report, or a bad report means busy: the gate fails closed.
// No dependencies, no I/O, never logs.

const WHY_QUIET = 'quiet';
// quns 2 (QUNS_BUSY) and 7 (QUNS_APP) also come from any topmost window covering a monitor, even a click-through
// overlay that is not in front (a crosshair or aim trainer overlay held the gate shut for a whole night). Those two
// count as busy only when the foreground window itself is full screen. 0, 1, 3, 4 and 6 are always busy.
const SOFT_QUNS = new Set([2, 7]);

export function createQuiet({ clock = Date.now, staleMs = 6000 } = {}) {
  let last = null;     // { quns, fullscreen, fg, at }  the last good host report
  let stage = 0;       // 1 = the avatar stage says busy; stays set until a report clears it (fails closed)
  let stageAt = 0;

  // body: { quns?, fullscreen?, fg?, at?, stage? }. Returns true if anything was taken.
  function report(body) {
    if (!body || typeof body !== 'object') return false;
    const now = Number(clock());
    let took = false;
    if ('stage' in body) {
      const s = body.stage;
      if (s === 1 || s === true || s === '1') { stage = 1; stageAt = now; took = true; }
      else if (s === 0 || s === false || s === '0' || s === null) { stage = 0; stageAt = now; took = true; }
    }
    if ('quns' in body) {
      const q = typeof body.quns === 'string' && /^\d+$/.test(body.quns) ? Number(body.quns) : body.quns;
      if (!Number.isInteger(q) || q < 0 || q > 7) return took;
      let at = now;
      const a = Number(body.at);
      if (body.at != null && Number.isFinite(a) && a <= now) at = a;   // a clock ahead of ours never makes a report "fresh"
      const fg = typeof body.fg === 'string' ? body.fg.replace(/[^\w .+-]/g, '').slice(0, 64) : '';
      last = { quns: q, fullscreen: body.fullscreen === true || body.fullscreen === 1 || body.fullscreen === '1' || body.fullscreen === 'true', fg, at };
      took = true;
    }
    return took;
  }

  function why() {
    if (!last) return 'no report';
    const age = Number(clock()) - last.at;
    if (!(age >= 0 && age < staleMs)) return 'stale';
    if (last.quns !== 5 && !SOFT_QUNS.has(last.quns)) return 'quns ' + last.quns;
    if (last.fullscreen) return 'fullscreen';
    if (stage) return 'stage';
    return WHY_QUIET;
  }

  function ok() { return why() === WHY_QUIET; }

  function state() {
    const w = why();
    return {
      ok: w === WHY_QUIET,
      why: w,
      report: last ? { ...last } : null,
      age: last ? Number(clock()) - last.at : null,
      stage,
      stageAt: stageAt || null,
    };
  }

  return { report, ok, state };
}
