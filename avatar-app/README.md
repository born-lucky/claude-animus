# Anima avatar app

A small desktop companion: a VRM avatar that stands on a glass chat box, speaks your Claude replies with lip sync and can be picked up and pulled around. Everything runs locally.

## What it does

- **Stands on the glass box.** She is centred on it, and the box and its text match her size. Only the mouse wheel changes the size.
- **Grab her.** Pull a hand, an arm, a leg, her head or her chest. A soft pull bends her; it takes a real yank to tow her, and she stays where you let go.
- **Pulled limbs stay the pull point.** Once she is towed, the arm or leg you hold keeps aiming at the mouse and her body follows it on a rope tied at the shoulder or hip. Bring the mouse back inside its reach and only the limb moves; past its reach the other way, she is hauled that way.
- **Single fingers.** Press a finger and drag: it bends and spreads after the mouse inside natural limits and springs back when you let go. A longer pull brings her hand, arm and body along.
- **Reactions.** A quick click plays a small reaction. Too many clicks or a lot of towing make her visibly upset; circling the mouse around her makes her dizzy.
- **Appears and vanishes with sparkles.** White sparks gather on her silhouette when she comes, and lift off as she fades; the glass box fades on the same curve.
- **Looks at you** while she talks, and at the mouse the rest of the time.
- **Chat box with history.** Click it to open the full, readable history with chat names, and reply to any line. If a chat has ended, your message goes to Anima and the box says so.
- **Leaves when it is quiet.** After a few minutes without activity (`stage.autoHideSecs`, default 180, 0 = never) she waves and fades out together with the box. A new line or the wake word brings both back.
- **Size and zoom.** The mouse wheel over her changes her size; the box and its text follow.
- **Dances and waves.** `GET http://127.0.0.1:8778/motion?play=dance`, `?play=wave`, `?play=bye` or `?stop=1`. About 30 clips ship in `motions/clips` (Bandai Namco Research Motion Dataset, CC BY-NC 4.0: non-commercial use only). Add your own `.vrma` files there and list them in `motions/motions.json`.

## Your own avatar

Any VRM 0.x or 1.0 file works (VRoid Studio, VRoid Hub, Booth, or Blender/Unity through the VRM add-on or UniVRM).

- Tray icon > **Import avatar (.vrm)…** picks a file; **Use the default avatar** goes back.
- `node import-avatar.js "<file.vrm>"` does the same from a terminal (`--default` to go back).
- `POST http://127.0.0.1:8778/import` with `{"path": "<file.vrm>"}` for tools.

The file is checked (it must be a glTF with VRM data), copied into `%USERPROFILE%\kotone\avatar`, and `model` in `anima.json` points at it. If that file is ever missing, she falls back to the default avatar.

## Lip sync from the real voice

The mouth follows the sound that is really played when a voice program sends it to `POST :8778/voice` (audio plus phoneme times; the format and a Python sender are in `anima-lipsync/`). Without such a sender she mimes from the text. English only. Measured: median timing error about 26 ms, p/b/m closed every time; the worst 5% of sounds are still about 100 ms off (144 ms on lines the model has not seen).

## Folders

| Path | What |
|---|---|
| `main.js`, `dock.js`, `unit.js`, `rope.js` | windows, sizes, standing on the box, the pull |
| `importer.js`, `import-avatar.js` | import your own .vrm avatar |
| `voicefeed.js`, `ui/voice.js` | lip sync from the real voice (receiver and player) |
| `motions/` | dance and gesture clips (`.vrma`) and their list |
| `ui/` | the page that draws her (three.js + three-vrm): `motion.js` plays `.vrma` clips, `fingers.js` finger grabs, `fx.js` the sparkle appear and vanish, `expr.js` and `react.js` expressions and reactions, `mouth.js` and `lipsync/` lip sync |
| `glass-box/` | the glass chat box (`KotoneStage.cs`) and the versions of the bridge, settings and listener it works with |
| `test/` | geometry test: `node test/test-unit.mjs` |

## Try it

You need Windows 10/11, Node.js 20+ and a VRM avatar.

```powershell
cd avatar-app
npm install
npm start -- --test
powershell -ExecutionPolicy Bypass -File glass-box\build.ps1
```

She uses `model` from `anima.json`, else `%USERPROFILE%\kotone\avatar\Kotone.vrm`, else the repo's own `avatar\Kotone.vrm`.

## Set it up with Claude Code

```text
Set up the Anima avatar app from the avatar-app folder of this repo on my Windows PC.
1. Read avatar-app/README.md. Check that Node.js 20+ is installed.
2. Run npm install in avatar-app, then node test/test-unit.mjs and show me the result.
3. Build the glass box with glass-box\build.ps1 and show me the last line.
4. Back up any bridge.mjs, settings.mjs, listen_server.py and KotoneStage.exe I already have before you replace them.
5. Ask me whether I want the default avatar, to import my own .vrm (run node import-avatar.js "<path>"),
   or to make one with you in VRoid Studio step by step (then export VRM 1.0 and import it).
6. Start the app with npm start and ask me whether I can see her.
```

## Status

`install.ps1` in the repo root still installs the earlier glass box from `native/`. This folder is the newer version as it runs on the development PC. A clean install from this folder has not been tested yet.

Settings in `anima.json` next to the app: `sizeH` (her height in px), `model` (VRM path), `drag` (`"rope"` default or `"direct"` for a plain 1:1 move), `rope` (`slack`, `k`, `damp`, `drag`, `maxLag` to tune the tow).

In `listen` settings, `mic` is part of your microphone's name; leave it empty for the Windows default. Pausing does not send by default (`listen.talkPauseSend`).
