---
name: showcase-drop
description: Use whenever you make a picture, video, page, sound or document the user should see (render, screenshot, icon, ad, export): put it into the Animus feed so it is shown and never lost.
---
# Show an output in Animus

Animus keeps a feed of every output (server on 127.0.0.1:8774). Anything you make that the user should look at goes there, in addition to your chat reply.

## From the PC (Claude Code, scripts)
```powershell
powershell -NoProfile -File <anima folder>\showcase\show.ps1 "<full path to file>" -Title "<what it is>" -From "<chat title>" -Note "<one line>" -Link "<chat link>"
powershell -NoProfile -File <anima folder>\showcase\show.ps1 -Url "<https link>" -Title "..."
```
Or `POST http://127.0.0.1:8774/api/show` with JSON `{path|url|text, title, from, note, link}`.

## From a cloud thread
1. Save the file under `/mnt/project-files/...`.
2. Copy it into an inbox folder listed under `inboxes` in `<anima folder>\showcase\showcase.json`.
3. Optional sidecar `<name>.json` next to it with `{"title","from","note","link"}`.
The file is moved out of the inbox once shown.

## Rules
- Only real outputs: skip test shots, temp files, debug captures.
- Nothing pops up during a game; it waits and shows "N new outputs while you played".
- `GET :8774/api/ui?do=open|latest` opens the feed when the user asks "show me".
