// Spotify for Anima's instant lane: search a track and start it on your Spotify (app or web player) in ~0.5 s.
// Uses the official Web API with Authorization Code + PKCE (no client secret). Needs Spotify Premium for playback control.
// One-time setup: say "connect Spotify" (or node spotify.mjs setup), or  node spotify.mjs login <clientId>   (opens the Spotify consent page; redirect http://127.0.0.1:8791/callback)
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

// One-step connect from inside Anima ("connect Spotify"): a small local page walks through it. Spotify only lets
// an app control playback for its own developer, so each person makes a free "app" on their account once (Spotify
// requires Premium for that, Feb 2026), pastes its Client ID here, and approves. Returns the page URL, '' if already open.
let setupSrv = null
const PAGE = (msg = '') => `<!doctype html><meta charset="utf-8"><title>Connect Spotify to Anima</title>
<style>body{font:15px "Segoe UI",sans-serif;background:#eef6fb;color:#123;margin:0;display:grid;place-items:center;min-height:100vh}
.c{background:rgba(255,255,255,.75);border:1px solid #cfe6f3;border-radius:14px;padding:28px 32px;max-width:560px;box-shadow:0 8px 30px #9cc8e033}
h1{font-size:20px;margin:0 0 6px}ol{padding-left:20px;line-height:1.7}code{background:#e3f1f9;padding:2px 6px;border-radius:5px}
input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #b9dcef;border-radius:8px;font:inherit;margin:8px 0}
button{background:#5fb4e0;color:#fff;border:0;border-radius:8px;padding:10px 18px;font:inherit;cursor:pointer}a{color:#2a86b8}.m{color:#b24}.s{color:#567;font-size:13px}</style>
<div class="c"><h1>Connect Spotify to Anima</h1><p class="s">Needs Spotify Premium. Without Premium, Anima plays your songs on YouTube Music instead.</p>
<ol><li><a href="https://developer.spotify.com/dashboard/create" target="_blank">Open the Spotify dashboard</a> and sign in.</li>
<li>App name: <code>Anima</code>. Redirect URI: <code>${REDIRECT}</code> <button type="button" onclick="navigator.clipboard.writeText('${REDIRECT}')">Copy</button>. Tick <b>Web API</b>, agree, Save.</li>
<li>Copy the <b>Client ID</b> from the app page and paste it here:</li></ol>
<form method="post" action="/start"><input name="id" placeholder="Client ID" pattern="[0-9a-fA-F]{32}" required autofocus><button>Connect</button></form>
<p class="m">${msg}</p></div>`
export function setup() {
  if (setupSrv) return Promise.resolve('')
  let pend = null
  return new Promise(res => {
    const srv = setupSrv = http.createServer(async (rq, rs) => {
      const u = new URL(rq.url, REDIRECT)
      const html = (code, body) => { rs.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }); rs.end(body) }
      if (u.pathname === '/' && rq.method === 'GET') return html(200, PAGE())
      if (u.pathname === '/start' && rq.method === 'POST') {
        let b = ''; for await (const d of rq) { b += d; if (b.length > 2000) break }
        const id = (new URLSearchParams(b).get('id') || '').trim()
        if (!/^[0-9a-fA-F]{32}$/.test(id)) return html(400, PAGE('That does not look like a Client ID (32 letters and numbers).'))
        const verifier = randomBytes(48).toString('base64url'), state = randomBytes(12).toString('hex')
        pend = { id, verifier, state }
        rs.writeHead(302, { location: 'https://accounts.spotify.com/authorize?' + form({ client_id: id, response_type: 'code', redirect_uri: REDIRECT, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'), scope: SCOPES, state }) })
        return rs.end()
      }
      if (u.pathname === '/callback') {
        const code = u.searchParams.get('code')
        if (!pend || !code || u.searchParams.get('state') !== pend.state) return html(400, PAGE('Spotify said: ' + String(u.searchParams.get('error') || 'try again').replace(/[<>&"]/g, '') + '. Check the Redirect URI matches exactly.'))
        const r = await req('POST', 'https://accounts.spotify.com/api/token', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: pend.id, code_verifier: pend.verifier }) })
        if (!(r.status === 200 && r.json && r.json.refresh_token)) return html(500, PAGE('Spotify did not accept it (' + r.status + '). Try Connect again.'))
        store({ client_id: pend.id, access_token: r.json.access_token, refresh_token: r.json.refresh_token, expires_at: Date.now() + r.json.expires_in * 1e3 })
        html(200, '<body style="font:16px Segoe UI;padding:40px;background:#eef6fb">Spotify is connected. Say "Hey Anima, play ... on Spotify". You can close this tab.</body>')
        setTimeout(() => { try { srv.close() } catch {} ; setupSrv = null }, 500); return
      }
      rs.writeHead(404); rs.end()
    })
    srv.on('error', () => { setupSrv = null; res('') })
    srv.listen(PORT, '127.0.0.1', () => res(`http://127.0.0.1:${PORT}/`))
    setTimeout(() => { try { srv.close() } catch {} ; setupSrv = null }, 15 * 60e3).unref()
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, ...rest] = process.argv.slice(2); const arg = rest.join(' ')
  const out = o => { console.log(JSON.stringify(o)); process.exit(0) }
  if (cmd === 'login') login(arg).then(ok => out({ ok }))
  else if (cmd === 'setup') setup().then(u => console.log(u || 'already open'))
  else if (cmd === 'status') out({ configured: configured() })
  else if (cmd === 'search') search(arg).then(out)
  else if (cmd === 'devices') devices().then(out)
  else if (cmd === 'play') play(arg).then(out)
  else { console.log('node spotify.mjs login <clientId> | status | search "<q>" | play "<q>" | devices'); process.exit(1) }
}
