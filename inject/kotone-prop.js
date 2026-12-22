// Hide AIRI's flashing resize frame around the stage (it is distracting on a desktop overlay).
;(()=>{try{if(!document.getElementById('kt-noborder')){const s=document.createElement('style');s.id='kt-noborder';s.textContent='.animate-flash.b-4,.animate-flash[class*="b-primary"]{display:none!important;border:0!important}';document.head.appendChild(s)}}catch(e){}})();
(()=>{/*camLock*/const _ms=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('modelStore');if(_ms){const c=_ms.cameraPosition;if(Math.abs(c.x)>0.01||Math.abs(c.z+4.7)>0.01||Math.abs(c.y-2.1)>0.01)_ms.cameraPosition={x:0,y:2.1,z:-4.7};_ms.modelRotationY=0;_ms.trackingMode='camera'}
const V=3;const kt=window.__kt;if(!kt)return 'no stage';const s=kt.scene().value||kt.scene();let hand=null,basic=null,tex=null;
s.traverse(o=>{if(o.name==='J_Bip_R_Hand')hand=o;if(o.isMesh&&!o.isSkinnedMesh&&o.material&&o.material.type==='MeshBasicMaterial'&&!basic)basic=o;if(o.isSkinnedMesh&&!tex){const m=[].concat(o.material)[0];const t=m.uniforms&&m.uniforms.map&&m.uniforms.map.value;if(t)tex=t}});
if(!hand)return 'no hand';const old=hand.getObjectByName('kotone-can');if(old){if(old.userData.v===V)return 'already';hand.remove(old)}
const R=0.036,H=0.168;
// ---- label texture: black satin, baked metal highlights, original "Meow Energy" mark
const c=document.createElement('canvas');c.width=1024;c.height=512;const g=c.getContext('2d');
g.fillStyle='#0b0b0d';g.fillRect(0,0,1024,512);
const hl=(u,w,a)=>{const gr=g.createLinearGradient(u-w,0,u+w,0);gr.addColorStop(0,'rgba(255,255,255,0)');gr.addColorStop(.5,`rgba(255,255,255,${a})`);gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(u-w,0,2*w,512)};
hl(280,70,.16);hl(330,14,.35);hl(760,90,.07);
const silver=(y0,y1)=>{const gr=g.createLinearGradient(0,y0,0,y1);gr.addColorStop(0,'#e8e8ee');gr.addColorStop(.5,'#9a9aa4');gr.addColorStop(1,'#d6d6de');g.fillStyle=gr;g.fillRect(0,y0,1024,y1-y0)};
silver(0,22);silver(464,512);
// cat-ear M (original), neon green with glow, centred on the front (u = 0.5)
g.save();g.translate(512,250);g.shadowColor='#7CFF3A';g.shadowBlur=28;g.strokeStyle='#8BFF4A';g.lineWidth=26;g.lineJoin='round';g.lineCap='round';
g.beginPath();g.moveTo(-95,120);g.lineTo(-95,-70);g.lineTo(-55,-130);g.lineTo(0,-30);g.lineTo(55,-130);g.lineTo(95,-70);g.lineTo(95,120);g.stroke();
g.shadowBlur=0;g.fillStyle='#8BFF4A';g.beginPath();g.arc(-35,10,11,0,7);g.fill();g.beginPath();g.arc(35,10,11,0,7);g.fill();
g.beginPath();g.moveTo(-8,40);g.lineTo(8,40);g.lineTo(0,50);g.closePath();g.fill();
g.strokeStyle='#8BFF4A';g.lineWidth=4;for(const sgn of[-1,1])for(const dy of[-6,8]){g.beginPath();g.moveTo(sgn*60,40+dy);g.lineTo(sgn*130,30+dy*2);g.stroke()}
g.restore();
g.font='900 64px Segoe UI';g.textAlign='center';g.fillStyle='#ffffff';g.fillText('MEOW',512,440);g.font='800 30px Segoe UI';g.fillStyle='#8BFF4A';g.fillText('E N E R G Y',512,474-28);
g.font='700 22px Segoe UI';g.fillStyle='#ff7ac8';g.fillText('\u2665 kotone',820,300);g.fillText('473 ml',200,300);
const T=tex.constructor;const t=new T(c);t.colorSpace='srgb';t.anisotropy=4;t.needsUpdate=true;
const mat=basic.material.clone();mat.map=t;mat.color&&mat.color.set(0xffffff);mat.visible=true;mat.transparent=false;mat.opacity=1;mat.side=0;mat.depthWrite=true;mat.depthTest=true;
const lidMat=basic.material.clone();lidMat.map=null;lidMat.color.set(0xc4c4cc);lidMat.visible=true;lidMat.transparent=false;lidMat.opacity=1;lidMat.side=2;
const tabMat=lidMat.clone();tabMat.color.set(0xe2e2e8);
// ---- lathe profile of a tall 16 oz can: [radius, height]
const P=[[0.80,0],[0.93,0.006],[1,0.03],[1,0.88],[0.97,0.915],[0.90,0.945],[0.86,0.965],[0.88,0.975],[0.88,0.99],[0.84,1]];
const G=basic.geometry.constructor,A=basic.geometry.attributes.position.constructor,N=56;
const pos=[],uv=[],idx=[];
for(let i=0;i<=N;i++){const a=i/N*Math.PI*2;for(const [r,y] of P){pos.push(Math.sin(a)*R*r,(y-0.5)*H,Math.cos(a)*R*r);uv.push(1-i/N,y)}}
const L=P.length;for(let i=0;i<N;i++)for(let j=0;j<L-1;j++){const a=i*L+j,b=(i+1)*L+j;idx.push(a,b,a+1,a+1,b,b+1)}
const body=new G();body.setAttribute('position',new A(new Float32Array(pos),3));body.setAttribute('uv',new A(new Float32Array(uv),2));body.setIndex(idx);
const disc=(y,r)=>{const p=[0,y,0],ix=[];for(let i=0;i<=N;i++){const a=i/N*Math.PI*2;p.push(Math.sin(a)*r,y,Math.cos(a)*r)}for(let i=1;i<=N;i++)ix.push(0,i,i+1);const d=new G();d.setAttribute('position',new A(new Float32Array(p),3));d.setIndex(ix);return d};
const lid=disc((0.962-0.5)*H,R*0.86), bottom=disc(-0.5*H+0.006*H,R*0.80);
// pull tab: small rounded plate with a hole, lying on the lid
const tp=[],ti=[];const tw=R*0.28,tl=R*0.55,ty=(0.966-0.5)*H;const ring=(cx,cz,rx,rz,n)=>{const o=[];for(let i=0;i<n;i++){const a=i/n*Math.PI*2;o.push([cx+Math.cos(a)*rx,cz+Math.sin(a)*rz])}return o};
const outer=ring(0,R*0.12,tw,tl*0.6,28),inner=ring(0,R*0.2,tw*0.5,tl*0.25,28);
for(let i=0;i<28;i++){tp.push(outer[i][0],ty,outer[i][1],inner[i][0],ty,inner[i][1])}
for(let i=0;i<28;i++){const a=i*2,b=((i+1)%28)*2;ti.push(a,b,a+1,a+1,b,b+1)}
const tab=new G();tab.setAttribute('position',new A(new Float32Array(tp),3));tab.setIndex(ti);
const M=basic.constructor;const grp=new (hand.constructor)();grp.name='kotone-can';grp.userData.v=V;
for(const [geo,m] of [[body,mat],[lid,lidMat],[bottom,lidMat],[tab,tabMat]]){const me=new M(geo,m);me.frustumCulled=false;grp.add(me)}
hand.add(grp);grp.position.set(-0.048,-0.045,0.012);grp.rotation.set(Math.PI/2,0,Math.PI);
return 'can v2 added'})()
