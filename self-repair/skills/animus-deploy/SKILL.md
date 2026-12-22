---
name: animus-deploy
description: Use whenever you install, update or roll back Anima or Animus on the user's PC (stage, bridge, showcase, hub, Studio). Backup, test gate, self-test on the PC, install, health check, automatic rollback.
---
# Deploy Anima / Animus safely

The user should never be the one who finds the bug. Every install follows these steps in order. Stop and roll back at the first red step.

## 1. Before
- Read the notes for the part you touch. Don't change files another chat or agent is actively changing.
- Check gate: `node <anima folder>\showcase\tools\check.mjs` (all tests + UI lint) must be green in the staging copy.
- Native exe changes: build in staging (`host\build.ps1`, copy `lib` and `anima.ico` first). Never build over the live exe.
- Game check: `GET http://127.0.0.1:8768/game` must be 0. Never deploy while the user plays.

## 2. Backup and lock
- `<anima folder>\deploy-backup-<yyyyMMdd-HHmmss>\` with copies of every file you replace and a `rollback.ps1` that copies them back and restarts the same processes.
- Create `<anima folder>\deploy.lock` so the watchdog doesn't restart things mid-install.

## 3. Install
- Stop only the pieces you replace (by process id / command line, never all node.exe).
- robocopy the new files, restart: `node showcase.mjs` and `studio.mjs` hidden, `showcase\start.ps1 -Open` for the window.
- Remove `deploy.lock`.

## 4. Prove it on the PC (before telling the user)
- `powershell -File <anima folder>\doctor.ps1` must say all green.
- Use Claude Cursor in background mode (bg_open / bg_click / bg_read, `agent="<your name>"`) to click through what you changed. Capture the Animus window with PrintWindow.
- If anything is red for 3 minutes: run the backup's `rollback.ps1`, check doctor again, then report what failed.

## 5. After
- Update your notes for that part (what's live, rollback path).
- Finished tools go to GitHub with github-publish-ready.
