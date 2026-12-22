# Prints the world-space rest positions of a VRM 1.0 avatar's humanoid bones (-> rest.json).
# Usage: python vrmrest.py ../avatar/Kotone.vrm > rest.json
import json, struct, sys, numpy as np
p=sys.argv[1]; b=open(p,'rb').read()
L=struct.unpack('<I',b[12:16])[0]; g=json.loads(b[20:20+L])
nodes=g['nodes']
def qm(q):
    x,y,z,w=q
    return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
par={}
for i,n in enumerate(nodes):
    for c in n.get('children',[]): par[c]=i
def world(i):
    n=nodes[i]; M=np.eye(4)
    M[:3,:3]=qm(n.get('rotation',[0,0,0,1]))*np.array(n.get('scale',[1,1,1]))
    M[:3,3]=n.get('translation',[0,0,0])
    return world(par[i])@M if i in par else M
hb=g['extensions']['VRMC_vrm']['humanoid']['humanBones']
out={k:world(v['node'])[:3,3].round(4).tolist() for k,v in hb.items()}
print(json.dumps(out))
