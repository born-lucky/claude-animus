// cdp.mjs <expression | @file.js> [page-url-filter] [suffix]
// Evaluates JavaScript in AIRI's window via the Chrome DevTools Protocol.
// AIRI must be started with --remote-debugging-port=9229 (the installer's shortcut does this).
// With @file.js the file's text is used, followed by [suffix] (e.g. call arguments).
import { readFileSync } from 'node:fs'
const port = process.env.KOTONE_CDP_PORT || 9229
let expr = process.argv[2] || ''
if (expr.startsWith('@')) expr = readFileSync(expr.slice(1), 'utf8') + (process.argv[4] || '')
const want = process.argv[3] || 'synced-leader=true'
let list
try { list = await (await fetch(`http://127.0.0.1:${port}/json`)).json() } catch {
  console.error(`AIRI DevTools port ${port} not reachable: start AIRI with the "Kotone AIRI" shortcut`); process.exit(1)
}
const page = list.find(p => p.type === 'page' && p.url.includes(want)) || list.find(p => p.type === 'page')
if (!page) { console.error('no AIRI page found'); process.exit(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
const t = setTimeout(() => { console.error('timeout'); process.exit(1) }, 12000)
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id === 1) { clearTimeout(t); console.log(JSON.stringify(d.result?.result?.value ?? d.result, null, 1)); ws.close() } }
ws.onerror = () => { console.error('CDP websocket error'); process.exit(1) }
