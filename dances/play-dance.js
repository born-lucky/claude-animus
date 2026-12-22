// Plain-JS dance player for a per-frame hook(vrm, delta) that runs after the idle
// animation and before vrm.humanoid.update(). No imports needed: temporaries are
// cloned from the bones' own THREE.Quaternion / THREE.Vector3 objects.
//
// Usage:
//   const dance = createDancePlayer(clipJson);   // clipJson = JSON.parse(text of macarena.json etc.)
//   dance.play();  /  dance.stop();              // fades in / out over 0.3 s
//   function hook(vrm, delta) { dance.update(vrm, delta); }
function createDancePlayer(clip, fade = 0.3) {
  const s = { t: 0, w: 0, playing: false, qa: {}, qb: {}, restHips: null, tmpV: null };
  const dur = clip.frames / clip.fps;
  return {
    play() { s.playing = true; },
    stop() { s.playing = false; },
    get active() { return s.w > 0; },
    update(vrm, delta) {
      s.w = Math.min(1, Math.max(0, s.w + (s.playing ? delta : -delta) / fade));
      if (s.w === 0) { s.t = 0; return; }
      s.t = (s.t + delta) % dur;
      const f = s.t * clip.fps, i0 = Math.floor(f) % clip.frames;
      const i1 = (i0 + 1) % clip.frames, a = f - Math.floor(f);
      const w = s.w * s.w * (3 - 2 * s.w);              // smoothstep blend weight
      const h = vrm.humanoid;
      const vrm0 = vrm.meta && vrm.meta.metaVersion === '0'; // VRM 0.x faces -Z: mirror x/z
      const sx = vrm0 ? -1 : 1;
      for (const name in clip.bones) {
        const node = h.getNormalizedBoneNode(name);
        if (!node) continue;                              // model lacks this bone (e.g. upperChest)
        const k = clip.bones[name], p = k[i0], q = k[i1];
        const qa = s.qa[name] || (s.qa[name] = node.quaternion.clone());
        const qb = s.qb[name] || (s.qb[name] = node.quaternion.clone());
        qa.set(sx * p[0], p[1], sx * p[2], p[3]);
        qb.set(sx * q[0], q[1], sx * q[2], q[3]);
        qa.slerp(qb, a);                                  // clip pose at time t
        node.quaternion.slerp(qa, w);                     // blend from current (idle) pose
      }
      const hips = h.getNormalizedBoneNode('hips');
      if (hips) {
        if (!s.restHips) {
          const rp = h.normalizedRestPose && h.normalizedRestPose.hips && h.normalizedRestPose.hips.position;
          s.restHips = rp ? hips.position.clone().set(rp[0], rp[1], rp[2]) : hips.position.clone();
          s.tmpV = hips.position.clone();
        }
        const sc = s.restHips.y / clip.sourceHipsHeight;  // scale source metres to this model
        const p = clip.hips[i0], q = clip.hips[i1];
        s.tmpV.set(
          s.restHips.x + sx * sc * (p[0] + (q[0] - p[0]) * a),
          s.restHips.y + sc * (p[1] + (q[1] - p[1]) * a),
          s.restHips.z + sx * sc * (p[2] + (q[2] - p[2]) * a));
        hips.position.lerp(s.tmpV, w);
      }
    },
  };
}
