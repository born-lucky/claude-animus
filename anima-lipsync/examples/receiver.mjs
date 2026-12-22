// The avatar's side of the voice feed, without an avatar: an HTTP server for POST /voice, the bookkeeping, and a mouth.
//   const r = await createReceiver({ port: 8778 })
//   r.mouth()        // the 15 visemes to show right now (they sum to 1)
//   await r.close()
// In Electron the server belongs in the main process and createVoice in the page (send it the messages over IPC).
// To put the visemes on a VRM face use ../lib/mouth.js as `lips` instead of the small object below.
import http from 'node:http'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createVoice } from '../lib/voice.js'
import { createLipSync, VISEMES } from '../lib/lipsync/index.js'
const F = createRequire(import.meta.url)('../lib/voicefeed.cjs')

export async function createReceiver({ port = 8778, log = () => {} } = {}) {
  const ls = createLipSync({ worker: false }), feed = F.createFeed(F.sameLine)
  let talk = null, loop = null
  const lips = {
    analyzeVoice: (pcm, rate, text, phones) => ls.analyze({ length: pcm.length, numberOfChannels: 1, sampleRate: rate, duration: pcm.length / rate, getChannelData: () => pcm }, text, { phones }),
    fromText: (text, secs) => ls.fromText(text, secs),
    start: (track, heard) => { talk = { track, heard } },
    stop: () => { talk = null },
    state: () => ({ talking: !!talk, visemes: talk ? mouth() : null })
  }
  const mouth = () => {
    if (talk) return talk.track.sample(Math.max(0, talk.heard()), {})
    return Object.fromEntries(VISEMES.map(v => [v, v === 'sil' ? 1 : 0]))
  }
  const voice = createVoice({ lips, hooks: {
    log: (...a) => log(a.join(' ')),
    ready() { voice.start(); clearInterval(loop); loop = setInterval(() => { if (!voice.tick()) { clearInterval(loop); loop = null } }, 8) }
  } })
  const idle = setInterval(() => { feed.tick(Date.now()); feed.logs().forEach(l => log(l)) }, 250)

  const server = http.createServer((req, res) => {
    const answer = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(text) }
    if (req.method !== 'POST' || req.url !== '/voice') { req.resume(); return answer(404, 'not found') }
    if (!F.allowed(req.headers)) { req.resume(); return answer(403, 'no') }   // a web page, or a name that is not this PC
    let parts = [], size = 0
    req.on('error', () => {})
    req.on('data', c => {
      size += c.length
      if (size <= F.MAX_BODY) return parts.push(c)
      if (parts) { parts = null; answer(413, 'too large'); req.destroy() }
    })
    req.on('end', () => {
      if (!parts) return
      const { msg, error } = F.parse(Buffer.concat(parts), Date.now())
      if (error) return answer(400, 'bad ' + error)
      if (feed.take(msg, Date.now())) voice.on(msg)
      answer(200, 'ok')
    })
  })
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok) })
  return { port: server.address().port, mouth, state: () => voice.state(),
    close: () => { clearInterval(idle); clearInterval(loop); voice.hush('', true); server.closeAllConnections(); return new Promise(ok => server.close(ok)) } }
}

const OPEN = { aa: 1, O: 0.8, E: 0.6, U: 0.45, I: 0.35, RR: 0.3, kk: 0.3, DD: 0.25, nn: 0.2, TH: 0.2, CH: 0.2, SS: 0.15, FF: 0.08, PP: 0, sil: 0 }
export const openness = v => Object.entries(OPEN).reduce((sum, [k, w]) => sum + (v[k] || 0) * w, 0)

/** One line of terminal: the strongest mouth shape and how far the mouth is open. */
export function bar(v) {
  const top = VISEMES.reduce((a, b) => (v[b] > v[a] ? b : a)), n = Math.round(openness(v) * 40)
  return `${top.padEnd(3)} |${'#'.repeat(n).padEnd(40)}|`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await createReceiver({ port: Number(process.env.PORT) || 8778, log: t => process.stdout.write(`\r${t}\n`) })
  console.log(`listening on http://127.0.0.1:${r.port}/voice   (Ctrl+C ends it)`)
  setInterval(() => process.stdout.write('\r' + bar(r.mouth())), 33)
}
