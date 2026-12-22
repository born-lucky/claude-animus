// Test helper: runs the chat panel in a hidden, muted Edge and saves a picture (shot.png).
//   node test-ui.mjs                      checks the panel with nothing real sent: sounds, sent ticks, growing input, mic state, chats sheet
//   node test-ui.mjs "message"            sends one real message to Anima (she will answer, and speak if speaking is on)
//   node test-ui.mjs --options[:pVoice|pAdv]
import { spawn } from 'node:child_process'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
const msg = process.argv[2] || '--ui'
const URL0 = 'http://127.0.0.1:8770/'
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const prof = mkdtempSync(tmpdir() + '/kh-')
const ed = spawn(edge, ['--headless=new', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=9334', '--user-data-dir=' + prof, '--window-size=460,1000', msg === '--ui' ? 'about:blank' : URL0], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
let page
for (let i = 0; i < 40 && !page; i++) { await sleep(250); try { page = (await (await fetch('http://127.0.0.1:9334/json')).json()).find(t => t.type === 'page') } catch {} }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
let id = 0; const waits = {}; const errs = []
ws.onmessage = e => { const j = JSON.parse(e.data); if (j.id && waits[j.id]) { waits[j.id](j.result); delete waits[j.id] } if (j.method === 'Runtime.exceptionThrown') errs.push(j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text) }
const call = (method, params = {}) => new Promise(r => { const i = ++id; waits[i] = r; ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async x => { const r = await call('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) errs.push('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result && r.result.value }
const snap = async (file, opt = {}) => { const shot = await call('Page.captureScreenshot', { format: 'png', ...opt }); writeFileSync(file, Buffer.from(shot.data, 'base64')) }
const done = code => { ws.close(); ed.kill(); process.exit(code) }
await call('Runtime.enable')

if (msg === '--ui') {
  // Nothing real is sent: the page's server calls for say/send/mic and its live events are replaced by stand-ins.
  const mock = `(() => {
    window.__es = []; window.EventSource = function () { const o = { close() {}, onmessage: null, onerror: null }; window.__es.push(o); return o }
    window.__mock = { say: 'ok', send: 'ok', game: 0, chime: true }
    const F = window.fetch.bind(window); window.__realFetch = F
    const J = (x, ms = 30) => new Promise(r => setTimeout(() => r(new Response(JSON.stringify(x))), ms))
    window.fetch = (u, o) => {
      u = String(u)
      if (u.endsWith('/api/say')) return __mock.say === 'ok' ? J({ ok: true }) : Promise.reject(new Error('down'))
      if (u.endsWith('/api/send')) return J(__mock.send === 'ok' ? { ok: true, chat: 'Test chat' } : { ok: false, error: 'offline' })
      if (u.endsWith('/api/mic')) return new Promise(r => { __mock.micDone = t => r(new Response(JSON.stringify(t))) })
      if (u.includes('/api/mic/stop')) { __mock.micDone && __mock.micDone({ text: '', reason: 'cancel' }); return J({ ok: true }) }
      if (u.includes(':8768/game')) return Promise.resolve(new Response(String(__mock.game)))
      if (u.includes(':8765/settings/data')) return J({ sound: { chime: __mock.chime } }, 5)
      return F(u, o)
    }
  })()`
  await call('Page.enable'); await call('Page.addScriptToEvaluateOnNewDocument', { source: mock })
  await call('Page.navigate', { url: URL0 }); await sleep(2500)
  const results = []; let fails = 0
  const check = (name, ok, info = '') => { results.push((ok ? 'PASS ' : 'FAIL ') + name + (info !== '' ? '  [' + info + ']' : '')); if (!ok) fails++ }
  const played = () => ev(`sfx.played.join(' ')`)
  const fire = o => ev(`__es[0].onmessage({ data: ${JSON.stringify(JSON.stringify(o))} }); 1`)
  const key = (k, shift) => ev(`(() => { const e = new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, shiftKey: ${!!shift}, bubbles: true, cancelable: true }); document.getElementById('in').dispatchEvent(e); return e.defaultPrevented })()`)
  const type = t => ev(`(() => { const i = document.getElementById('in'); i.value = ${JSON.stringify(t)}; i.dispatchEvent(new Event('input')); return i.offsetHeight + '|' + i.style.overflowY + '|' + innerHeight })()`)

  check('real settings and game endpoints readable from the page', await ev(`Promise.all([__realFetch('http://127.0.0.1:8765/settings/data').then(r => r.json()).then(s => typeof s.sound.chime), __realFetch('http://127.0.0.1:8768/game').then(r => r.text())]).then(a => a[0] === 'boolean' && /^[01]$/.test(a[1].trim())).catch(e => false)`))
    check('open chime on a real open', (await played()) === 'open:played', await played())

  // growing input
  const h1 = +(await type('hi')).split('|')[0]
  const long = Array.from({ length: 14 }, (_, i) => 'line ' + (i + 1) + ' of a longer message that should stay fully visible').join('\n')
  const [h2, o2, ih] = (await type(long)).split('|'); check('input grows past the old 140px cap', +h2 > 300 && o2 === 'hidden', h1 + ' -> ' + h2)
  const [h3, o3] = (await type(long + '\n' + long + '\n' + long + '\n' + long)).split('|'); check('input stops near 60% of the window, then scrolls', Math.abs(+h3 - Math.round(ih * 0.6)) <= 2 && o3 === 'auto', h3 + ' of ' + ih)
  await type(long)
  check('Shift+Enter does not send', (await key('Enter', true)) === false && (await ev(`document.querySelectorAll('.st').length`)) === 0)
  await snap('shot-typing.png')

  // send to Anima: Sending, then Sent
  check('Enter sends', (await key('Enter')) === true)
  check('"Sending" state shows', (await ev(`document.querySelector('.st').className + '|' + document.querySelector('.st').textContent`)) === 'st sending|Sending')
  check('input shrinks after sending', +(await ev(`document.getElementById('in').offsetHeight`)) === h1 && (await ev(`document.getElementById('in').value`)) === '')
  await sleep(600)
  check('"Sent" tick shows', /^st sent\|Sent$/.test(await ev(`document.querySelector('.st').className + '|' + document.querySelector('.st').textContent`)))
  check('send sound', (await played()).endsWith('send:played'), await played())

  // reply
  await fire({ type: 'user', text: long }); await fire({ type: 'busy', busy: true }); await fire({ type: 'delta', text: 'Hello ' }); await fire({ type: 'done', text: 'Hello there.' }); await fire({ type: 'busy', busy: false }); await sleep(200)
  check('own message is not echoed twice', (await ev(`[...document.querySelectorAll('#log .m.me')].filter(m => m.textContent.startsWith('line 1 of')).length`)) === 1)
  check('reply sound when the reply finishes', (await played()).endsWith('reply:played'))

  // failure to Anima
  await ev(`__mock.say = 'down'; 1`); await type('this one fails'); await key('Enter'); await sleep(600)
  const failTxt = await ev(`[...document.querySelectorAll('.st')].pop().className + '|' + [...document.querySelectorAll('.st')].pop().textContent`)
  check('failure shows a gentle inline error with retry', failTxt === 'st fail|Not sent · Retry', failTxt)
  check('error sound', (await played()).endsWith('error:played'))
  await ev(`__mock.say = 'ok'; [...document.querySelectorAll('.st')].pop().click(); 1`); await sleep(600)
  check('retry sends it', /st sent/.test(await ev(`[...document.querySelectorAll('.st')].pop().className`)) && (await ev(`[...document.querySelectorAll('#log .m.me')].filter(m => m.textContent === 'this one fails').length`)) === 1)

  // straight to another chat
  await ev(`peekChat = { id: 'test-chat', title: 'Test chat', canSend: true }; document.getElementById('useChat').click(); 1`)
  await type('to a chat'); await ev(`document.getElementById('mic').click(); 1`); await fire({ type: 'sent', ok: true, chat: 'Test chat', text: 'to a chat' }); await sleep(600)
  const sentTo = await ev(`[...document.querySelectorAll('.st')].pop().textContent + '|' + [...document.querySelectorAll('#log .m.sys')].filter(m => /Sent to Test chat/.test(m.textContent)).length`)
  check('direct send shows "Sent to <chat>" once', sentTo === 'Sent to Test chat|0', sentTo)
  check('tap + send sounds on the send button', /tap:played send:played$/.test(await played()), (await played()).split(' ').slice(-3).join(' '))
  await ev(`__mock.send = 'fail'; 1`); await type('chat is offline'); await key('Enter'); await sleep(600)
  check('direct send failure is inline', (await ev(`[...document.querySelectorAll('.st')].pop().textContent`)) === 'Could not reach Test chat · Retry')
  await ev(`__mock.send = 'ok'; document.getElementById('toX').click(); 1`)

  // mic
  await ev(`document.getElementById('mic').click(); 1`); await sleep(300)
  const recState = await ev(`[document.getElementById('mic').classList.contains('rec'), document.getElementById('bar').classList.contains('rec'), document.getElementById('status').textContent, document.getElementById('in').placeholder, getComputedStyle(document.getElementById('mic'), '::before').animationName].join('|')`)
  check('mic shows listening', recState === 'true|true|Listening…|Listening…|ring', recState)
  check('listen sound when the mic starts', (await played()).endsWith('listen:played'))
  await snap('shot.png')
  await ev(`__mock.micDone({ text: 'said out loud' }); 1`); await sleep(1300)
  check('mic stops: state clears, listen-end then send', (await ev(`document.getElementById('mic').classList.contains('rec')`)) === false && /listen-end:played send:played$/.test(await played()), (await played()).split(' ').slice(-2).join(' '))
  await ev(`document.getElementById('mic').click(); 1`); await sleep(200); await ev(`__mock.micDone({ text: '', reason: 'mic offline' }); 1`); await sleep(300)
  check('mic failure: inline note + error sound', (await played()).endsWith('error:played') && (await ev(`[...document.querySelectorAll('#log .m.sys')].pop().textContent`)) === 'Mic is not running')

  // gear tap, then silence when the chime setting is off or a game is in front
  await ev(`document.getElementById('optBtn').click(); 1`); await sleep(700)
  check('tap sound on the gear', (await played()).endsWith('tap:played'))
  await snap('shot-options.png'); await ev(`document.querySelectorAll('.opt').forEach(o => o.classList.remove('open')); 1`); await sleep(300)
  await ev(`__mock.chime = false; 1`); await sleep(5200)
  check('silent when sound.chime is off', (await ev(`sfx.play('send')`)) === 'off')
  await ev(`__mock.chime = true; __mock.game = 1; 1`); await sleep(5200)
  check('silent in game mode', (await ev(`sfx.play('reply')`)) === 'off')
  await ev(`__mock.game = 0; 1`)

  // chats sheet
  await ev(`document.getElementById('chatsBtn').click(); 1`); await sleep(1500)
  const sheet = await ev(`document.getElementById('list').innerText`)
  const secs = await ev(`[...document.querySelectorAll('#list .sec')].map(s => s.firstChild.textContent).join(',')`)
  check('chats sheet groups: needs you first', /^(Needs you,)?(Active,?)?(Recent)?$/.test(secs) && secs.length > 0, secs)
  await snap('shot-chats.png')
  await ev(`document.querySelector('#list .c').click(); 1`); await sleep(1200)
  check('a chat opens from the sheet', (await ev(`document.getElementById('peek').children.length`)) > 0)

  // a reload must not chime again
  await call('Page.reload'); await sleep(2500)
  check('no open chime on reload', (await played()) === '', await played())

  console.log(results.join('\n')); console.log('\nCHATS SHEET:\n' + sheet.slice(0, 1500)); console.log('\nERRORS:', errs)
  console.log(fails || errs.length ? `\n${fails} FAILED, ${errs.length} page errors` : '\nALL PASSED, no page errors')
  done(fails || errs.length ? 1 : 0)
}
await sleep(1500)
if (msg.startsWith('--options')) {   // node test-ui.mjs --options[:pVoice|pAdv]
  await ev(`document.getElementById('optBtn').click(); 1`); await sleep(1200)
  const sub = msg.split(':')[1]; if (sub) { await ev(`[...document.querySelectorAll('#pRoot .row.act')].find(r => r.textContent.includes(${JSON.stringify(sub === 'pVoice' ? 'Voice' : 'Advanced')})).click(); 1`); await sleep(600) }
  console.log('OPTIONS TEXT:\n' + await ev(`document.querySelector('.opt').innerText`)); console.log('ERRORS:', errs)
  await snap('shot.png', { captureBeyondViewport: true }); done(0)
}
await ev(`document.getElementById('in').value = ${JSON.stringify(msg)}; document.getElementById('mic').click(); 1`)
for (let i = 0; i < 60; i++) { await sleep(1000); const s = await (await fetch('http://127.0.0.1:8770/api/state')).json(); if (!s.busy && i > 2) break }
await sleep(800)
console.log('PAGE TEXT:\n' + await ev(`document.getElementById('log').innerText`))
console.log('SOUNDS:', await ev(`sfx.played.join(' ')`))
console.log('ERRORS:', errs)
await snap('shot.png')
done(0)
