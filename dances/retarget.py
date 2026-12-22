import sys, json, os
import numpy as np, bvh
S=0.0254/0.45  # CMU unit -> meters
REST=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'rest.json')))
# vrm bone -> (bvh joint driving it, bvh joint/endsite defining its direction, vrm child for direction)
MAP={
 'hips':('Hips',None,None),
 'spine':('LowerBack','Spine','chest'),
 'chest':('Spine','Spine1','upperChest'),
 'upperChest':('Spine1','Neck1','neck'),
 'neck':('Neck1','Head','head'),
 'head':('Head','@end',None),
}
for s,S2 in (('left','Left'),('right','Right')):
    MAP.update({
     s+'Shoulder':(S2+'Shoulder',S2+'Arm',s+'UpperArm'),
     s+'UpperArm':(S2+'Arm',S2+'ForeArm',s+'LowerArm'),
     s+'LowerArm':(S2+'ForeArm',S2+'Hand',s+'Hand'),
     s+'Hand':(S2+'Hand',S2+'HandIndex1',None),
     s+'UpperLeg':(S2+'UpLeg',S2+'Leg',s+'LowerLeg'),
     s+'LowerLeg':(S2+'Leg',S2+'Foot',s+'Foot'),
     s+'Foot':(S2+'Foot',S2+'ToeBase',s+'Toes'),
     s+'Toes':(S2+'ToeBase','@end',None),
    })
PARENT={'hips':None,'spine':'hips','chest':'spine','upperChest':'chest','neck':'upperChest','head':'neck'}
for s in('left','right'):
    PARENT.update({s+'Shoulder':'upperChest',s+'UpperArm':s+'Shoulder',s+'LowerArm':s+'UpperArm',s+'Hand':s+'LowerArm',
                   s+'UpperLeg':'hips',s+'LowerLeg':s+'UpperLeg',s+'Foot':s+'LowerLeg',s+'Toes':s+'Foot'})
ORDER=list(MAP)
def unit(v): return v/np.linalg.norm(v)
def arc(a,b):  # rotation matrix taking unit a to unit b
    a,b=unit(a),unit(b); v=np.cross(a,b); c=np.dot(a,b)
    if c<-0.9999: raise Exception('opposite')
    K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]])
    return np.eye(3)+K+K@K/(1+c)
def vrmdir(bone):
    ch=MAP[bone][2]
    if ch: return np.array(REST[ch])-np.array(REST[bone])
    return {'head':np.array([0,1.,0]),'leftHand':np.array([1.,0,0]),'rightHand':np.array([-1.,0,0]),
            'leftToes':np.array([0,0,1.]),'rightToes':np.array([0,0,1.])}[bone]
def mat2q(M):
    m=M; t=np.trace(m)
    if t>0:
        s=np.sqrt(t+1)*2; w=s/4; x=(m[2,1]-m[1,2])/s; y=(m[0,2]-m[2,0])/s; z=(m[1,0]-m[0,1])/s
    elif m[0,0]>m[1,1] and m[0,0]>m[2,2]:
        s=np.sqrt(1+m[0,0]-m[1,1]-m[2,2])*2; w=(m[2,1]-m[1,2])/s; x=s/4; y=(m[0,1]+m[1,0])/s; z=(m[0,2]+m[2,0])/s
    elif m[1,1]>m[2,2]:
        s=np.sqrt(1+m[1,1]-m[0,0]-m[2,2])*2; w=(m[0,2]-m[2,0])/s; x=(m[0,1]+m[1,0])/s; y=s/4; z=(m[1,2]+m[2,1])/s
    else:
        s=np.sqrt(1+m[2,2]-m[0,0]-m[1,1])*2; w=(m[1,0]-m[0,1])/s; x=(m[0,2]+m[2,0])/s; y=(m[1,2]+m[2,1])/s; z=s/4
    q=np.array([x,y,z,w]); return q/np.linalg.norm(q)
def slerp(a,b,t):
    d=np.dot(a,b)
    if d<0: b=-b; d=-d
    if d>0.9995: r=a+(b-a)*t; return r/np.linalg.norm(r)
    th=np.arccos(d); return (np.sin((1-t)*th)*a+np.sin(t*th)*b)/np.sin(th)

def run(path,t0,t1,name,source,credit,yawwin=1.0,out=None,fps=30,xfade=0.3):
    J,D,ft=bvh.parse(path); names=[j['name'] for j in J]; idx={n:i for i,n in enumerate(names)}
    G,P=bvh.fk(J,D)
    # rest positions (all channels zero) from offsets
    Prest=np.zeros((len(J),3))
    for k,j in enumerate(J):
        if j['parent']>=0: Prest[k]=Prest[j['parent']]+j['offset']
    C={}
    for b,(jn,dn,_) in MAP.items():
        if dn is None: C[b]=np.eye(3); continue
        bd=J[idx[jn]]['end'] if dn=='@end' else Prest[idx[dn]]-Prest[idx[jn]]
        C[b]=arc(vrmdir(b),bd)
    step=int(round(1/(ft*fps)))
    fr=np.arange(int(round(t0/ft)),min(int(round(t1/ft)),len(D)),step)
    # facing stabilisation: remove smoothed hips yaw
    fwd=G[:,idx['Hips']]@np.array([0,0,1.]); yaw=np.unwrap(np.arctan2(fwd[:,0],fwd[:,2]))
    w=int(yawwin/ft)|1; pad=np.pad(yaw,(w//2,w//2),mode='edge'); ys=np.convolve(pad,np.ones(w)/w,mode='valid')
    Y=bvh.ry(-ys[fr])
    W={b:np.einsum('fij,fjk,kl->fil',Y,G[fr,idx[MAP[b][0]]],C[b]) for b in ORDER}
    Q={}
    for b in ORDER:
        p=PARENT[b]; L=W[b] if p is None else np.einsum('fji,fjk->fik',W[p],W[b])
        q=np.array([mat2q(m) for m in L])
        for i in range(1,len(q)):
            if np.dot(q[i],q[i-1])<0: q[i]=-q[i]
        Q[b]=q
    hp=np.einsum('fij,fj->fi',Y,P[fr,idx['Hips']]-P[fr[0],idx['Hips']]*np.array([1,0,1]))*S
    # floor & standing height
    feet=[idx[n] for n in('LeftToeBase','RightToeBase','LeftFoot','RightFoot')]
    floor=np.percentile(P[fr][:,feet,1].min(axis=1),5)*S
    anks=[idx['LeftFoot'],idx['RightFoot']]
    ankH=np.percentile(P[fr][:,anks,1].min(axis=1),5)*S-floor
    leg=np.mean([np.linalg.norm(J[idx[a]]['offset'])+np.linalg.norm(J[idx[b]]['offset']) for a,b in (('LeftLeg','LeftFoot'),('RightLeg','RightFoot'))])
    hipdrop=-np.mean([J[idx[a]]['offset'][1] for a in('LeftUpLeg','RightUpLeg')])
    restH=(leg+hipdrop)*S+ankH  # straight-leg standing hips height above floor
    hp[:,1]=P[fr,idx['Hips'],1]*S-floor-restH
    # remove linear xz drift so loop start/end align
    n=len(fr); lin=np.linspace(0,1,n)[:,None]
    hp[:,[0,2]]-=lin*(hp[-1,[0,2]]-hp[0,[0,2]]); hp[:,[0,2]]-=hp[0,[0,2]]
    # loop crossfade: tail K frames blended into head, tail removed
    K=int(round(xfade*fps))
    if K>0:
        for b in ORDER:
            q=Q[b]; new=q[:n-K].copy()
            for i in range(K): new[i]=slerp(q[n-K+i],q[i],i/K)
            Q[b]=new
        h=hp[:n-K].copy()
        for i in range(K): h[i]=hp[n-K+i]*(1-i/K)+hp[i]*(i/K)
        hp=h
    hp[:,[0,2]]-=hp[:,[0,2]].mean(0)  # centre the dance on the rest position
    N=len(hp)
    res={'name':name,'fps':fps,'frames':N,'duration':round(N/fps,3),'source':source,
         'license':'CMU Graphics Lab Motion Capture Database: "free for use in research and commercial projects worldwide"; BVH conversion by B. Hahne (cgspeed) adds no restrictions',
         'credit':credit,'sourceHipsHeight':round(restH,4),
         'note':'VRM 1.0 normalized-bone space (T-pose = identity, model faces +Z, y-up). hips = offset in meters from rest hips position; scale by (yourHipsHeight / sourceHipsHeight). For VRM 0.x models not rotated by VRMUtils.rotateVRM0, negate quaternion x,z and hips x,z.',
         'hips':np.round(hp,4).tolist(),'bones':{b:np.round(Q[b],4).tolist() for b in ORDER}}
    if out: json.dump(res,open(out,'w'),separators=(',',':'))
    return res,W,hp
