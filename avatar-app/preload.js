'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const on = ch => fn => ipcRenderer.on(ch, (e, ...a) => fn(...a))
contextBridge.exposeInMainWorld('anima', {
  model: () => ipcRenderer.invoke('model'),
  info: () => ipcRenderer.invoke('info'),
  mute: () => ipcRenderer.invoke('mute'),
  soundPath: n => ipcRenderer.invoke('sound-path', n),
  send: t => ipcRenderer.invoke('send', t),
  talk: () => ipcRenderer.invoke('talk'),
  talkPartial: () => ipcRenderer.invoke('talk-partial'),
  talkCancel: () => ipcRenderer.invoke('talk-cancel'),
  hit: over => ipcRenderer.send('hit', !!over),
  dragStart: t => ipcRenderer.send('drag-start', t || null),
  dragEnd: () => ipcRenderer.send('drag-end'),
  state: s => ipcRenderer.send('state', s),
  boxDone: ms => ipcRenderer.send('box-done', ms),
  log: (...a) => ipcRenderer.send('log', ...a),
  zoom: z => ipcRenderer.send('zoom', z),   // ZOOM-1
  onCursor: on('cursor'),   // LOOK-1
  size: n => ipcRenderer.send('size', n),   // SIZE-1, MOVE-1: signed wheel notches
  body: k => ipcRenderer.send('body', k),   // MOVE-1: her visible width / height at rest
  motionFile: f => ipcRenderer.invoke('motion-file', f),   // DANCE-1
  motion: on => ipcRenderer.send('motion', !!on),
  onMotion: on('motion'),
  onPhase: on('phase'),   // HIDE-1: fade away / breathe back in
  onFig: on('fig'),   // MOVE-1: {F, size, left, bottom}: how big to draw her and where the canvas sits
  zoomNow: () => ipcRenderer.invoke('zoom-now'),
  fxDone: () => ipcRenderer.send('fx-done'), onFx: on('fx'),   // FX-1: vanish before a hide, appear after a show
  onLine: on('line'), onWake: on('wake'), onHeard: on('heard'), onSent: on('sent'),
  onVoice: on('voice'),   // VOICE-1: one message of the voice feed, {...header, audio: ArrayBuffer | undefined}
  onHush: on('hush'), onGame: on('game'), onRender: on('render'), onDrag: on('drag'), onDragVel: on('drag-vel'), onDragRope: on('drag-rope'), onBoxHide: on('box-hide'), onEar: on('ear')
})
