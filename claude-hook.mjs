// Claude Code hook for Kotone. One small script handles four events and never blocks Claude:
//   Stop              -> she says the reply Claude just finished
//   PostToolUse       -> she says what Claude wrote between its steps (so you hear progress, not only the end)
//   PermissionRequest -> same, then "Press Allow." (scripts/bringup.ps1 brings the window up)
//   UserPromptSubmit  -> remembers where the transcript ends, so only new writing is said
// It runs locally and costs no tokens. Any failure is ignored and the hook exits 0.
import { readFileSync, writeFileSync, statSync, openSync, readSync, closeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const done = () => process.exit(0)
setTimeout(done, 4000)
const PORT = process.env.KOTONE_PORT || 8765
const ENTRY = process.env.CLAUDE_CODE_ENTRYPOINT || 'cli'

async function say(text, hook) {
  if (!String(text || '').trim()) return
  await fetch('http://127.0.0.1:' + PORT + '/say', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, source: { sid: String(hook.session_id || ''), cwd: String(hook.cwd || ''), entry: ENTRY } }),
    signal: AbortSignal.timeout(2500),
  })
}
const textOf = e => Array.isArray(e?.message?.content) ? e.message.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim() : ''
const stateFile = sid => join(tmpdir(), 'kotone-hook-' + String(sid).replace(/[^\w-]/g, '') + '.json')
const readState = sid => { try { return JSON.parse(readFileSync(stateFile(sid), 'utf8')) } catch { return null } }
const writeState = (sid, s) => { try { writeFileSync(stateFile(sid), JSON.stringify(s)) } catch {} }

// New assistant text in the transcript since the last look. Each message is returned once.
function newText(hook) {
  const path = hook.transcript_path, sid = hook.session_id
  if (!path || !sid) return []
  let size; try { size = statSync(path).size } catch { return [] }
  const st = readState(sid)
  if (!st || st.pos > size) { writeState(sid, { pos: size, last: '' }); return [] }  // no starting point: say nothing old
  if (size === st.pos) return []
  const buf = Buffer.alloc(size - st.pos); const fd = openSync(path, 'r')
  try { readSync(fd, buf, 0, buf.length, st.pos) } finally { closeSync(fd) }
  const end = buf.lastIndexOf(10); if (end < 0) return []
  const out = []; let last = st.last
  for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
    let e; try { e = JSON.parse(line) } catch { continue }
    if (e.type !== 'assistant' || e.isSidechain) continue
    const t = textOf(e); if (t.length < 8 || t === last) continue
    out.push(t); last = t
  }
  writeState(sid, { pos: st.pos + end + 1, last })
  return out
}

let input = ''
process.stdin.on('data', c => { input += c })
process.stdin.on('end', async () => {
  try {
    const hook = JSON.parse(input || '{}'), ev = hook.hook_event_name || 'Stop'
    if (ENTRY === 'sdk-cli' || hook.agent_id) return done()   // background helpers and sub-agents stay silent
    if (ev === 'UserPromptSubmit') {
      let size = 0; try { size = statSync(hook.transcript_path).size } catch {}
      writeState(hook.session_id, { pos: size, last: '' })
    } else if (ev === 'PostToolUse' || ev === 'PermissionRequest') {
      for (const t of newText(hook)) await say(t, hook)
      if (ev === 'PermissionRequest') await say(hook.tool_name === 'AskUserQuestion' ? 'Quick question.' : 'Press Allow.', hook)
    } else if (ev === 'Stop') {
      if (hook.stop_hook_active) return done()
      let text = typeof hook.last_assistant_message === 'string' ? hook.last_assistant_message : ''
      if (!text && hook.transcript_path) {
        const lines = readFileSync(hook.transcript_path, 'utf8').trim().split('\n')
        for (let i = lines.length - 1; i >= 0 && !text; i--) {
          let e; try { e = JSON.parse(lines[i]) } catch { continue }
          if (e.type === 'user') { const c = e.message?.content; if (!(Array.isArray(c) && c.some(b => b.type === 'tool_result')) && !e.isMeta) break; continue }
          if (e.type === 'assistant') text = textOf(e)
        }
      }
      const st = readState(hook.session_id)
      if (text.trim() && !(st && st.last === text.trim())) await say(text, hook)
    }
  } catch {}
  done()
})
