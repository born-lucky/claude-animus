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

- In Animus: **Change avatar** in her room, **Upload .vrm** in Settings, or drop a `.vrm` anywhere on the Animus window. She changes on the desktop and in Animus at once, and **Go back** (or Undo) puts the one before back.
- Tray icon > **Import avatar (.vrm)…** picks a file; **Use the default avatar** goes back.
- `node import-avatar.js "<file.vrm>"` does the same from a terminal (`--default` to go back).
- `POST http://127.0.0.1:8778/import` with `{"path": "<file.vrm>"}` for tools.

The file is checked (it must be a glTF with VRM data), copied into the `avatar` folder of the install, and `model` in `anima.json` points at it. If that file is ever missing, she falls back to the default avatar.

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
| `test/` | geometry test: `node test/test-unit.mjs` |

## How it runs

`install.ps1` in the repo root sets everything up: it runs `npm install` here, writes `anima.json` and `anima.on` in the repo root, and the watchdog (`scripts\watchdog.ps1`) starts this app with the glass box (`native\KotoneStage.cs`), the Anima spot (`native\AnimaSpot.cs`), the bridge and the voice server. Start menu > **Anima** starts it all again.

The app's home is the repo root (the folder above `avatar-app`): it reads `anima.json`, `settings.json` and `voice.json` there and writes `anima.log`. `KOTONE_HOME` points it somewhere else. She uses `model` from `anima.json`, else `avatar\Kotone.vrm` in that folder.

To try only this app (a test window on port 8778, no replies): `npm install`, then `npm start -- --test`. Geometry test: `node test/test-unit.mjs`.

## Set it up with Claude Code

Use the prompt in the main [README](../README.md#set-it-up-with-claude-code): it installs everything, this app included, and asks which avatar you want.

## Settings

Settings in `anima.json` in the repo root: `sizeH` (her height in px), `model` (VRM path), `drag` (`"rope"` default or `"direct"` for a plain 1:1 move), `rope` (`slack`, `k`, `damp`, `drag`, `maxLag` to tune the tow).

In `listen` settings, `mic` is part of your microphone's name; leave it empty for the Windows default. Pausing does not send by default (`listen.talkPauseSend`).
