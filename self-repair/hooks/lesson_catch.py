# UserPromptSubmit: when the user corrects Claude or reports something broken, log it to the lessons inbox.
# Deterministic, no model call, never prints (adds no tokens). The nightly lessons job reads the inbox.
import json, re, sys, datetime, pathlib
INBOX = pathlib.Path(r"<anima folder>") / "lessons" / "inbox.md"   # install.ps1 fills in the folder
RX = re.compile(r"\b(no,? (that|this|it)('?s| is)? (not|wrong)|that'?s (wrong|not what)|(still|it'?s) (broken|not working)|doesn'?t work|didn'?t work|you (forgot|didn'?t|broke)|i (told|asked) you|not what i (asked|wanted|meant)|stop doing|why did you|again\?|wrong (one|file|monitor|window))\b", re.I)
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
p = (d.get("prompt") or "").strip()
if not p or p.startswith("<") or not RX.search(p):
    sys.exit(0)
where = pathlib.Path(d.get("cwd") or "").name or "?"
line = f"- {datetime.date.today()} - [auto, {where}, session {str(d.get('session_id',''))[:8]}] the user: \"{p[:300].replace(chr(10), ' ')}\"\n"
try:
    INBOX.parent.mkdir(parents=True, exist_ok=True)
    with INBOX.open("a", encoding="utf-8") as f:
        f.write(line)
except OSError:
    pass
