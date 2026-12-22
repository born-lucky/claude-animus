(async (mode, secs, which, bridge)=>{
  if(!window.__kt){const vn=document.querySelector('#app')._vnode;const seen=new Set();let hit=null;
    const walk=i=>{if(!i||seen.has(i)||hit)return;seen.add(i);if(i.exposed&&i.exposed.setVrmFrameHook){hit=i.exposed;return}visit(i.subTree)};
    const visit=v=>{if(!v||typeof v!=='object'||hit)return;if(v.component)walk(v.component);if(v.suspense)visit(v.suspense.activeBranch);if(Array.isArray(v.children))v.children.forEach(visit)};
    visit(vn);window.__kt=hit}
  const kt=window.__kt; if(!kt) return 'no stage';
  const ms=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('modelStore');
  if(ms){ ms.modelRotationY=0; ms.trackingMode='camera'; }
  if(mode==='front') return 'front';
  if(!window.__ktDances){ const t=await (await fetch((bridge||'http://127.0.0.1:8765')+'/kotone-dances.js')).text(); (0,eval)(t); }
  const id=Math.random(); window.__ktMode=id; const t0=performance.now();
  const base=new Map(), last=new Map(); let hb=null, hl=null;
  const names=['hips','spine','chest','upperChest','neck','head','leftShoulder','rightShoulder','leftUpperArm','rightUpperArm','leftLowerArm','rightLowerArm','leftHand','rightHand','leftUpperLeg','rightUpperLeg','leftLowerLeg','rightLowerLeg','leftFoot','rightFoot','leftToes','rightToes'];
  const keys=Object.keys(window.__ktDances); const clip=window.__ktDances[which||keys[Math.floor(Math.random()*keys.length)]];
  const player=mode==='dance'?window.createDancePlayer(clip,0.35):null; if(player) player.play();
  const cd=clip?(clip.duration||clip.frames/clip.fps):0; const T=(player&&cd>0?Math.ceil(Math.max(secs||8,8)/cd)*cd:(secs||8))*1000;
  try{fetch('http://127.0.0.1:8768/hold?secs='+((T+900)/1000).toFixed(2))}catch(e){}
  let sadW=0;
  window.__ktLayers=window.__ktLayers||{}; window.__ktMoodBusy=true; window.__ktLayers.mood=((vrm,dt)=>{
    const h=vrm.humanoid; dt=Math.min(dt||0.016,0.05);
    const el=performance.now()-t0, mine=window.__ktMode===id;
    if(player){ if(!mine || el>T) player.stop(); player.update(vrm,dt); }
    else { sadW=Math.max(0,Math.min(1,sadW+((mine&&el<T)?dt:-dt)/0.4)); const e=sadW*sadW*(3-2*sadW);
      const rot=(n,x,y,z)=>{const node=h.getNormalizedBoneNode(n); if(!node) return; node.rotation.x+=x*e; node.rotation.y+=y*e; node.rotation.z+=z*e;};
      rot('head',0.30,0,0.07); rot('neck',0.10,0,0); rot('spine',0.08,0,0); rot('chest',0.05,0,0); rot('leftShoulder',0,0,-0.10); rot('rightShoulder',0,0,0.10); }
    if(el>T+800 && window.__ktMode===id){ window.__ktMoodBusy=false; window.__ktLayers.mood=null; }
  });
  const ex=mode==='dance'?'happy':'sad'; let k=0; const re=()=>{ if(window.__ktMode!==id||k++>Math.ceil(T/2500)) return; try{kt.setExpression(ex,1)}catch(e){} setTimeout(re,2500)}; re();
  return 'ok '+mode+' '+(clip&&clip.name);
})