import numpy as np, re
def rx(a):
    c,s=np.cos(a),np.sin(a); R=np.zeros(a.shape+(3,3)); R[...,0,0]=1; R[...,1,1]=c; R[...,1,2]=-s; R[...,2,1]=s; R[...,2,2]=c; return R
def ry(a):
    c,s=np.cos(a),np.sin(a); R=np.zeros(a.shape+(3,3)); R[...,1,1]=1; R[...,0,0]=c; R[...,0,2]=s; R[...,2,0]=-s; R[...,2,2]=c; return R
def rz(a):
    c,s=np.cos(a),np.sin(a); R=np.zeros(a.shape+(3,3)); R[...,2,2]=1; R[...,0,0]=c; R[...,0,1]=-s; R[...,1,0]=s; R[...,1,1]=c; return R
ROT={'Xrotation':rx,'Yrotation':ry,'Zrotation':rz}
def parse(path):
    txt=open(path).read(); hier,motion=txt.split('MOTION')
    toks=hier.split(); i=0; joints=[]; stack=[]; cur=None
    while i<len(toks):
        t=toks[i]
        if t in('ROOT','JOINT'):
            j={'name':toks[i+1],'parent':stack[-1] if stack else -1,'chan':[],'end':None}; joints.append(j); cur=len(joints)-1; i+=2
        elif t=='End': cur=('end',stack[-1]); i+=2
        elif t=='{': stack.append(cur if not isinstance(cur,tuple) else cur); i+=1
        elif t=='}': stack.pop(); i+=1
        elif t=='OFFSET':
            o=np.array(list(map(float,toks[i+1:i+4])))
            if isinstance(stack[-1],tuple): joints[stack[-1][1]]['end']=o
            else: joints[stack[-1]]['offset']=o
            i+=4
        elif t=='CHANNELS':
            n=int(toks[i+1]); joints[stack[-1]]['chan']=toks[i+2:i+2+n]; i+=2+n
        else: i+=1
    # fix stack: entries for end sites are tuples; parent uses int
    lines=motion.strip().split('\n')
    nf=int(lines[0].split()[1]); ft=float(lines[1].split()[-1])
    data=np.array([list(map(float,l.split())) for l in lines[2:2+nf]])
    return joints,data,ft
def fk(joints,data):
    F=len(data); J=len(joints); G=np.zeros((F,J,3,3)); P=np.zeros((F,J,3)); c=0
    for k,j in enumerate(joints):
        R=np.tile(np.eye(3),(F,1,1)); pos=None
        for ch in j['chan']:
            v=data[:,c]; c+=1
            if ch in ROT: R=R@ROT[ch](np.radians(v))
            else:
                if pos is None: pos=np.zeros((F,3))
                pos[:,'XYZ'.index(ch[0])]=v
        if j['parent']<0:
            G[:,k]=R; P[:,k]=pos+j['offset']
        else:
            p=j['parent']; G[:,k]=G[:,p]@R; P[:,k]=P[:,p]+np.einsum('fij,j->fi',G[:,p],j['offset'])
    return G,P
