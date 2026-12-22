# Vendored libraries

These files are served from this folder so the Anima page works offline. Nothing is loaded from a CDN.

| File | From | Version | License |
|---|---|---|---|
| `three.module.min.js`, `three.core.min.js` | [three.js](https://github.com/mrdoob/three.js) `build/` | 0.183.0 | MIT, see `LICENSE-three.txt` |
| `GLTFLoader.js`, `BufferGeometryUtils.js`, `SkeletonUtils.js` | three.js `examples/jsm/loaders` and `examples/jsm/utils` | 0.183.0 | MIT, see `LICENSE-three.txt` |
| `three-vrm.module.min.js` | [@pixiv/three-vrm](https://github.com/pixiv/three-vrm) `lib/` | 3.6.1 | MIT, see `LICENSE-three-vrm.txt` |

## Changes made to the files

Only import paths, so the browser can load them without a bundler or an import map:

- `GLTFLoader.js`, `BufferGeometryUtils.js`, `SkeletonUtils.js`: `from 'three'` became `from './three.module.min.js'`, and `../utils/*.js` became `./*.js`.
- `three-vrm.module.min.js`: `from"three"` became `from"./three.module.min.js"`.

## Updating

```
npm install three@<version> @pixiv/three-vrm@<version>     (in a scratch folder)
copy  three/build/three.module.min.js, three.core.min.js
      three/examples/jsm/loaders/GLTFLoader.js, utils/BufferGeometryUtils.js, utils/SkeletonUtils.js
      @pixiv/three-vrm/lib/three-vrm.module.min.js
then redo the import path changes above.
```
