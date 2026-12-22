# Downloads CMU mocap BVH clips and retargets them to the VRM rest pose in rest.json -> out/*.json
# Then run bundle.py to rebuild inject/kotone-dances.js. Needs: pip install numpy
import os, sys, urllib.request
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H); os.chdir(H)
import retarget as R
os.makedirs('dl', exist_ok=True); os.makedirs('out', exist_ok=True)
base='https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/'
CR='Motion data from the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), created with funding from NSF EIA-0196217. BVH conversion by Bruce Hahne (cgspeed.com).'
clips=[('lambada',1.0,10.0,'CMU #55_02 "lambada dance"','055/55_02.bvh'),
       ('salsa',1.0,9.0,'CMU #60_01 "salsa dance"','060/60_01.bvh'),
       ('salsa2',1.0,9.0,'CMU #61_05 "salsa dance"','061/61_05.bvh'),
       ('lindy-hop',0.5,8.5,'CMU #93_06 "lindyHop2"','093/93_06.bvh'),
       ('charleston2',0.3,8.0,'CMU #93_03 "charleston_01"','093/93_03.bvh'),
       ('dancing-bear',0.5,8.0,'CMU #55_12 "dancing bear"','055/55_12.bvh'),
       ('whirl',0.5,8.0,'CMU #55_01 "dance, whirl"','055/55_01.bvh'),
       ('expressive',0.5,9.0,'CMU #05_02 "dance - expressive arms"','005/05_02.bvh'),
       ('peekaboo',0.3,6.0,'CMU #143_33 "Peek A Boo"','143/143_33.bvh'),
       ('wave',0.3,5.0,'CMU #143_25 "Waving"','143/143_25.bvh')]
for n,a,b,t,p in clips:
    try:
        f='dl/'+p.split('/')[-1]
        if not os.path.exists(f): open(f,'wb').write(urllib.request.urlopen(base+p,timeout=120).read())
        r,_,_=R.run(f,a,b,n,t+' - '+base+p,CR,out=f'out/{n}.json')
        print(n,r['frames'],r['duration'])
    except Exception as e: print('FAIL',n,e)
