import { createRequire } from 'module'; const u = createRequire(import.meta.url)('../unit.js')
const was = [{ x: 0, y: 0, width: 1920, height: 1032 }, { x: -1920, y: 0, width: 1920, height: 1008 }, { x: 1920, y: 0, width: 1080, height: 1872 }]
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; if (bad < 10) console.log('FAIL', m) } }
for (const F of [240, 403, 800]) for (const gh of [66, 114, 200]) for (let x = -2600; x <= 3600; x += 37) for (let y = -500; y <= 2400; y += 41) {
  const r = u.rest(x, y, F, gh, was), hw = u.glassW(F) / 2
  const inOne = was.some(w => r.cx - hw >= w.x - 1 && r.cx + hw <= w.x + w.width + 1 && r.top - F - u.GAP >= w.y && (r.top + gh <= w.y + w.height))
  ok(inOne, `F${F} gh${gh} ${x},${y} -> ${r.cx},${r.top}`); const r2 = u.rest(r.cx, r.top, F, gh, was); ok(r2.cx === r.cx && r2.top === r.top, 'not stable ' + x + ',' + y)
  const p = u.winPos(r.cx, r.top), b = u.unitOf(p); ok(Math.abs(b.cx - r.cx) <= 0.5 && b.top === r.top, 'roundtrip')
}
for (let F = 240; F <= 800; F++) { const c = u.canvas(F); ok(c.left >= 0 && c.top >= 0 && c.bottom >= -1 && Math.abs((c.bottom + 0.06 * F) - u.SOLE) <= 1, 'canvas ' + F) }
console.log(`${n - bad}/${n} pass`); process.exit(bad ? 1 : 0)
