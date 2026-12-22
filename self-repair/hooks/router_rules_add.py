# Adds the PC-tools rules to ~/.claude/hooks/skill_router.py (idempotent). Run once with python -I.
import pathlib, shutil, datetime
p = pathlib.Path.home() / ".claude/hooks/skill_router.py"
s = p.read_text(encoding="utf-8")
if "PC-TOOLS RULES" in s:
    print("already added"); raise SystemExit
shutil.copy(p, p.with_name(f"skill_router.py.bak-{datetime.date.today()}-pctools"))
add = r'''    # PC-TOOLS RULES (VTuber project, 2026-12-18): our own tools, used without the user naming them
    ("pc-deploy", r"\b(deploy|install|update|roll ?back|ship|restart)\b.{0,60}\b(anima|animus|avatar|stage|showcase|studio|hub|kotone|bridge)\b|\b(anima|animus|avatar|showcase|studio|kotone)\b.{0,60}\b(deploy|install|update|roll ?back)\b",
     ["animus-deploy", "pc-doctor"], "backup, check gate, self-test with Claude Cursor, auto-rollback"),
    ("pc-health", r"\b(anima|animus|avatar|voice|cursor|studio|bring-?up|she|her)\b.{0,60}\b(broken|silent|quiet|not (talking|speaking|working|showing|responding)|stuck|crash\w*|frozen|slow|twice|doubled|gone|missing)\b",
     ["pc-doctor"], "doctor.ps1 report, -Fix once, never loop restarts"),
    ("pc-screen", r"\b(click|type (it|this|into)|press (the|a)|open (the |my )?(app|window|program)|on (my|the) (screen|pc|computer|monitor)|screenshot)\b",
     ["claude-cursor"], "background Claude Cursor, never steal the user's input"),
    ("pc-show", r"\b(render|image|picture|video|icon|logo|thumbnail|ad|export|gif|show me|let me see)\b",
     ["showcase-drop"], "put the output in the Animus feed"),
    ("pc-publish", r"\b(github|publish|push (it|this)|release|open source|repo)\b",
     ["github-publish-ready"], "scrub, README, install prompt, build check, push"),
'''
marker = "]\n\nALWAYS_CODE"
assert marker in s, "RULES end not found"
s = s.replace(marker, add + marker, 1)
p.write_text(s, encoding="utf-8")
print("added")
