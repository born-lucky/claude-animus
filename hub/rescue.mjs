// Rescue for the instant lane: when a sentence sounds like a command but the plain patterns missed it
// ("could you maybe throw some Rammstein on", "make it a bit louder please", "bring up my discord"),
// Claude Haiku rewrites it into one canonical command the lane knows, and the lane runs that.
// One long-lived Claude Code process (stream-json, no tools, no MCP servers, short prompt), restarted every 40 turns
// so its context stays tiny: a rescue costs a fraction of a cent and about a second.
//   import { createRescue, looksLikeCommand } from './rescue.mjs'
//   const rescue = createRescue({ exe: claudeExe(), log })
//   const canon = await rescue.ask(text)   // 'play rammstein' | '' (not a command)
// CLI: node rescue.mjs "<text>"   (needs Claude Code logged in; spends a tiny amount of usage)
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { clean } from './commands.mjs'

const PROMPT = `You turn a spoken request into ONE command for a Windows PC assistant, or NONE.
Reply with the command only, lowercase, no punctuation, nothing else.
Commands you may output (fill the braces):
play {song or artist} | play {song} on youtube music | play {song} on spotify | pause | play | next | previous
volume {0-100} | volume up | volume down | mute
open {app or website name} | close {app name}
set a timer for {n} minutes | remind me to {thing} in {n} minutes | remind me to {thing} at {time}
search for {words} | search youtube for {words} | what time is it | what's the date
lock the pc | take a screenshot | show desktop | stop
Fix obvious speech-recognition mistakes in names (e.g. "romstein" -> "rammstein", "sabrina carpender" -> "sabrina carpenter").
If the request is a question, conversation, or anything else, reply NONE.`

const VERBS = /^(?:play|put|throw|queue|start|open|launch|close|quit|exit|kill|turn|set|make|pause|resume|skip|next|go|bring|pull|show|search|look|find|google|remind|mute|unmute|lower|raise|crank|blast|lock|take|stop|switch|listen|i want to (?:hear|listen)|let me hear|can i (?:hear|get))\b/
// Cheap local check, so ordinary conversation never waits on the rescue.
export function looksLikeCommand(text) {
  const t = clean(text); if (!t || t.split(' ').length > 22) return false
  if (/\?$/.test(String(text).trim()) && !/^(?:can|could|would|will) you\b/i.test(String(text).trim())) return false
  return VERBS.test(t.replace(/^(?:maybe|uh|um|so|and|like|yo|hey)\s+/g, ''))
}

export function createRescue({ exe = 'claude', model = 'haiku', log = () => {}, timeoutMs = 4000, maxTurns = 40 } = {}) {
  let proc = null, buf = '', turns = 0, waiting = null, chain = Promise.resolve()
  function start() {
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', model,
      '--system-prompt', PROMPT, '--tools', '', '--strict-mcp-config', '--setting-sources', 'project', '--disable-slash-commands', '--permission-mode', 'dontAsk']
    proc = spawn(exe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: process.env.TEMP || process.cwd(), env: { ...process.env, ANIMA_RESCUE: '1' } })
    turns = 0; buf = ''
    const me = proc
    proc.stdout.on('data', d => {
      buf += d; let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i); buf = buf.slice(i + 1)
        let j; try { j = JSON.parse(l) } catch { continue }
        if (j.type === 'result' && waiting) { const w = waiting; waiting = null; w(String(j.result || '').trim()); log('rescue turn', (j.total_cost_usd || 0).toFixed(5), (j.duration_ms || 0) + 'ms') }
      }
    })
    proc.stderr.on('data', () => {}); proc.stdin.on('error', () => {})
    proc.on('exit', () => { if (proc === me) { proc = null; if (waiting) { const w = waiting; waiting = null; w('') } } })
    proc.on('error', () => { if (proc === me) proc = null })
  }
  function stop() { const p = proc; proc = null; try { p && p.kill() } catch {} }
  function once(text) {
    return new Promise(res => {
      try {
        if (!proc || turns >= maxTurns) { stop(); start() }
        turns++
        const t = setTimeout(() => { if (waiting) { waiting = null; stop(); res('') } }, timeoutMs)
        waiting = v => { clearTimeout(t); res(v) }
        proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: String(text).slice(0, 400) } }) + '\n')
      } catch { waiting = null; res('') }
    })
  }
  // -> canonical command text, or '' when it is not a command (or the rescue is away)
  async function ask(text) {
    const job = chain.then(() => once(text)); chain = job.catch(() => {})
    const out = (await job).split('\n')[0].trim().toLowerCase().replace(/[.!?"]+$/g, '')
    return !out || /^none\b/.test(out) || out.length > 160 ? '' : out
  }
  return { ask, warm: () => { if (!proc) start() }, stop }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = process.argv.slice(2).join(' ')
  const r = createRescue({ log: (...a) => console.error(...a) })
  const t0 = Date.now(); const a = await r.ask(text); const t1 = Date.now()
  const b = await r.ask('turn it up a little'); const t2 = Date.now()
  console.log(JSON.stringify({ looksLikeCommand: looksLikeCommand(text), canon: a, firstMs: t1 - t0, warmCanon: b, warmMs: t2 - t1 }))
  r.stop(); process.exit(0)
}
