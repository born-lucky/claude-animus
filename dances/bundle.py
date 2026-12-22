# Bundles dances/out/*.json clips + play-dance.js into inject/kotone-dances.js
import json, os, glob
D = os.path.dirname(os.path.abspath(__file__))
parts = [f'"{os.path.basename(f)[:-5]}":' + open(f, encoding='utf-8').read().strip() for f in sorted(glob.glob(os.path.join(D, 'out', '*.json')))]
js = 'window.__ktDances={' + ','.join(parts) + '};\n' + open(os.path.join(D, 'play-dance.js'), encoding='utf-8').read() + '\nwindow.createDancePlayer=createDancePlayer;\n'
open(os.path.join(D, '..', 'inject', 'kotone-dances.js'), 'w', encoding='utf-8').write(js); print(len(parts), 'clips,', len(js), 'bytes')
