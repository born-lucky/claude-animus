// ROPE-1 (Dec 20, the user): grab-and-pull feels like towing her on a rope in space.
// The farther the pull, the harder the rope tugs: she follows with weight, a little drag, and a swing.
// Pure physics, no Electron: main.js feeds it the cursor every tick and moves the window to body().
'use strict'

const DEF = {
  slack: 24,      // px of loose rope: inside it she barely drifts
  k: 38,          // rope stiffness (1/s^2 per px of stretch past the slack)
  damp: 9,        // damping of the stretch rate along the rope (stops the rubber-band snap)
  drag: 1.6,      // space drag (1/s): she glides, then settles
  maxLag: 240,    // px: the rope never stretches farther than this (she is hauled along)
  maxAcc: 9000,   // px/s^2 cap, so a flick never jerks her
  glide: 9,     // drag multiplier after release (a soft, quick settle)
  slackDrag: 5,   // extra drag while held inside the slack: the rope in your hand steadies her
  maxCursorV: 6000, // px/s cap on the cursor speed estimate (a jump between ticks is not a flick)
  stop: 12        // px/s: below this after release she is at rest
}

function createRope(opts = {}) {
  const P = Object.assign({}, DEF, opts)
  let x = 0, y = 0, vx = 0, vy = 0, ox = 0, oy = 0, held = false, cx = 0, cy = 0
  let ax = 0, ay = 0, tension = 0, cvx = 0, cvy = 0, pcx = 0, pcy = 0, since = 0

  return {
    P,
    // grab: body top-left (bx, by), cursor (gx, gy) -> the rope is tied where she was grabbed
    grab(bx, by, gx, gy) { x = bx; y = by; ox = gx - bx; oy = gy - by; cx = pcx = gx; cy = pcy = gy; cvx = cvy = since = 0; held = true; vx *= 0.3; vy *= 0.3 },
    release() { held = false },
    pull(gx, gy) { cx = gx; cy = gy },
    held: () => held,
    resting: () => !held && Math.hypot(vx, vy) < P.stop,
    step(dt) {
      dt = Math.min(Math.max(dt, 0), 0.05)
      // the cursor's own speed (smoothed): the rope damps how fast it STRETCHES, not how fast she moves
      since += dt
      if (cx !== pcx || cy !== pcy || since > 0.05) {
        const a = Math.min(1, since / 0.04)
        const cap = v => Math.max(-P.maxCursorV, Math.min(P.maxCursorV, v))
        cvx += (cap((cx - pcx) / Math.max(since, 1e-3)) - cvx) * a; cvy += (cap((cy - pcy) / Math.max(since, 1e-3)) - cvy) * a
        pcx = cx; pcy = cy; since = 0
      }
      // sub-steps keep it stable at any frame rate
      const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n
      for (let i = 0; i < n; i++) {
        let fx = 0, fy = 0, inSlack = true
        tension = 0
        if (held) {
          const tx = x + ox, ty = y + oy           // where the rope is tied on her
          const dx = cx - tx, dy = cy - ty, d = Math.hypot(dx, dy)
          if (d > P.slack && d > 1e-6) {
            const ux = dx / d, uy = dy / d, ext = d - P.slack
            const stretch = (cvx - vx) * ux + (cvy - vy) * uy   // + = the rope is getting longer
            inSlack = false
            // near the end of the rope it stiffens smoothly, so the haul never snaps
            const near = Math.max(0, (d - 0.7 * P.maxLag) / (0.3 * P.maxLag))
            const kk = P.k * (1 + 6 * near * near), sp = kk * ext
            let f = sp + Math.max(-sp, Math.min(sp, P.damp * stretch))   // a rope only pulls, never pushes
            if (f < 0) f = 0
            tension = f
            fx += ux * f; fy += uy * f
          }
        }
        const dr = held ? P.drag + (inSlack ? P.slackDrag : 0) : P.drag * P.glide
        fx -= vx * dr; fy -= vy * dr
        const a = Math.hypot(fx, fy)
        if (a > P.maxAcc) { fx *= P.maxAcc / a; fy *= P.maxAcc / a }
        if (held) {   // she never overtakes your hand by much: a soft brake once she is faster than the cursor (a little swing, no fly-by)
          const sp = Math.hypot(vx, vy), vmax = 1.1 * Math.hypot(cvx, cvy) + 250
          if (sp > vmax) { const b = Math.min((sp - vmax) * 10, 20000) / sp; fx -= vx * b; fy -= vy * b }
        }
        ax = fx; ay = fy
        vx += fx * h; vy += fy * h
        x += vx * h; y += vy * h
        if (held) {                                  // inextensible past maxLag: hauled along, the speed into the rope is removed
          const tx = x + ox, ty = y + oy, dx = cx - tx, dy = cy - ty, d = Math.hypot(dx, dy)
          if (d > P.maxLag) {
            const ux = dx / d, uy = dy / d, over = d - P.maxLag
            x += ux * over; y += uy * over
            const away = vx * ux + vy * uy
            if (away < 0) { vx -= ux * away; vy -= uy * away }
          }
        }
      }
      if (!held && Math.hypot(vx, vy) < P.stop) { vx = 0; vy = 0 }
      return this.state()
    },
    // keep her on screen: r = {x, y, w, h} allowed area for the body's top-left; a soft bounce off the edge
    clamp(minX, minY, maxX, maxY) {
      if (x < minX) { x = minX; if (vx < 0) vx = -vx * 0.25 }
      if (x > maxX) { x = maxX; if (vx > 0) vx = -vx * 0.25 }
      if (y < minY) { y = minY; if (vy < 0) vy = -vy * 0.25 }
      if (y > maxY) { y = maxY; if (vy > 0) vy = -vy * 0.25 }
    },
    state() {
      const tx = x + ox, ty = y + oy, dx = cx - tx, dy = cy - ty
      return { x, y, vx, vy, ax, ay, tension, held, ropeX: held ? dx : 0, ropeY: held ? dy : 0, tieX: ox, tieY: oy }
    },
    set(bx, by) { x = bx; y = by; vx = vy = 0 },
    // MOVE-1: let go = she comes to rest exactly where she was pulled to: one smooth, critically damped move that keeps her speed at the start (no jump, no sailing past the hand)
    settle(tx, ty, dt, w = 13) {
      const n = Math.max(1, Math.ceil(dt / 0.004)), h = Math.min(dt, 0.05) / n
      for (let i = 0; i < n; i++) { ax = w * w * (tx - x) - 2 * w * vx; ay = w * w * (ty - y) - 2 * w * vy; vx += ax * h; vy += ay * h; x += vx * h; y += vy * h }
      if (Math.abs(tx - x) < 1 && Math.abs(ty - y) < 1 && Math.hypot(vx, vy) < 20) { x = tx; y = ty; vx = vy = 0; return true }
      return false
    }
  }
}

module.exports = { createRope, DEF }
