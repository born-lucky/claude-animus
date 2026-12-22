# SessionStart: a short card of the tools built for this PC, so every Claude uses them without being asked.
# Kept under ~200 tokens (token diet). Source of truth for the details is each skill.
import sys
sys.stdout.reconfigure(encoding="utf-8")
print("""=== PC TOOLS (use them yourself, without being asked; details in each skill) ===
- Click, type or look at the screen: Claude Cursor (skill claude-cursor), background bg_* tools so the user keeps typing. Nothing during a full-screen game.
- Anything of Anima/Animus/voice/Cursor seems broken, or before and after an install: skill pc-doctor (<anima folder>\\doctor.ps1, -Fix repairs).
- Installing or updating Anima/Animus: skill animus-deploy (backup, check gate, self-test on the PC with Claude Cursor, auto-rollback). The user must never be the one who finds the bug.
- A picture, video, page or sound the user should see: skill showcase-drop (Animus feed).
- The user must approve, answer or choose something: bring yourself up in the same turn. Local hooks do it for permission prompts; cloud chats run: powershell -NoProfile -WindowStyle Hidden -File <anima folder>\\bringup.ps1 -Chat "<chat title>" -Link "claude://claude.ai/code/session_<id>" (main monitor, on top 20 s).
- Finished tool or code: skill github-publish-ready.
- Something failed, or the user corrected you: add ONE line to <anima folder>\\lessons\\inbox.md (date, what went wrong, the fix). The nightly lessons job turns them into skill fixes.""")
