// Spotify for Anima's instant lane: search a track and start it on your Spotify (app or web player) in ~0.5 s.
// Uses the official Web API with Authorization Code + PKCE (no client secret). Needs Spotify Premium for playback control.
// One-time setup:  node spotify.mjs login <clientId>   (opens the Spotify consent page; redirect http://127.0.0.1:8791/callback)
// Token file: <KOTONE_HOME>/spotify.json { client_id, access_token, refresh_token, expires_at }
//   node spotify.mjs status | search "<q>" | play "<q>" | devices
import http from 'node:http'
import https from 'node:https'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const KHOME = () => process.env.KOTONE_HOME || join(process.env.USERPROFILE || '.', 'kotone')
const FILE = () => join(KHOME(), 'spotify.json')
const PORT = 8791, REDIRECT = `http://127.0.0.1:${PORT}/callback`
const SCOPES = 'user-modify-playback-state user-read-playback-state user-read-currently-playing'

const load = () => { try { return JSON.parse(readFileSync(FILE(), 'utf8')) } catch { return null } }
const store = j => { const f = FILE(); writeFileSync(f + '.tmp', JSON.stringify(j, null, 1)); renameSync(f + '.tmp', f) }
export const configured = () => { const j = load(); return !!(j && j.client_id && j.refresh_token) }

function req(method, url, { headers = {}, body = null, ms = 3000 } = {}) {
  return new Promise(res => {
    let done = false; const end = v => { if (!done) { done = true; clearTimeout(t); res(v) } }
    const t = setTimeout(() => { try { r.destroy() } catch {} ; end({ status: 0, json: null }) }, ms)
    const r = https.request(url, { method, headers: { ...headers, ...(body != null ? { 'content-length': Buffer.byteLength(body) } : {}) } }, x => {
      let b = ''; x.setEncoding('utf8'); x.on('data', d => b += d)
      x.on('end', () => { let j = null; try { j = b ? JSON.parse(b) : null } catch {} ; end({ status: x.statusCode, json: j }) })
    })
    r.on('error', () => end({ status: 0, json: null })); r.end(body == null ? undefined : body)
  })
}
const form = o => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&')

let refreshing = null
export async function token() {
  const j = load(); if (!j || !j.client_id) return ''
  if (j.access_token && j.expires_at > Date.now() + 60e3) return j.access_token
  if (!j.refresh_token) return ''
  if (!refreshing) refreshing = (async () => {
    const r = await req('POST', 'https://accounts.spotify.com/api/token', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'refresh_token', refresh_token: j.refresh_token, client_id: j.client_id }) })
    refreshing = null
    if (r.status !== 200 || !r.json) return ''
    const n = { ...j, access_token: r.json.access_token, refresh_token: r.json.refresh_token || j.refresh_token, expires_at: Date.now() + (r.json.expires_in || 3600) * 1e3 }
    store(n); return n.access_token
  })()
  return refreshing
}
const api = async (method, path, body) => {
  const t = await token(); if (!t) return { status: 401, json: null }
  return req(method, 'https://api.spotify.com/v1' + path, { headers: { authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : null })
}

export async function search(q) {
  const r = await api('GET', '/search?type=track&limit=1&q=' + encodeURIComponent(q))
  const it = r.json && r.json.tracks && r.json.tracks.items && r.json.tracks.items[0]
  return it ? { id: it.id, uri: it.uri, name: it.name, artist: (it.artists[0] || {}).name || '' } : null
}
export async function devices() { const r = await api('GET', '/me/player/devices'); return (r.json && r.json.devices) || [] }
const pickDevice = ds => ds.find(d => d.is_active) || ds.find(d => d.type === 'Computer') || ds[0]

// Play free text. openPlayer() is called when no Spotify device is up (opens the app or the web player), then we wait for it.
// -> { ok, track, why }
export async function play(q, openPlayer) {
  const tr = await search(q); if (!tr) return { ok: false, why: 'not found' }
  let ds = await devices()
  if (!ds.length && openPlayer) { await openPlayer(); for (let i = 0; i < 16 && !ds.length; i++) { await new Promise(r => setTimeout(r, 500)); ds = await devices() } }
  const d = pickDevice(ds); if (!d) return { ok: false, track: tr, why: 'no device' }
  const r = await api('PUT', '/me/player/play?device_id=' + encodeURIComponent(d.id), { uris: [tr.uri] })
  return r.status >= 200 && r.status < 300 ? { ok: true, track: tr, device: d.name } : { ok: false, track: tr, why: 'play ' + r.status + (r.status === 403 ? ' (needs Premium)' : '') }
}

// One-time login with PKCE through a loopback page.
export function login(clientId) {
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(12).toString('hex')
  const url = 'https://accounts.spotify.com/authorize?' + form({ client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state })
  return new Promise(done => {
    const srv = http.createServer(async (rq, rs) => {
      const u = new URL(rq.url, REDIRECT); if (u.pathname !== '/callback') { rs.writeHead(404); return rs.end() }
      const code = u.searchParams.get('code')
      if (!code || u.searchParams.get('state') !== state) { rs.writeHead(400, { 'content-type': 'text/plain' }); rs.end('Spotify login failed: ' + (u.searchParams.get('error') || 'bad state')); srv.close(); return done(false) }
      const r = await req('POST', 'https://accounts.spotify.com/api/token', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier }) })
      const ok = r.status === 200 && r.json && r.json.refresh_token
      if (ok) store({ client_id: clientId, access_token: r.json.access_token, refresh_token: r.json.refresh_token, expires_at: Date.now() + r.json.expires_in * 1e3 })
      rs.writeHead(ok ? 200 : 500, { 'content-type': 'text/html; charset=utf-8' })
      rs.end(ok ? '<body style="font:16px Segoe UI;padding:40px">Spotify is connected to Anima. You can close this tab.</body>' : 'Token exchange failed (' + r.status + ')')
      srv.close(); done(!!ok)
    })
    srv.listen(PORT, '127.0.0.1', () => { spawn('cmd.exe', ['/c', 'start', '', url.replace(/&/g, '^&')], { windowsHide: true, detached: true, stdio: 'ignore' }).unref(); console.log('Opened Spotify consent page. Waiting...') })
    setTimeout(() => { try { srv.close() } catch {} ; done(false) }, 5 * 60e3)
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, ...rest] = process.argv.slice(2); const arg = rest.join(' ')
  const out = o => { console.log(JSON.stringify(o)); process.exit(0) }
  if (cmd === 'login') login(arg).then(ok => out({ ok }))
  else if (cmd === 'status') out({ configured: configured() })
  else if (cmd === 'search') search(arg).then(out)
  else if (cmd === 'devices') devices().then(out)
  else if (cmd === 'play') play(arg).then(out)
  else { console.log('node spotify.mjs login <clientId> | status | search "<q>" | play "<q>" | devices'); process.exit(1) }
}
