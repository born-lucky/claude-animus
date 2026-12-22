// DANCE-1: plays VRM Animation clips (.vrma: dances, waves, bows) on her, blended over the idle pose.
// It reads the clips itself: a .vrma is a glTF file with one animation and a table that says which node is which bone.
//   const m = createMotions({ vrm, load, log })   load(path under the motions folder) -> ArrayBuffer
//   m.play('dance' | 'bye' | <clip id>, { max })  a tag picks a random clip;  m.stop()
//   m.apply(dt)                                   call last, after every other pose code and before vrm.update()
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const FADE_IN = 0.45, FADE_OUT = 0.5
const smooth = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v) }

// -> { seconds, rot: [{ bone, at(t) -> [x,y,z,w] }], hips: { at(t) -> [x,y,z] } | null }, in this avatar's own proportions
export async function readClip(buf, vrm) {
  const gltf = await new Promise((ok, bad) => new GLTFLoader().parse(buf, '', ok, bad)), json = gltf.parser.json, bones = json.extensions?.VRMC_vrm_animation?.humanoid?.humanBones
  if (!bones || !gltf.animations.length) throw new Error('not a VRM animation')
  gltf.scene.updateWorldMatrix(true, true)
  const old = vrm.meta?.metaVersion === '0', clip = gltf.animations[0], rot = [], q = new THREE.Quaternion(), v = new THREE.Vector3(); let hips = null
  for (const [bone, { node }] of Object.entries(bones)) {
    if (!vrm.humanoid.getNormalizedBoneNode(bone)) continue
    const o = await gltf.parser.getDependency('node', node), tr = k => clip.tracks.find(t => t.name === o.name + '.' + k), r = tr('quaternion'), p = bone === 'hips' && tr('position')
    if (r) {   // the clip's own rest pose is taken out, so only the movement itself is left
      const up = o.parent.getWorldQuaternion(new THREE.Quaternion()), own = o.getWorldQuaternion(new THREE.Quaternion()).invert(), a = r.values.slice()
      for (let i = 0; i < a.length; i += 4) { q.fromArray(a, i).premultiply(up).multiply(own); if (old) { q.x = -q.x; q.z = -q.z } q.toArray(a, i) }
      const s = new THREE.QuaternionKeyframeTrack('.quaternion', r.times, a).createInterpolant(new Float32Array(4)); rot.push({ bone, at: t => s.evaluate(t) })
    }
    if (p) {
      const k = vrm.humanoid.normalizedRestPose.hips.position[1] / Math.max(0.01, o.getWorldPosition(v).y), a = p.values.slice()
      for (let i = 0; i < a.length; i += 3) { v.fromArray(a, i).applyMatrix4(o.parent.matrixWorld).multiplyScalar(k); if (old) { v.x = -v.x; v.z = -v.z } v.toArray(a, i) }
      const s = new THREE.VectorKeyframeTrack('.position', p.times, a).createInterpolant(new Float32Array(3)); hips = { at: t => s.evaluate(t) }
    }
  }
  return { seconds: clip.duration, rot, hips }
}

export function createMotions({ vrm, load, log = () => {} }) {
  const list = new Map(), cache = new Map(), base = new Map(), q = new THREE.Quaternion(), p = new THREE.Vector3()
  let cur = null, ask = 0, hipsZ = 0
  const ready = (async () => {
    for (const dir of ['', 'local/']) try { for (const c of JSON.parse(new TextDecoder().decode(await load(dir + 'motions.json'))).clips || []) list.set(c.id, { ...c, file: dir + c.file }) } catch {}   // a missing pack is fine
    return list.size
  })()
  const pick = k => { if (list.has(k)) return k; const l = [...list.values()].filter(c => (c.tags || []).includes(k) || c.style === k), o = l.filter(c => c.id !== api.last); const n = (o.length ? o : l); return n.length ? n[Math.floor(Math.random() * n.length)].id : null }
  const api = {
    ready, list, last: '',
    get playing() { return !!cur }, get id() { return cur ? cur.id : '' }, get weight() { return cur ? cur.w : 0 },
    async play(k, { max = 0 } = {}) {   // max: seconds to play at most
      const mine = ++ask; await ready; const id = pick(k); if (!id) return ''
      let c = cache.get(id); if (!c) { c = await readClip(await load(list.get(id).file), vrm); cache.set(id, c); if (cache.size > 4) cache.delete(cache.keys().next().value) }
      if (mine !== ask) return ''   // something newer was asked for while this one loaded
      const from = cur ? cur.w : 0; if (!cur) hipsZ = vrm.humanoid.getNormalizedBoneNode('hips').position.z; cur = { id, c, t: 0, w: from, end: max ? Math.min(max, c.seconds) : c.seconds, out: -1 }; api.last = id; log('motion', id, c.seconds.toFixed(1) + 's'); return id
    },
    stop(quick) { ask++; if (cur && cur.out < 0) { cur.out = 0; cur.from = cur.w; cur.fade = quick ? 0.18 : FADE_OUT } },
    apply(dt) {
      if (!cur) return
      cur.t += dt; if (cur.out < 0 && cur.t > cur.end - FADE_OUT) api.stop()
      if (cur.out < 0) cur.w = Math.min(1, cur.w + dt / FADE_IN); else { cur.out += dt; cur.w = cur.from * (1 - cur.out / cur.fade) }
      const w = smooth(cur.w), t = Math.min(cur.t, cur.c.seconds)
      for (const { bone, at } of cur.c.rot) {
        const n = vrm.humanoid.getNormalizedBoneNode(bone); let b = base.get(bone); if (!b) base.set(bone, b = { idle: new THREE.Quaternion().copy(n.quaternion), wrote: new THREE.Quaternion(9, 9, 9, 9) })
        if (!n.quaternion.equals(b.wrote)) b.idle.copy(n.quaternion)   // the idle pose set this bone again this frame (some bones, like fingers, it never touches)
        n.quaternion.copy(b.idle).slerp(q.fromArray(at(t)), w); b.wrote.copy(n.quaternion)
      }
      if (cur.c.hips) { const n = vrm.humanoid.getNormalizedBoneNode('hips'); n.position.z = hipsZ; n.position.lerp(p.fromArray(cur.c.hips.at(t)), w) }
      if (cur.w <= 0) { for (const [bone, b] of base) vrm.humanoid.getNormalizedBoneNode(bone).quaternion.copy(b.idle); base.clear(); cur = null }
    }
  }
  return api
}
