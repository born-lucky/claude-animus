(()=>{const V=4; if(window.__ktLifeV===V) return 'life ok';
if(!window.__kt){const vn=document.querySelector('#app')._vnode;const seen=new Set();let hit=null;const walk=i=>{if(!i||seen.has(i)||hit)return;seen.add(i);if(i.exposed&&i.exposed.setVrmFrameHook){hit=i.exposed;return}visit(i.subTree)};const visit=v=>{if(!v||typeof v!=='object'||hit)return;if(v.component)walk(v.component);if(v.suspense)visit(v.suspense.activeBranch);if(Array.isArray(v.children))v.children.forEach(visit)};visit(vn);window.__kt=hit}
const kt=window.__kt; if(!kt) return 'no stage';
window.__ktLayers=window.__ktLayers||{};
// ---- state from the stage app (shown / leaving / hidden)
window.__ktState='hidden'; clearInterval(window.__ktPoll);
window.__ktPoll=setInterval(async()=>{try{const s=await (await fetch('http://127.0.0.1:8768/state')).text(); const prev=window.__ktState; window.__ktState=s; if(s!==prev) window.__ktOnState&&window.__ktOnState(s,prev)}catch(e){}},90);
// ---- master hook: restores bones the idle mixer did not touch, then runs layers in order
const pre=new Map(), endv=new Map(), hp={pre:null,end:null};
const NAMES=['hips','spine','chest','upperChest','neck','head','leftShoulder','rightShoulder','leftUpperArm','rightUpperArm','leftLowerArm','rightLowerArm','leftHand','rightHand','leftUpperLeg','rightUpperLeg','leftLowerLeg','rightLowerLeg','leftFoot','rightFoot',
 'rightThumbMetacarpal','rightThumbProximal','rightThumbDistal','rightIndexProximal','rightIndexIntermediate','rightIndexDistal','rightMiddleProximal','rightMiddleIntermediate','rightMiddleDistal','rightRingProximal','rightRingIntermediate','rightRingDistal','rightLittleProximal','rightLittleIntermediate','rightLittleDistal'];
let T=0;
kt.setVrmFrameHook((vrm,dt)=>{ dt=Math.min(dt||0.016,0.05); T+=dt; const h=vrm.humanoid;
  for(const n of NAMES){const b=h.getNormalizedBoneNode(n); if(!b) continue; const e=endv.get(n); if(e&&b.quaternion.equals(e)) b.quaternion.copy(pre.get(n)); if(pre.has(n)) pre.get(n).copy(b.quaternion); else pre.set(n,b.quaternion.clone());}
  const hips=h.getNormalizedBoneNode('hips'); if(hips){ if(hp.end&&hips.position.equals(hp.end)) hips.position.copy(hp.pre); if(hp.pre) hp.pre.copy(hips.position); else hp.pre=hips.position.clone(); }
  for(const k of ['hold','talk','mood']){ const L=window.__ktLayers[k]; if(L) try{L(vrm,dt,T)}catch(e){} }
  for(const n of NAMES){const b=h.getNormalizedBoneNode(n); if(!b) continue; if(endv.has(n)) endv.get(n).copy(b.quaternion); else endv.set(n,b.quaternion.clone());}
  if(hips){ if(hp.end) hp.end.copy(hips.position); else hp.end=hips.position.clone(); }
});
// ---- hold layer: right arm raised, elbow bent, fingers wrapped round the can
window.__ktLayers.hold=(vrm,dt,t)=>{ const h=vrm.humanoid, b=n=>h.getNormalizedBoneNode(n); const w=window.__ktHoldW??1; if(w<=0) return;
  const set=(n,x,y,z)=>{const o=b(n); if(!o) return; const q=o.quaternion.clone(); o.rotation.set(x,y,z); const tq=o.quaternion.clone(); o.quaternion.copy(q).slerp(tq,w);};
  const P=window.__ktHoldPose||{ua:[0.15,0.45,1.15],la:[0,1.75,0],hd:[0.25,0,0.15]};
  set('rightUpperArm',...P.ua); set('rightLowerArm',...P.la); set('rightHand',...P.hd);
  for(const f of ['Index','Middle','Ring','Little']) for(const s of ['Proximal','Intermediate','Distal']) set('right'+f+s,0,0,s==='Proximal'?1.0:1.2);
  set('rightThumbProximal',0,-0.6,0.3); set('rightThumbDistal',0,-0.5,0);
};
// ---- talk layer: sway, nods, left-hand gestures while she is on screen; jolly face
let tw=0, nextEx=0;
window.__ktLayers.talk=(vrm,dt,t)=>{ const on=window.__ktState==='shown'; tw=Math.max(0,Math.min(1,tw+(on?dt:-dt)/0.5)); if(tw<=0) return; const e=tw*tw*(3-2*tw), h=vrm.humanoid, b=n=>h.getNormalizedBoneNode(n);
  const add=(n,x,y,z)=>{const o=b(n); if(!o) return; o.rotation.x+=x*e; o.rotation.y+=y*e; o.rotation.z+=z*e;};
  const s=Math.sin, n1=s(t*2.1)+0.5*s(t*3.7), n2=s(t*1.3), g=Math.max(0,s(t*1.7))*Math.max(0,s(t*0.6+1));
  add('head',0.05*n1,0.06*s(t*0.9),0.05*n2); add('neck',0.02*n1,0,0); add('spine',0,0.04*s(t*0.8),0.025*n2); add('chest',0.015*s(t*2.3),0,0);
  add('hips',0,0,0.02*s(t*0.8)); add('leftUpperArm',0,-0.25*g,-0.35*g); add('leftLowerArm',0,-0.9*g,0); add('leftHand',0,0,0.3*g*s(t*4));
  if(on && t>nextEx){ nextEx=t+2.4; if(!window.__ktMoodBusy) try{kt.setExpression('happy',0.55)}catch(e){} }
};
// ---- materialize / dissolve on the canvas
const cv=[...document.querySelectorAll('canvas')].sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0];
let ov=document.getElementById('kt-fx'); if(!ov){ov=document.createElement('canvas');ov.id='kt-fx';Object.assign(ov.style,{position:'fixed',left:0,top:0,width:'100vw',height:'100vh',pointerEvents:'none',zIndex:2147483647});document.body.appendChild(ov);}
const ctx=ov.getContext('2d'); let parts=[], anim=null;
const fit=()=>{ov.width=innerWidth*devicePixelRatio;ov.height=innerHeight*devicePixelRatio;}; fit(); addEventListener('resize',fit);
const COLS=['#ffd36b','#ff7ac8','#9ef3ff','#ffffff'];
function run(kind){ cancelAnimationFrame(anim); const t0=performance.now(), D=kind==='in'?950:650; const W=ov.width,H=ov.height; const cx=W*0.5, cy=H*0.5;
  const step=now=>{ const p=Math.min(1,(now-t0)/D), e=kind==='in'?1-Math.pow(1-p,3):1-p*p;
    // e = how much of her is visible (1 = all). The reveal is an ellipse that grows out of her body / shrinks back into it.
    const rx=e*80, ry=e*76; cv.style.clipPath=`ellipse(${rx}% ${ry}% at 50% 50%)`;
    const g=kind==='in'?(1-e):(1-e)*0.9+0.1*Math.sin(p*Math.PI);
    // drop-shadow follows her real silhouette (transparent canvas), so the glow outlines her body, not a box
    cv.style.filter=g>0.01?`brightness(${1+1.5*g}) drop-shadow(0 0 ${3+10*g}px rgba(255,236,190,${0.9*g})) drop-shadow(0 0 ${8+26*g}px rgba(255,122,200,${0.75*g})) drop-shadow(0 0 ${16+40*g}px rgba(158,243,255,${0.5*g}))`:'';
    ctx.clearRect(0,0,W,H);
    if(p<1){ const R=Math.max(0.04,e)*0.8*W, RY=Math.max(0.04,e)*0.76*H;
      for(let i=0;i<6;i++){ const a=Math.random()*Math.PI*2, k=kind==='in'?0.25+0.6*Math.random():0.7+0.3*Math.random();
        const x=cx+Math.cos(a)*R*k*0.45, y=cy+Math.sin(a)*RY*k*0.55; const dx=x-cx, dy=y-cy, d=Math.hypot(dx,dy)||1, sp=30+Math.random()*90, dir=kind==='in'?1:-1;
        parts.push({x,y,vx:dir*dx/d*sp,vy:dir*dy/d*sp-20,r:1+Math.random()*2.6,life:kind==='in'?0.9:0.7,c:COLS[(Math.random()*4)|0]}); } }
    const dts=1/60; parts=parts.filter(q=>(q.life-=dts*1.1)>0); ctx.globalCompositeOperation='lighter';
    for(const q of parts){ q.x+=q.vx*dts; q.y+=q.vy*dts; q.vx*=0.97; q.vy*=0.97; ctx.globalAlpha=Math.max(0,q.life); ctx.fillStyle=q.c; ctx.beginPath(); ctx.arc(q.x,q.y,q.r*devicePixelRatio,0,7); ctx.fill(); }
    ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';
    if(p<1||parts.length) anim=requestAnimationFrame(step); else { ctx.clearRect(0,0,W,H); if(kind==='in'){cv.style.clipPath='';cv.style.filter='';} else {cv.style.filter='';} } };
  anim=requestAnimationFrame(step); }
window.__ktOnState=(s,prev)=>{ if(s==='shown'&&prev!=='shown') run('in'); else if(s==='leaving') run('out'); else if(s==='hidden'){ cv.style.clipPath='ellipse(0% 0% at 50% 50%)'; } };
document.addEventListener('visibilitychange',()=>{ if(document.hidden){ cv.style.clipPath='ellipse(0% 0% at 50% 50%)'; } });
if(window.__ktState!=='shown') cv.style.clipPath='ellipse(0% 0% at 50% 50%)';
window.__ktLifeV=V; return 'life installed';
})()
