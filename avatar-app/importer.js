// Import your own avatar: check a .vrm file, copy it into <home>\avatar and point anima.json "model" at it.
// Used by the tray ("Import avatar…"), POST /import {path} and the command line (import-avatar.js).
// Only VRM files (VRM 0.x and 1.0, from VRoid Studio, VRoid Hub, Booth and most VTuber tools) are taken.
'use strict'
const fs = require('fs')
const path = require('path')

const MAX_BYTES = 400 * 1024 * 1024

// Reads the glTF JSON chunk of a .vrm/.glb and says whether it is a VRM model.
function checkVrm(buf) {
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') return { ok: false, reason: 'not a VRM file (no glTF header)' }
  const jsonLen = buf.readUInt32LE(12), type = buf.readUInt32LE(16)
  if (type !== 0x4E4F534A || 20 + jsonLen > buf.length) return { ok: false, reason: 'not a VRM file (bad glTF layout)' }
  let j
  try { j = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen)) } catch { return { ok: false, reason: 'not a VRM file (unreadable glTF JSON)' } }
  const ext = j.extensions || {}
  const v1 = ext.VRMC_vrm, v0 = ext.VRM
  if (!v1 && !v0) return { ok: false, reason: 'this glTF has no VRM data; export it as .vrm (VRoid Studio, or the UniVRM / VRM add-on for Blender)' }
  const meta = v1 ? v1.meta || {} : v0.meta || {}
  const name = meta.name || meta.title || ''
  return { ok: true, version: v1 ? '1.0' : '0.x', name, license: v1 ? meta.licenseUrl || '' : meta.licenseName || '' }
}

function safeName(file) {
  const base = path.basename(file).replace(/\.[^.]+$/, '').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'avatar'
  return base + '.vrm'
}

// home: the kotone folder. Returns { ok, reason } or { ok, saved, name, version }.
function importAvatar(file, home) {
  try {
    if (!file || !fs.existsSync(file)) return { ok: false, reason: 'file not found' }
    if (!/\.(vrm|glb)$/i.test(file)) return { ok: false, reason: 'only .vrm files can be imported' }
    const st = fs.statSync(file)
    if (st.size > MAX_BYTES) return { ok: false, reason: 'file is larger than 400 MB' }
    const buf = fs.readFileSync(file)
    const chk = checkVrm(buf)
    if (!chk.ok) return chk
    const dir = path.join(home, 'avatar')
    fs.mkdirSync(dir, { recursive: true })
    let dest = path.join(dir, safeName(file))
    if (path.resolve(dest) !== path.resolve(file) && fs.existsSync(dest)) dest = dest.replace(/\.vrm$/, '-' + Date.now().toString(36) + '.vrm')
    if (path.resolve(dest) !== path.resolve(file)) fs.copyFileSync(file, dest)
    setModel(home, dest)
    return { ok: true, saved: dest, name: chk.name || path.basename(dest), version: chk.version, license: chk.license }
  } catch (e) { return { ok: false, reason: e.message } }
}

// Points anima.json "model" at a file (null = back to the default avatar). Keeps every other key.
function setModel(home, file) {
  const cfgFile = path.join(home, 'anima.json')
  let c = {}
  try { c = JSON.parse(fs.readFileSync(cfgFile, 'utf8').replace(/^\uFEFF/, '')) } catch {}
  if (file) c.model = file; else delete c.model
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(cfgFile, JSON.stringify(c, null, 2))
}

// The first avatar file that exists: the chosen one, then the default in <home>\avatar, then the repo's own.
function resolveModel(chosen, home) {
  const tries = [chosen, path.join(home, 'avatar', 'Kotone.vrm'), path.join(__dirname, '..', 'avatar', 'Kotone.vrm')]
  for (const t of tries) if (t && fs.existsSync(t)) return t
  return chosen
}

module.exports = { importAvatar, checkVrm, setModel, resolveModel }
