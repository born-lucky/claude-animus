"""Tiny command-line remote for Claude Cursor (for scripts and chats without the MCP tools).
Usage:  python cc.py move x=800 y=400 say="hello"
        python cc.py click x=800 y=400 [button=right] [double=true] [mode=post] [agent=Anima]
        python cc.py type text="hello world" [window="Notepad"] [enter=true]
        python cc.py key keys=ctrl+s [window="Notepad"]
        python cc.py scroll x=800 y=400 amount=-5     python cc.py drag x1=10 y1=10 x2=200 y2=200
        python cc.py focus title="Notepad"            python cc.py windows | screens | foreground | game
        python cc.py shot [screen=1 | window="Notepad" | x= y= w= h=] [out=C:\\path\\shot.png]
        python cc.py state | pause | resume | hide | show | bye [agent=...] | quit
Background mode (no keyboard, pointer or focus; the person keeps typing elsewhere):
        python cc.py bg-find window="Notepad" [type=Edit] [name=...]
        python cc.py bg-type window="Notepad" text="hello" [name=...] [replace=true] [how=set|messages|chromium]
        python cc.py bg-press window="Calculator" name="Seven"     python cc.py bg-read window="Notepad"
        python cc.py bg-key window="Notepad" keys="enter"           python cc.py bg-open command=notepad
        python cc.py bg-click window=<hwnd> x=500 y=400 [double=true]   (or ref=/name=; never moves the real pointer)
        python cc.py bg-drag window=<hwnd> x=.. y=.. to_x=.. to_y=..    python cc.py bg-scroll window=<hwnd> clicks=-3
        python cc.py bg-select window=<hwnd> text="words to select"
        python cc.py bringup title="Notepad" [monitor=left] [text="Done, have a look"]
        python cc.py capture [window="Notepad" | screen=1] [label=...]   (saves to Pictures/Claude Captures)
agent defaults to $CLAUDE_CURSOR_AGENT, else "Claude". Each agent name gets its own cursor.
"""
import json, os, sys, urllib.request

def call(action, **params):
    params.setdefault("agent", os.environ.get("CLAUDE_CURSOR_AGENT") or "Claude")
    req = urllib.request.Request(f"http://127.0.0.1:47811/{action}", data=json.dumps(params).encode(),
                                 headers={"Content-Type": "application/json", "X-Claude-Cursor": "1"}, method="POST")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    return json.load(opener.open(req, timeout=130))

def _val(v):
    if v.lower() in ("true", "false"): return v.lower() == "true"
    try: return int(v)
    except ValueError: return v

def shot(out=None, screen=None, window=None, x=None, y=None, w=None, h=None, **_):
    import ctypes
    try: ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception: pass
    from PIL import ImageGrab
    if window:
        hit = next((wi for wi in call("windows")["windows"] if str(window).lower() in wi["title"].lower()), None)
        if not hit: return {"ok": False, "error": "no window with that title"}
        box = (hit["x"], hit["y"], hit["x"] + hit["w"], hit["y"] + hit["h"])
    elif screen:
        s = call("screens")["screens"][int(screen) - 1]; box = (s["x"], s["y"], s["x"] + s["w"], s["y"] + s["h"])
    elif None not in (x, y, w, h):
        box = (x, y, x + w, y + h)
    else:
        ss = call("screens")["screens"]
        box = (min(s["x"] for s in ss), min(s["y"] for s in ss), max(s["x"] + s["w"] for s in ss), max(s["y"] + s["h"] for s in ss))
    out = os.path.abspath(out or os.path.join(os.environ.get("TEMP", "."), "claude-cursor-shot.png"))
    ImageGrab.grab(bbox=box, all_screens=True).save(out)
    return {"ok": True, "file": out, "x": box[0], "y": box[1], "w": box[2] - box[0], "h": box[3] - box[1],
            "note": "image pixel (ix, iy) = screen (x + ix, y + iy)"}

BG = {"bg-find": "find", "bg-type": "type_text", "bg-press": "press", "bg-read": "read", "bg-key": "key", "bg-open": "open_app",
      "bg-click": "click", "bg-drag": "drag", "bg-scroll": "scroll", "bg-select": "select_text"}

if __name__ == "__main__":
    try: sys.stdout.reconfigure(encoding="utf-8")       # window titles hold characters a cp1252 console can't print
    except Exception: pass
    action = sys.argv[1] if len(sys.argv) > 1 else "state"
    if action.startswith("bg_") or action == "bring_up": action = action.replace("_", "-")   # MCP-style names work too
    if action == "bring-up": action = "bringup"
    params = {k: _val(v) for k, v in (a.split("=", 1) for a in sys.argv[2:])}
    if action in BG:                  # background mode: no keyboard, pointer or focus
        import ghost
        params.pop("agent", None)
        try: out = getattr(ghost, BG[action])(**params)
        except Exception as e: out = {"ok": False, "error": str(e)}
        print(json.dumps(out, ensure_ascii=False))
    elif action in ("shot", "capture"):
        if action == "capture" and "out" not in params:
            import time
            d = os.environ.get("CLAUDE_CURSOR_CAPTURES") or os.path.join(os.path.expanduser("~"), "Pictures", "Claude Captures")
            os.makedirs(d, exist_ok=True)
            params["out"] = os.path.join(d, time.strftime("%Y-%m-%d %H-%M-%S ") + str(params.pop("label", params.get("agent") or os.environ.get("CLAUDE_CURSOR_AGENT") or "capture")) + ".png")
        params.pop("agent", None); params.pop("label", None)
        print(json.dumps(shot(**params)))
    else:
        print(json.dumps(call(action, **params)))
