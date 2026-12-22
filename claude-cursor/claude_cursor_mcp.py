"""MCP server that gives Claude its own on-screen cursor (Claude Cursor).
Starts the overlay automatically if it isn't running.

Every MCP connection gets its own named, colored cursor:
  name = $CLAUDE_CURSOR_AGENT, else "Claude · <folder the chat runs in>", else "Claude".
Any tool also takes `agent` to use a different cursor (give each subagent its own name)."""
import base64, ctypes, io, json, os, subprocess, sys, time, urllib.error, urllib.request
try:
    from mcp.server.mcpserver import MCPServer as FastMCP, Image   # mcp 2.x
except ImportError:
    from mcp.server.fastmcp import FastMCP, Image                   # mcp 1.x

try: ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))   # physical pixels, same as the overlay
except Exception: pass

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "http://127.0.0.1:47811"
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
INSTRUCTIONS = """Claude Cursor: your own named, colored cursor on this Windows PC, plus background control.
The person is often using the PC at the same time. Never fight them for the keyboard or mouse:
1. Prefer BACKGROUND tools (bg_find, bg_press, bg_click, bg_select, bg_drag, bg_scroll, bg_type, bg_read,
   bg_key, bg_open): they work inside a window that is not in front, without the keyboard, the real
   pointer or focus, so you and other agents work in parallel while the person keeps using their mouse.
   Selecting and clicking too: bg_press for buttons, bg_click for spots on web pages, bg_select for text.
   Web/Electron windows must be at least partly visible. Never type into the person's own drafts.
2. Use the CURSOR tools (screen_shot, cursor_click, cursor_type, cursor_key, ...) only when background
   control can't reach the thing (games aside: everything is refused while a full-screen game is in front).
   They take turns with other agents and stop if the person types or focus moves.
3. Look before and after (screen_shot / bg_read). Never claim it worked without checking.
4. When the result is ready for the person: bring_up(window, text=...) puts it in front; capture(...)
   saves a screenshot to show them.
5. Subagents: pass agent="<your name>" on every call so you get your own cursor and color.
Never press Allow/Approve on Claude permission prompts, UAC, payments, terms or permanent deletes:
bring_up those for the person instead."""
try:
    mcp = FastMCP("claude-cursor", instructions=INSTRUCTIONS)
except TypeError:
    mcp = FastMCP("claude-cursor")


def _default_agent():
    env = os.environ.get("CLAUDE_CURSOR_AGENT", "").strip()
    if env: return env
    cwd = os.path.abspath(os.getcwd())
    home = os.path.abspath(os.path.expanduser("~"))
    if cwd.lower() in (home.lower(), HERE.lower()) or len(cwd) <= 3 or "windowsapps" in cwd.lower() or "\\windows\\" in cwd.lower():
        return "Claude"
    return "Claude · " + os.path.basename(cwd)[:20]

AGENT = _default_agent()
_last_shot = None   # (origin_x, origin_y, scale) of this connection's last screenshot


def _raw(action, params):
    req = urllib.request.Request(f"{URL}/{action}", data=json.dumps(params).encode(),
                                 headers={"Content-Type": "application/json", "X-Claude-Cursor": "1"}, method="POST")
    return json.load(_opener.open(req, timeout=130))


def _ensure_running():
    pyw = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    subprocess.Popen([pyw if os.path.exists(pyw) else sys.executable, os.path.join(HERE, "claude_cursor.py")],
                     cwd=HERE, creationflags=0x00000008 | 0x00000200,  # detached, new process group
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
    for _ in range(40):
        time.sleep(0.15)
        try: return _raw("state", {})
        except (urllib.error.URLError, ConnectionError): pass
    raise RuntimeError("Claude Cursor overlay did not start")


def call(action, agent=None, **params):
    params = {k: v for k, v in params.items() if v is not None}
    params["agent"] = agent or AGENT
    try:
        return _raw(action, params)
    except (urllib.error.URLError, ConnectionError):
        _ensure_running()
        return _raw(action, params)


def _xy(x, y, in_shot):
    """in_shot=True: x, y are pixels in this connection's last screenshot image."""
    if not in_shot: return int(x), int(y)
    if not _last_shot: raise ValueError("in_shot=True needs a screen_shot first")
    ox, oy, sc = _last_shot
    return int(round(ox + x / sc)), int(round(oy + y / sc))


MODE_DOC = ('mode "real" (default) borrows the user\'s pointer for ~30 ms then puts it back - works everywhere; '
            'mode "post" uses window messages only so the user\'s pointer never moves - works in classic Win32 apps '
            '(Notepad, Explorer, dialogs), usually not in browsers, Electron apps or games.')
AGENT_DOC = ' agent: which cursor to use (default: this chat\'s own cursor). Subagents: pass your own name to get your own cursor.'


@mcp.tool()
def screen_shot(screen: int | None = None, window: str | None = None, x: int | None = None, y: int | None = None,
                w: int | None = None, h: int | None = None, max_size: int = 1568):
    """See the screen. No arguments = every monitor. screen=N (1-based, see cursor_screens), window="part of a
    title", or x,y,w,h for a region. The image is scaled to fit max_size; afterwards pass in_shot=True to
    cursor_click / cursor_move / cursor_scroll / cursor_drag to use pixel positions from this image directly."""
    global _last_shot
    from PIL import ImageGrab
    if window:
        r = call("windows")
        hit = next((wi for wi in r.get("windows", []) if window.lower() in wi["title"].lower() and wi["title"] != "Claude Cursor"), None)
        if not hit: return "No visible window with that title."
        box = (hit["x"], hit["y"], hit["x"] + hit["w"], hit["y"] + hit["h"])
    elif screen:
        s = call("screens")["screens"][screen - 1]
        box = (s["x"], s["y"], s["x"] + s["w"], s["y"] + s["h"])
    elif None not in (x, y, w, h):
        box = (x, y, x + w, y + h)
    else:
        ss = call("screens")["screens"]
        box = (min(s["x"] for s in ss), min(s["y"] for s in ss), max(s["x"] + s["w"] for s in ss), max(s["y"] + s["h"] for s in ss))
    img = ImageGrab.grab(bbox=box, all_screens=True)
    sc = min(1.0, max_size / max(img.size))
    if sc < 1.0: img = img.resize((max(1, int(img.width * sc)), max(1, int(img.height * sc))))
    _last_shot = (box[0], box[1], sc)
    buf = io.BytesIO(); img.convert("RGB").save(buf, "JPEG", quality=72)
    note = (f"Screen area x={box[0]} y={box[1]} w={box[2]-box[0]} h={box[3]-box[1]}, image scale {sc:.4f}. "
            f"Click a spot in this image with cursor_click(x=<img x>, y=<img y>, in_shot=True).")
    return [note, Image(data=buf.getvalue(), format="jpeg")]


@mcp.tool()
def cursor_state() -> dict:
    """All Claude cursors (name, position, color), whether the user paused them (Ctrl+Alt+End), and whether a
    full-screen game is in front (then every action is refused). Coordinates are physical screen pixels on the
    virtual desktop (primary monitor top-left = 0,0; other monitors can be negative or beyond its width)."""
    return call("state")


@mcp.tool()
def cursor_screens() -> dict:
    """List the monitors with their pixel bounds."""
    return call("screens")


@mcp.tool()
def cursor_windows() -> dict:
    """List visible windows (title, process, x, y, w, h, minimized) and which is in front."""
    r = call("windows"); r["foreground"] = call("foreground").get("window"); return r


@mcp.tool()
def cursor_focus(title: str, agent: str | None = None) -> dict:
    """Bring the window whose title contains `title` to the front (restores it if minimized)."""
    return call("focus", agent, title=title)


@mcp.tool()
def cursor_move(x: int, y: int, say: str | None = None, in_shot: bool = False, agent: str | None = None) -> dict:
    """Glide Claude's cursor to (x, y) without clicking. Optional `say` shows a small speech bubble next to it."""
    x, y = _xy(x, y, in_shot)
    return call("move", agent, x=x, y=y, say=say)


@mcp.tool()
def cursor_click(x: int, y: int, button: str = "left", double: bool = False, mode: str = "real",
                 say: str | None = None, in_shot: bool = False, agent: str | None = None) -> dict:
    """Glide to (x, y) and click. button: left/right/middle. Returns the window that was clicked.
    Waits for the user to release their own mouse buttons first. in_shot=True: x, y are pixels in your last
    screen_shot image. mode "real" (default) borrows the user's pointer for ~30 ms then puts it back - works
    everywhere; mode "post" uses window messages only so the user's pointer never moves - works in classic
    Win32 apps (Notepad, Explorer, dialogs), usually not in browsers, Electron apps or games.
    agent: which cursor to use (default: this chat's own). Subagents: pass your own name to get your own cursor."""
    x, y = _xy(x, y, in_shot)
    return call("click", agent, x=x, y=y, button=button, double=double, mode=mode, say=say)


@mcp.tool()
def cursor_type(text: str, window: str | None = None, enter: bool = False, mode: str = "real",
                agent: str | None = None) -> dict:
    """Type text (any Unicode) into the focused field; click the field first. window="part of a title" makes
    it type only if that window is in front (safe: never types into the wrong app). enter=True presses Enter
    after. mode "post" types into the control this cursor last clicked with mode="post", without touching focus."""
    return call("type", agent, text=text, window=window, enter=enter, mode=mode)


@mcp.tool()
def cursor_key(keys: str, window: str | None = None, agent: str | None = None) -> dict:
    """Press a key or combo in the window in front, e.g. "enter", "ctrl+s", "alt+tab", "ctrl+shift+t", "f5".
    window="part of a title" makes it press only if that window is in front."""
    return call("key", agent, keys=keys, window=window)


@mcp.tool()
def cursor_scroll(x: int, y: int, amount: int = -3, mode: str = "real", in_shot: bool = False,
                  agent: str | None = None) -> dict:
    """Scroll at (x, y). Negative amount scrolls down, positive up (notches)."""
    x, y = _xy(x, y, in_shot)
    return call("scroll", agent, x=x, y=y, amount=amount, mode=mode)


@mcp.tool()
def cursor_drag(x1: int, y1: int, x2: int, y2: int, button: str = "left", in_shot: bool = False,
                agent: str | None = None) -> dict:
    """Drag from (x1, y1) to (x2, y2). Borrows the user's pointer for the drag, then returns it."""
    x1, y1 = _xy(x1, y1, in_shot); x2, y2 = _xy(x2, y2, in_shot)
    return call("drag", agent, x1=x1, y1=y1, x2=x2, y2=y2, button=button)


@mcp.tool()
def cursor_say(text: str, seconds: float = 4, agent: str | None = None) -> dict:
    """Show a speech bubble next to this cursor, to tell the user what Claude is doing."""
    return call("say", agent, text=text, ms=int(seconds * 1000))


@mcp.tool()
def cursor_visible(visible: bool = True) -> dict:
    """Show or hide all Claude cursors."""
    return call("show" if visible else "hide")


@mcp.tool()
def cursor_done(agent: str | None = None) -> dict:
    """Remove this cursor from the screen when you have finished working on the computer."""
    return call("bye", agent)


# ---------------------------------------------------------------- background work (no keyboard, pointer or focus)
import threading
import ghost

BRINGUP_MONITOR = os.environ.get("CLAUDE_CURSOR_BRINGUP_MONITOR", "same")
WORK_MONITOR = os.environ.get("CLAUDE_CURSOR_WORK_MONITOR") or None


def _glance(res, agent, say):
    """Show this agent's cursor gliding to what it worked on. Visual only; never blocks or sends input."""
    el = (res or {}).get("field") or (res or {}).get("pressed") or (res or {}).get("element")
    if not el or not el.get("w"): return
    def go():
        try: call("glance", agent, x=el["x"] + min(40, el["w"] // 2), y=el["y"] + min(20, el["h"] // 2), say=say)
        except Exception: pass
    threading.Thread(target=go, daemon=True).start()


@mcp.tool()
def bg_find(window: str, name: str | None = None, type: str | None = None, id: str | None = None,
            limit: int = 80) -> dict:
    """BACKGROUND mode: list the fields, buttons, tabs, links... inside a window (title contains `window`)
    without touching it. Each has a ref for bg_type / bg_press / bg_read. Filters: part of the name,
    a type like "Edit" or "Button", or the automation id. Works while the user types in another app."""
    return ghost.find(window, name=name, type=type, id=id, limit=limit)


@mcp.tool()
def bg_type(window: str, text: str, ref: str | None = None, name: str | None = None, replace: bool = False,
            how: str = "auto", others_text: bool = False, agent: str | None = None) -> dict:
    """BACKGROUND mode: type into a field of a window that is NOT in front, without the keyboard, the
    real pointer or focus, so the user can keep typing elsewhere and many agents can type at once.
    Target: ref from bg_find, or name, or (default) the window's main text field. replace=True replaces
    the text. how: "auto", "messages" (types at the field's caret; classic Win32/RichEdit fields),
    "set" (UI Automation SetValue; also Chromium/Electron/WPF fields). Line breaks become soft breaks
    (Shift+Enter) in web chat boxes, never a send. Refused in the window the user is in, and in a box that
    already holds text an agent didn't type (the user's draft) unless others_text=True because the user
    asked you to edit that text. Returns the field's text after."""
    r = ghost.type_text(window, text, ref=ref, name=name, replace=replace, how=how, others_text=others_text)
    _glance(r, agent, "typing in the background"); return r


@mcp.tool()
def bg_press(window: str, ref: str | None = None, name: str | None = None, agent: str | None = None) -> dict:
    """BACKGROUND mode: press a button, link, checkbox, tab or menu item in a window that is not in
    front (UI Automation Invoke/Toggle/Select), without the pointer or focus. Target by ref or name."""
    r = ghost.press(window, ref=ref, name=name)
    _glance(r, agent, "pressed " + (r.get("pressed", {}).get("name") or "a button")); return r


@mcp.tool()
def bg_click(window: str, x: int | None = None, y: int | None = None, ref: str | None = None,
             name: str | None = None, double: bool = False, agent: str | None = None) -> dict:
    """BACKGROUND mode: left-click inside a window that is NOT in front, with posted mouse messages: the
    user's real pointer, keyboard and front window never move. Target: ref/name from bg_find (clicks its
    center) or screen x,y in screen_shot pixels. Use it for web pages (Edge, Chrome, Electron apps) and
    classic Win32 windows when bg_press can't (no button pattern, a spot on a page, a canvas). Not for
    browser tabs/toolbar or WinUI apps (use bg_press there). Refused in the window the user is in."""
    r = ghost.click(window, x=x, y=y, ref=ref, name=name, double=double)
    _glance(r, agent, "clicking in the background"); return r


@mcp.tool()
def bg_drag(window: str, x: int, y: int, to_x: int, to_y: int, agent: str | None = None) -> dict:
    """BACKGROUND mode: press at x,y, move to to_x,to_y, release (select a span on a page, move a slider)
    with posted messages, never the real pointer. To select known text, bg_select is more reliable."""
    r = ghost.drag(window, x, y, to_x, to_y)
    _glance(r, agent, "selecting in the background"); return r


@mcp.tool()
def bg_scroll(window: str, clicks: int = -3, x: int | None = None, y: int | None = None,
              ref: str | None = None, name: str | None = None) -> dict:
    """BACKGROUND mode: scroll a window that is not in front (clicks < 0 = down). At x,y or an element."""
    return ghost.scroll(window, x=x, y=y, clicks=clicks, ref=ref, name=name)


@mcp.tool()
def bg_select(window: str, text: str, ref: str | None = None, name: str | None = None) -> dict:
    """BACKGROUND mode: select the first match of `text` in a field or web page (UI Automation), no pointer."""
    return ghost.select_text(window, text, ref=ref, name=name)


@mcp.tool()
def bg_read(window: str, ref: str | None = None, name: str | None = None) -> dict:
    """BACKGROUND mode: read the text of a field (default: the window's main text area)."""
    return ghost.read(window, ref=ref, name=name)


@mcp.tool()
def bg_key(window: str, keys: str, ref: str | None = None, name: str | None = None) -> dict:
    """BACKGROUND mode: send keys like "enter", "tab", "backspace backspace", "end" to a field
    (window messages; works for classic Win32/RichEdit fields such as Notepad, not most web apps -
    there, press the Send/OK button with bg_press instead)."""
    return ghost.key(window, keys, ref=ref, name=name)


@mcp.tool()
def bg_open(command: str, monitor: str | None = None) -> dict:
    """BACKGROUND mode: start an app for background work, e.g. "notepad" or "calc". If it jumps to the
    front, focus goes straight back to the user; the window stays visible behind (optionally on `monitor`:
    "left", "right", "primary" or a number). Returns its hwnd: pass window="<hwnd>" to the bg_ tools."""
    return ghost.open_app(command, monitor=monitor or WORK_MONITOR)


CAPTURE_DIR = os.environ.get("CLAUDE_CURSOR_CAPTURES") or os.path.join(os.path.expanduser("~"), "Pictures", "Claude Captures")


def _capture(window=None, screen=None, label=None, agent=None):
    from PIL import ImageGrab
    if window:
        r = call("windows")
        hit = next((wi for wi in r.get("windows", []) if (str(window) == str(wi["hwnd"]) or str(window).lower() in wi["title"].lower()) and wi["title"] != "Claude Cursor"), None)
        if not hit: raise ValueError("no visible window with that title")
        box = (hit["x"], hit["y"], hit["x"] + hit["w"], hit["y"] + hit["h"])
    elif screen:
        s_ = call("screens")["screens"][int(screen) - 1]; box = (s_["x"], s_["y"], s_["x"] + s_["w"], s_["y"] + s_["h"])
    else:
        ss = call("screens")["screens"]
        box = (min(s_["x"] for s_ in ss), min(s_["y"] for s_ in ss), max(s_["x"] + s_["w"] for s_ in ss), max(s_["y"] + s_["h"] for s_ in ss))
    img = ImageGrab.grab(bbox=box, all_screens=True)
    os.makedirs(CAPTURE_DIR, exist_ok=True)
    safe = "".join(ch if ch.isalnum() or ch in " -_" else "_" for ch in (label or agent or AGENT))[:40].strip() or "capture"
    path = os.path.join(CAPTURE_DIR, f"{time.strftime('%Y-%m-%d %H-%M-%S')} {safe}.png")
    img.save(path)
    return path, img


@mcp.tool()
def capture(window: str | None = None, screen: int | None = None, label: str | None = None, agent: str | None = None):
    """Save a screenshot to show the person (a window by title or hwnd, a monitor, or everything) into
    their "Pictures/Claude Captures" folder. Returns the file path and the picture."""
    path, img = _capture(window, screen, label, agent or AGENT)
    sc = min(1.0, 1568 / max(img.size))
    if sc < 1: img = img.resize((int(img.width * sc), int(img.height * sc)))
    buf = io.BytesIO(); img.convert("RGB").save(buf, "JPEG", quality=72)
    return [f"Saved {path}", Image(data=buf.getvalue(), format="jpeg")]


@mcp.tool()
def bring_up(window: str, text: str | None = None, monitor: str | None = None, capture_it: bool = False,
             agent: str | None = None) -> dict:
    """When background work is ready: bring that window up to the user - restore, move to a monitor
    ("same", "left", "right", "primary" or a number; default from the user's setting), maximize, put it
    in front and point this cursor at it with an optional speech bubble. Only call this when the user
    should look now; it takes focus. capture_it=True also saves a screenshot of it (see capture)."""
    r = call("bringup", agent, title=window, text=text, monitor=monitor or BRINGUP_MONITOR)
    if capture_it and r.get("ok"):
        time.sleep(0.6)
        r["capture"] = _capture(str(r["window"]["hwnd"]), None, text or window, agent or AGENT)[0]
    return r


if __name__ == "__main__":
    mcp.run()
