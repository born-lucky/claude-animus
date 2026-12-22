# Third-party components and asset licenses

## Not bundled (you install these yourself)

| Component | License | Use |
|---|---|---|
| [AIRI](https://github.com/moeru-ai/airi) by Moeru AI | MIT | Desktop VTuber app that renders the avatar, lip sync and audio. Installed from its GitHub releases. Kotone talks to it over its plugin websocket and the Chrome DevTools Protocol. |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad | Apache-2.0 | Text-to-speech model (`models/kokoro-v1.0.onnx`, `voices-v1.0.bin`), downloaded by the installer |
| [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) | MIT | ONNX runtime wrapper for Kokoro (pip) |
| [@proj-airi/server-sdk](https://www.npmjs.com/package/@proj-airi/server-sdk) | MIT | AIRI plugin-channel client (npm) |
| [ws](https://github.com/websockets/ws) | MIT | WebSocket client (npm) |
| numpy (BSD-3-Clause), soundfile (BSD-3-Clause) | BSD | Audio processing (pip) |

The in-AIRI scripts (`inject/*.js`) use the three.js / [three-vrm](https://github.com/pixiv/three-vrm) (MIT) objects that AIRI already loads. No copy of them is shipped here.

## Included assets

### Avatar: `avatar/Kotone.vrm`
An original character ("Kotone") made with VRoid Studio for this project. The license is embedded in the file's VRM 1.0 metadata (`extensions.VRMC_vrm.meta`). It was set with `tools/fix-vrm-license.mjs`:

- License: [VRM Public License 1.0](https://vrm.dev/licenses/1.0/)
- Authors: Kotone project contributors
- Avatar permission: everyone
- Commercial usage: personal non-profit
- Credit notation: **required**. Credit "Kotone by Kotone project contributors".
- Redistribution: allowed
- Modification: allowed, including redistribution of modified versions
- Violent, sexual, political/religious and antisocial/hate usage: not allowed

VRoid Studio's own terms allow its outputs, including its preset textures and parts, to be used and distributed as part of a VRM model.

### Dance motion: `inject/kotone-dances.js`
13 clips retargeted to VRM by `dances/*.py` from the **CMU Graphics Lab Motion Capture Database**:

> Motion data from the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), created with funding from NSF EIA-0196217. BVH conversion by Bruce Hahne (cgspeed.com).

CMU states the data is "free for use in research and commercial projects worldwide". Each clip in the file carries its own `source`, `license` and `credit` fields.

### "Meow Energy" can: `inject/kotone-prop.js`
The can, its cat-ear "M" logo and its label are drawn procedurally at runtime. It's an original design made for this project and isn't affiliated with, endorsed by or modeled on any real brand or product. MIT, like the rest of the code.

### Pop-up chime: `sounds/popup.wav`
Synthesized from scratch by `tools/make_popup.py`: additive bell partials with no samples. It's dedicated to the public domain (CC0). Replace it with any WAV you like.
### Lip sync data: `avatar-app/ui/lipsync/`
The code is original (MIT). `dict-data.js` is a re-encoded subset of the **CMU Pronouncing Dictionary** (BSD 2-Clause, Carnegie Mellon University); `model-data.js` holds small networks trained from scratch for this project on synthetic speech. The full notices are in `avatar-app/ui/lipsync/LICENSES.md`.

# Trailer credits

- **Music:** "Meow Energy Groove" — original track composed procedurally for this trailer (numpy synthesis: drums, bass, chords, arpeggio, lead; script `music/synth.py`). No third-party samples. Released under CC0 1.0 (public domain dedication) — free to reuse.
- **Motion data:** Motion data from the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), created with funding from NSF EIA-0196217. BVH conversion by Bruce Hahne (cgspeed.com). Clips used: charleston (93_08), salsa, lambada.
- **Character:** Kotone (VRoid-made VRM 1.0 avatar from this project).
- **Rendering:** three.js (MIT) + @pixiv/three-vrm (MIT), rendered offline in headless Chrome; encoded with FFmpeg.
- **Fonts:** Inter and JetBrains Mono (SIL Open Font License 1.1).
- The editor/terminal shown is a generic mock-up; all code and messages are fictional.

### Lip sync data: `anima-lipsync/`

- `lib/lipsync/dict-data.js`: a re-encoded subset of the [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict), BSD 2-Clause, Copyright (C) 1993-2015 Carnegie Mellon University.
- `lib/lipsync/model-data.js`: weights trained for this project (MIT) on synthetic speech from Kokoro-82M (Apache-2.0) and two [Piper](https://github.com/rhasspy/piper) voices, which their authors trained on LibriTTS-R and the CSTR VCTK Corpus (both CC BY 4.0).
- `fixtures/*.wav`: synthetic speech made with Kokoro-82M, voice `af_heart`. No recording of a person.

Full texts and credits: `anima-lipsync/lib/lipsync/LICENSES.md`. The Python example uses [python-sounddevice](https://github.com/spatialaudio/python-sounddevice) (MIT), installed by you.

### Avatar app motions: `avatar-app/motions/clips/*.vrma`

Clips converted to VRMA from the **Bandai Namco Research Motion Dataset** (https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset), licensed **CC BY-NC 4.0**: non-commercial use only, credit required. Not covered by this repo's MIT licence.
