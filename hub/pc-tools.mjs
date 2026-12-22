// Anima's PC tools for her chat brain (Claude Code agent in the hub), as a tiny stdio MCP server with no dependencies.
// Every tool runs through commands.mjs, the same code as the instant lane, so a request she understands in
// conversation ("find me something calm to fall asleep to") is done in the same ~0.1-1 s as a spoken command.
// Hub: --mcp-config pc-tools.json --allowedTools mcp__anima-pc__*   (see patch-hub.mjs, TOOLS-1)
import { createInterface } from 'node:readline'
import * as cmds from './commands.mjs'

const S = (props, req = []) => ({ type: 'object', properties: props, required: req })
const str = d => ({ type: 'string', description: d })
const TOOLS = [
  { name: 'play_music', description: 'Play a song, artist, album or mood on YouTube Music (or Spotify if connected). Closes the previous music tab. Use kind "playlist" for playlists.',
    inputSchema: S({ query: str('What to play, e.g. "sonne rammstein" or "lofi beats"'), kind: { type: 'string', enum: ['song', 'playlist'] }, where: { type: 'string', enum: ['youtube music', 'spotify', 'youtube'] } }, ['query']),
    run: a => ({ intent: 'music', query: a.query, kind: a.kind === 'playlist' ? 'playlist' : undefined, where: a.where || '' }) },
  { name: 'open_video', description: 'Find the best YouTube video for a description and open it to watch, e.g. "cute cat compilation".',
    inputSchema: S({ query: str('What kind of video') }, ['query']), run: a => ({ intent: 'video', query: a.query }) },
  { name: 'now_playing', description: 'What song or video is playing in the browser right now, and the last thing she put on.', inputSchema: S({}), run: () => ({ intent: 'nowplaying' }) },
  { name: 'media', description: 'Play/pause, next or previous track (system media keys).', inputSchema: S({ action: { type: 'string', enum: ['play', 'pause', 'next', 'previous'] } }, ['action']), run: a => ({ intent: 'media', action: a.action }) },
  { name: 'volume', description: 'Change system volume.', inputSchema: S({ action: { type: 'string', enum: ['up', 'down', 'set', 'mute'] }, level: { type: 'number', description: '0-100 for set' } }, ['action']),
    run: a => ({ intent: 'volume', action: a.action, level: Math.max(0, Math.min(100, +a.level || 0)), steps: 5 }) },
  { name: 'open_url', description: 'Open a web address in the browser.', inputSchema: S({ url: str('https://...') }, ['url']),
    run: a => /^https?:\/\//i.test(a.url || '') ? { intent: 'web', url: a.url, say: 'Opened.' } : null },
  { name: 'web_search', description: 'Open a Google search in the browser.', inputSchema: S({ query: str('Search terms') }, ['query']),
    run: a => ({ intent: 'web', url: 'https://www.google.com/search?q=' + encodeURIComponent(a.query), say: 'Searching.' }) },
  { name: 'open_app', description: 'Open (or bring forward) an app from the Start menu, an installed game (Steam, Epic) by name, or a known site like Gmail.', inputSchema: S({ name: str('App name') }, ['name']), run: a => ({ intent: 'open', name: String(a.name).toLowerCase() }) },
  { name: 'close_app', description: 'Close an app window. Games, Steam, Discord, G HUB and Claude are never closed.', inputSchema: S({ name: str('App name') }, ['name']), run: a => ({ intent: 'close', name: String(a.name).toLowerCase() }) },
  { name: 'remind', description: 'Set a reminder or timer; she says it aloud when due.', inputSchema: S({ what: str('What to remind about'), minutes: { type: 'number', description: 'Minutes from now' } }, ['what', 'minutes']),
    run: a => ({ intent: 'remind', what: a.what, at: Date.now() + Math.max(0.1, +a.minutes || 1) * 60e3 }) },
  { name: 'dance', description: 'Anima dances (or waves/bows) with her avatar body. style: a dance style like break, house, ballet jazz, street jazz, krump, hip-hop, lock, pop, waack; empty = a cute random dance. move "wave", "bye", "bow" or "stop" for other moves.',
    inputSchema: S({ style: str('Dance style, optional'), move: { type: 'string', enum: ['dance', 'wave', 'bye', 'bow', 'stop'] } }),
    run: a => { const mv = a.move === 'bow' ? 'greet' : (a.move || 'dance'); if (mv !== 'dance' || !a.style) return { intent: 'move', move: mv }; const c = cmds.danceClip(a.style); return { intent: 'move', move: 'dance', clip: c ? c.id : '', style: c ? c.label.replace(/\s*dance.*$/i, '') : '' } } },
  { name: 'pc_command', description: 'Any short spoken-style command her instant lane knows, e.g. "lock my computer", "take a screenshot", "show the desktop". Risky ones (shutdown) ask first.',
    inputSchema: S({ text: str('The command in plain words') }, ['text']), run: a => ({ text: a.text }) },
]

const send = o => process.stdout.write(JSON.stringify(o) + '\n')
const rl = createInterface({ input: process.stdin })
rl.on('line', async line => {
  let msg; try { msg = JSON.parse(line) } catch { return }
  const { id, method, params } = msg
  if (id === undefined) return   // notifications
  try {
    if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'anima-pc', version: '1.0.0' } } })
    if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ run, ...t }) => t) } })
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} })
    if (method === 'tools/call') {
      const t = TOOLS.find(x => x.name === params?.name); if (!t) throw new Error('unknown tool')
      const m = t.run(params.arguments || {}); let r
      if (!m) r = { ok: false, say: 'That is not a web address.' }
      else if (m.text) r = (await cmds.handle(m.text)) || { ok: false, say: 'Not a command I know.' }
      else r = await cmds.run(m)
      const text = (r.ok ? 'done' : 'failed') + (r.say ? ': ' + r.say : '') + (r.ask ? ' (waiting for a yes)' : '')
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: !r.ok } })
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } })
  } catch (e) { send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'failed: ' + (e && e.message || e) }], isError: true } }) }
})
