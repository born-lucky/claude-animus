"""Background ("ghost") control: type, press and read inside a window WITHOUT the keyboard,
the real pointer or focus. The person keeps typing in whatever app they like while any number
of agents work in other windows at the same time. Uses UI Automation (ValuePattern, InvokePattern,
TogglePattern, ...) and, for classic Win32/RichEdit controls, window messages (WM_CHAR).

What works: classic Win32 apps and dialogs, WinForms, WPF, WinUI/UWP (Notepad, Calculator, Settings),
Office, and Chromium/Electron apps (Edge, Chrome, the Claude app, VS Code, Discord...).
What can't: games and apps that draw their own UI with no accessibility (Unity, Unreal, most
canvas/WebGL apps, terminals for typing).

Chromium/Electron fields (how="chromium", picked by how="auto"): they have no window handle of their
own, and UI Automation SetValue on them makes Chromium ACTIVATE its window (it steals the person's
focus: seen on Edge), so it is never used automatically. Instead the top-level window is sent a fake
WM_ACTIVATE (Chromium then believes it is active; the real foreground window and the person's
keyboard do not change), the field gets DOM focus from a posted mouse click if it doesn't have it,
the text is posted as WM_CHAR to the top-level window, and a fake deactivate follows. The page sees
trusted keypress/beforeinput/input events, like real typing (React and rich editors accept them).
Limits: the window must not be minimized and its page must be showing (a fully covered or hidden
page drops input); modifier keys are read from the window thread's key state, which follows the real
keyboard, so the code waits for the person to let go of Ctrl/Alt/Win/Shift before posting (and gives
up if they don't), and reads the field back afterwards (ok=false if the text didn't arrive whole).
Line breaks in the text are typed as Shift+Enter (a soft break; a plain Enter would send in chat
boxes and is never posted by type_text): see _mod_key. That works only in multi-line fields and
only while the person is not working in that same app; otherwise the text is refused. replace=True
clears with Ctrl+A, Backspace the same way (falling back to End + Backspaces)."""
import ctypes, ctypes.wintypes as wt, re, threading, time, subprocess
import uiautomation as auto

user32 = ctypes.windll.user32
user32.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.SendMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.SendMessageW.restype = ctypes.c_ssize_t
user32.SendMessageTimeoutW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM, wt.UINT, wt.UINT, ctypes.c_void_p]
user32.GetAncestor.restype = wt.HWND; user32.GetAncestor.argtypes = [wt.HWND, wt.UINT]
user32.GetForegroundWindow.restype = wt.HWND
user32.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.c_void_p]; user32.GetWindowThreadProcessId.restype = wt.DWORD
user32.AttachThreadInput.argtypes = [wt.DWORD, wt.DWORD, wt.BOOL]
user32.GetKeyState.restype = ctypes.c_short; user32.GetAsyncKeyState.restype = ctypes.c_short
kernel32 = ctypes.windll.kernel32
user32.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p; user32.SetThreadDpiAwarenessContext.argtypes = [ctypes.c_void_p]
_ENUM = ctypes.WINFUNCTYPE(ctypes.c_bool, wt.HWND, wt.LPARAM)
_rlock = threading.Lock()         # UIA calls from one process are serialized; separate agents are separate processes

class _Lock:
    """Serialize UIA use in this process and set up COM for the calling thread."""
    def __enter__(self):
        _rlock.acquire(); self.init = auto.UIAutomationInitializerInThread(); self.init.__enter__()
    def __exit__(self, *a):
        try: self.init.__exit__(*a)
        finally: _rlock.release()
_lock = _Lock()
_cache = {}                       # ref -> control, per process (each chat/agent has its own MCP process)
_next = [1]

PATS = [(auto.PatternId.ValuePattern, "value"), (auto.PatternId.InvokePattern, "invoke"),
        (auto.PatternId.TogglePattern, "toggle"), (auto.PatternId.SelectionItemPattern, "select"),
        (auto.PatternId.ExpandCollapsePattern, "expand"), (auto.PatternId.TextPattern, "text")]
INTERESTING = {"EditControl", "DocumentControl", "ButtonControl", "CheckBoxControl", "RadioButtonControl",
               "ComboBoxControl", "ListItemControl", "MenuItemControl", "TabItemControl", "HyperlinkControl",
               "SplitButtonControl", "TreeItemControl", "TextControl"}


def _init():
    auto.uiautomation.SetGlobalSearchTimeout(2)


def _wtext(h, cls=False):
    h = int(getattr(h, "value", h) or 0)            # accept an int or an HWND object
    b = ctypes.create_unicode_buffer(512)
    # InternalGetWindowText never sends a message, so a hung window can't block us (GetWindowText can).
    (user32.GetClassNameW if cls else user32.InternalGetWindowText)(ctypes.c_void_p(h), b, 512); return b.value


def _window(title):
    """Top-level window whose title contains `title` (case-insensitive), or its handle (hwnd number). Uses EnumWindows: walking the
    desktop's UI Automation children can take a minute when many windows are open."""
    if isinstance(title, int) or str(title).isdigit():                         # a window handle works too
        if not user32.IsWindow(wt.HWND(int(title))): raise ValueError(f"no window with handle {title}")
        return auto.ControlFromHandle(int(title))
    t = str(title).lower(); hits = []
    def cb(h, l):
        if user32.IsWindowVisible(h):
            n = _wtext(h)
            if n and n != "Claude Cursor" and t in n.lower(): hits.append(h)
        return True
    user32.EnumWindows(_ENUM(cb), 0)
    if not hits: raise ValueError(f"no window whose title contains '{title}'")
    def real(h):                                   # skip zero-size helper windows that share the title (seen with Edge)
        r = wt.RECT(); user32.GetWindowRect(h, ctypes.byref(r))
        return (r.right - r.left) > 40 and (r.bottom - r.top) > 40
    return auto.ControlFromHandle(next((h for h in hits if real(h)), hits[0]))


# ---- Chromium / Electron -------------------------------------------------------------------------
def _top_hwnd(c):
    """Top-level window handle that holds control c."""
    x = c; parked = 0
    for _ in range(80):
        try: h = x.NativeWindowHandle
        except Exception: h = 0
        if h:
            r = int(user32.GetAncestor(wt.HWND(h), 2) or h)      # GA_ROOT
            if user32.IsWindowVisible(wt.HWND(r)): return r
            parked = parked or r     # Chromium parks the page of a hidden/covered window under an invisible helper window
        x = x.GetParentControl()
        if x is None: break
    if parked: raise ValueError("that page isn't showing right now (its window is covered, minimized or the tab is in the back): "
                                "Chromium takes no background input then. Show the window without focus (bring_up to another monitor) and retry")
    return 0


def _is_chromium(c):
    """A web field drawn by Chromium (Edge, Chrome, Electron apps): no window handle of its own."""
    try:
        if c.NativeWindowHandle: return False
        if (c.FrameworkId or "").lower() == "chrome": return True
        return _wtext(_top_hwnd(c), cls=True).startswith("Chrome_WidgetWin")
    except Exception: return False


def _render_hwnds(top):
    out = []
    def cb(h, l):
        if _wtext(h, cls=True) == "Chrome_RenderWidgetHostHWND" and user32.IsWindowVisible(h): out.append(h)
        return True
    user32.EnumChildWindows(wt.HWND(top), _ENUM(cb), 0); return out


def _send(h, msg, w=0, l=0):
    user32.SendMessageTimeoutW(wt.HWND(h), msg, w, l, 0x0002, 2000, None)     # SMTO_ABORTIFHUNG


class _FakeActive:
    """Make a Chromium top-level window believe it is active (so it handles posted keys and clicks)
    without touching the real foreground window or the person's keyboard focus. Only safe while the
    page is showing: on a hidden/fully covered window Chromium answered the fake activate by really
    coming to the front (seen on Edge), so callers check _render_hwnds first, and if the window does
    come to the front anyway, focus is handed straight back and the call fails."""
    def __init__(self, top): self.top = top; self.did = False
    def __enter__(self):
        if user32.IsIconic(wt.HWND(self.top)):
            raise ValueError("that window is minimized: Chromium pages take no input while minimized. Show it without focus first (bringup)")
        if not _render_hwnds(self.top):
            raise ValueError("the page isn't showing (window hidden or fully covered by other windows): background typing into Chromium needs part of it visible")
        prev = user32.GetForegroundWindow()
        if prev != self.top:
            _send(self.top, 0x0006, 1); self.did = True                        # WM_ACTIVATE, WA_ACTIVE
            end = time.time() + 0.12
            while time.time() < end:
                if user32.GetForegroundWindow() == self.top:                    # it really took the front: undo
                    _send(self.top, 0x0006, 0)
                    user32.keybd_event(0xE8, 0, 0, 0); user32.keybd_event(0xE8, 0, 2, 0)   # unassigned key, so we may set foreground
                    user32.SetForegroundWindow(wt.HWND(prev)); self.did = False
                    raise ValueError("the window came to the front instead of staying in the background; focus was handed back, nothing was typed")
                time.sleep(0.01)
        return self
    def __exit__(self, *a):
        if self.did and user32.GetForegroundWindow() != self.top: _send(self.top, 0x0006, 0)   # WA_INACTIVE


def _mods_up(shift=False, timeout=6.0):
    """Wait until the person isn't holding Ctrl/Alt/Win (and Shift, for keys): Chromium reads modifier
    state from the real keyboard, so a posted 'a' while they hold Ctrl would be Ctrl+A (seen: text
    silently not inserted). Gives up with an error rather than post into a held modifier."""
    vks = [0x11, 0x12, 0x5B, 0x5C] + ([0x10] if shift else [])
    if not _wait(lambda: not any(user32.GetAsyncKeyState(v) & 0x8000 for v in vks), timeout):
        raise ValueError("the person is holding Ctrl/Alt/Win/Shift (push-to-talk?): nothing more was typed, try again")


def _post_key(top, vk):
    _mods_up(shift=True)
    sc = user32.MapVirtualKeyW(vk, 0); l = 1 | (sc << 16)
    if vk in (0x2E, 0x25, 0x27, 0x26, 0x28, 0x24, 0x23): l |= 1 << 24          # extended keys
    user32.PostMessageW(top, 0x0100, vk, l); user32.PostMessageW(top, 0x0101, vk, l | 0xC0000000)


def _alive(top, ms=400):
    """True if the window's thread answers a message within ms (it is pumping, so posted keys get handled now)."""
    r = ctypes.c_size_t()
    return bool(user32.SendMessageTimeoutW(wt.HWND(top), 0, 0, 0, 0x0002, ms, ctypes.byref(r)))    # WM_NULL


def _multiline(c):
    """Chromium reports textarea / multi-line contenteditable (chat composers) as multiline=true."""
    try: return "multiline=true" in (c.AriaProperties or "").lower()
    except Exception: return False


class _Stuck(ValueError): pass


def _mod_key(top, c, vk, mod, done=None):
    """Post key vk while the TARGET window's thread (and only it) sees a modifier as down. mod is 0x10
    (Shift) or 0x11 (Ctrl). Chromium reads modifiers with GetKeyState, i.e. from its own thread's
    key-state table. We attach our thread's input to that thread (AttachThreadInput: nothing visible
    happens, foreground and focus stay where they are), set the modifier down in the shared table
    (SetKeyboardState: no real key event, the person's keyboard and every other app are untouched), post
    the key, wait until it has been handled (done() turns true, or the window answered twice), put the
    modifier back up and detach. The page gets a trusted keydown with shiftKey/ctrlKey=true (seen on
    Edge and the Claude app; a posted WM_KEYDOWN VK_SHIFT, WM_CHAR 10/13 and WM_UNICHAR do not work).
    Refuses rather than risk the bare key (a plain Enter sends in chat boxes): if the person is working
    in that same app (shared thread: we would be holding the modifier on their typing), if they hold a
    modifier, or if the window isn't answering. Call inside _FakeActive. Returns done() (True without one)."""
    tid = user32.GetWindowThreadProcessId(wt.HWND(top), None); me = kernel32.GetCurrentThreadId()
    if not tid or tid == me: raise ValueError("can't find that window's thread")
    fg = user32.GetForegroundWindow()
    if fg and user32.GetWindowThreadProcessId(wt.HWND(fg), None) == tid:
        raise ValueError("the person is working in that app right now: a background Shift/Ctrl key there isn't safe. It was not typed")
    _mods_up(shift=True)
    if not _alive(top): raise ValueError("that window isn't answering: the key was not typed")
    side = {0x10: 0xA0, 0x11: 0xA2}[mod]; allmods = (0x10, 0x11, 0x12, 0x5B, 0x5C)
    user32.GetKeyState(mod)                                                     # gives this thread a message queue
    if not user32.AttachThreadInput(me, tid, True): raise ValueError("couldn't attach to that window's input: the key was not typed")
    held = False; sure = True
    try:
        ks = (ctypes.c_ubyte * 256)()
        if not user32.GetKeyboardState(ks): raise ValueError("couldn't read that window's key state: the key was not typed")
        ks[mod] |= 0x80; ks[side] |= 0x80
        held = bool(user32.SetKeyboardState(ks))
        # last look before posting: the modifier is down for the target, no other one is, and the person holds
        # nothing (so the real keyboard can't flip it back up in the few ms until the key is handled)
        if not held or not (user32.GetKeyState(mod) & 0x8000) \
                or any(user32.GetKeyState(v) & 0x8000 for v in allmods if v != mod) \
                or any(user32.GetAsyncKeyState(v) & 0x8000 for v in allmods):
            raise ValueError("couldn't hold the modifier for that window alone (or the person pressed one): the key was not typed")
        sc = user32.MapVirtualKeyW(vk, 0); l = 1 | (sc << 16)
        if vk in (0x2E, 0x25, 0x27, 0x26, 0x28, 0x24, 0x23): l |= 1 << 24      # extended keys
        user32.PostMessageW(top, 0x0100, vk, l); user32.PostMessageW(top, 0x0101, vk, l | 0xC0000000)
        ok = _wait(done, 2.0) if done else False
        if not ok:
            # Not seen: keep the modifier held until the window has surely handled the key (it answers twice, a
            # moment apart). If it hangs, the modifier stays down in that window rather than letting a late bare key through.
            end = time.time() + 10; sure = False
            while time.time() < end and not sure:
                if _alive(top, 1000):
                    time.sleep(0.3); sure = _alive(top, 1000)
            ok = bool(done()) if done else True
        return ok
    finally:
        if held and sure:
            ks = (ctypes.c_ubyte * 256)()
            if user32.GetKeyboardState(ks) and not (user32.GetAsyncKeyState(mod) & 0x8000):
                for v in (mod, side, side + 1): ks[v] &= 0x7F
                user32.SetKeyboardState(ks)
        user32.AttachThreadInput(me, tid, False)
        if not sure:
            raise _Stuck("that window stopped answering right after the key was posted. The modifier was left held for THAT window "
                             "only (so a pending Enter can't send); it clears when the person presses it there. Nothing more was typed")


def _shift_enter(top, c):
    """Soft line break (Shift+Enter, never a plain Enter). True once the field's text changed."""
    before = _value(c)
    return _mod_key(top, c, 0x0D, 0x10, lambda: _value(c) != before)


def _lines_in(value, lines):
    """The typed lines are in the field, in order, each on its own line."""
    want = [re.escape(x) for x in lines if x]
    if not want: return True
    return re.search(r"[ \t]*[\n\u2028][\s\u200b\ufeff]*".join(want), value.replace("\r", "")) is not None


def _post_chars(top, text):
    raw = text.encode("utf-16-le")
    for k in range(0, len(raw), 2):
        if k % 32 == 0: _mods_up(); time.sleep(0.01 if k else 0)
        user32.PostMessageW(top, 0x0102, int.from_bytes(raw[k:k+2], "little"), 1)


def _wait(fn, timeout=2.0):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.05)
    return False


def _dom_focus(top, c):
    """Give the field DOM focus with a posted mouse click (no pointer, no foreground change). Call inside _FakeActive."""
    if c.HasKeyboardFocus: return
    old = user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))             # physical pixels for this thread
    try:
        r = c.BoundingRectangle
        if r.width() <= 0 or r.height() <= 0: raise ValueError("the field has no visible box (scrolled away or hidden)")
        x = r.right - min(24, r.width() // 2); y = r.bottom - min(20, r.height() // 2)  # near the end of the text, clear of a resize grip
        hit = None
        for h in _render_hwnds(top):
            wr = wt.RECT(); user32.GetWindowRect(wt.HWND(h), ctypes.byref(wr))
            if wr.left <= x < wr.right and wr.top <= y < wr.bottom: hit = h; break
        if hit is None: raise ValueError("the page isn't showing (window hidden or fully covered): Chromium drops background input then")
        p = wt.POINT(x, y); user32.ScreenToClient(wt.HWND(hit), ctypes.byref(p))
    finally:
        if old: user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(old))
    l = ((p.y & 0xffff) << 16) | (p.x & 0xffff)
    user32.PostMessageW(hit, 0x0200, 0, l); user32.PostMessageW(hit, 0x0201, 1, l); user32.PostMessageW(hit, 0x0202, 0, l)
    if not _wait(lambda: c.HasKeyboardFocus, 1.5):
        raise ValueError("couldn't give the field focus in the background (something may cover it)")
    _post_key(top, 0x23); time.sleep(0.05)                                      # End: caret to the end of the line


def _chromium_type(c, text, replace=False, newline="soft"):
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    top = _top_hwnd(c)
    if not top: raise ValueError("can't find the window of that field")
    if len(lines) > 1:
        if newline != "soft":
            raise ValueError("text has line breaks: in web chat boxes Enter sends. Use newline='soft' (Shift+Enter between lines), or type the lines separately and use key 'enter' on purpose")
        if not _multiline(c):
            raise ValueError("text has line breaks but this is a one-line field (Enter there, even with Shift, can submit the form): type one line")
        fg = user32.GetForegroundWindow()
        if fg and user32.GetWindowThreadProcessId(wt.HWND(fg), None) == user32.GetWindowThreadProcessId(wt.HWND(top), None):
            raise ValueError("text has line breaks and the person is working in that app right now: a background Shift+Enter there isn't safe. Nothing was typed; try when they are in another app, or type one line")
    if replace and user32.GetForegroundWindow() == top and _value(c).strip("\n"):
        # seen: the person came back and started a message in the very box under test; a replace wiped their words
        raise ValueError("the person is in that window right now and the field has text: not clearing a field they may be typing in. Try when they are in another app")
    before = _value(c)
    with _FakeActive(top):
        _dom_focus(top, c)
        if replace:
            if _value(c).strip("\n"):
                try:                                                            # Ctrl+A, Backspace: clears many lines at once
                    _mod_key(top, c, 0x41, 0x11); _post_key(top, 0x08); _wait(lambda: not _value(c).strip("\n"), 1.5)
                except _Stuck: raise
                except ValueError: pass                                         # not possible now: backspace the line instead
            for _ in range(4):
                n = len(_value(c).strip("\n"))
                if not n: break
                _post_key(top, 0x23)
                for i in range(n + 2):
                    _post_key(top, 0x08)
                    if i % 20 == 19: time.sleep(0.01)
                _wait(lambda: not _value(c).strip("\n"), 1.5)
            if _value(c).strip("\n"): raise ValueError("couldn't clear the field in the background; left: " + _value(c)[:80])
            before = ""
        for i, line in enumerate(lines):
            if i:
                if line0 := lines[i - 1]: _wait(lambda: line0 in _value(c), 2.0 + len(line0) * 0.01)   # the line landed before the break
                if not _shift_enter(top, c):
                    raise ValueError("posted Shift+Enter but the field didn't show a line break: stopped there (read the field back)")
            if line: _post_chars(top, line)
        if len(lines) > 1:
            ok = _wait(lambda: _lines_in(_value(c), lines) and _value(c) != before, 2.0 + len(text) * 0.01)
        else:
            ok = True if not text else _wait(lambda: text in _value(c) and _value(c) != before, 2.0 + len(text) * 0.01)
    return ok


def _chromium_keys(c, vks):
    top = _top_hwnd(c)
    with _FakeActive(top):
        _dom_focus(top, c)
        for vk in vks: _post_key(top, vk); time.sleep(0.03)
        time.sleep(0.25)


def _pats(c):
    out = []
    for pid, nm in PATS:
        try:
            if c.GetPattern(pid): out.append(nm)
        except Exception: pass
    return out


def _desc(c, ref=None):
    r = c.BoundingRectangle
    d = {"type": c.ControlTypeName.replace("Control", ""), "name": (c.Name or "")[:80],
         "id": c.AutomationId or "", "actions": _pats(c),
         "x": r.left, "y": r.top, "w": r.width(), "h": r.height()}
    if ref: d["ref"] = ref
    return d


def _remember(c):
    ref = f"e{_next[0]}"; _next[0] += 1; _cache[ref] = c; return ref


def find(window, name=None, type=None, id=None, limit=80, depth=50):
    """Elements in a window you can act on. Filters match part of the name, the type (Edit, Button...)
    or the automation id. Each result has a ref for type/press/read."""
    with _lock:
        _init(); w = _window(window); out = []
        for c, _ in auto.WalkControl(w, maxDepth=depth):
            try:
                ct = c.ControlTypeName
                if ct not in INTERESTING and not ((name or type) and (c.Name or type)): continue   # named spots (divs, images) when asked
                if type and type.lower() not in ct.lower(): continue
                if name and name.lower() not in (c.Name or "").lower(): continue
                if id and id != c.AutomationId: continue
                if c.IsOffscreen and ct not in ("EditControl", "DocumentControl"): continue
                out.append(_desc(c, _remember(c)))
                if len(out) >= limit: break
            except Exception: pass
        return {"ok": True, "window": w.Name, "elements": out}


def _target(window, ref=None, name=None, id=None, want=("EditControl", "DocumentControl")):
    if ref:
        c = _cache.get(ref)
        if c is None: raise ValueError(f"unknown ref {ref}: call find again")
        return c
    w = _window(window)
    text_kind = set(want) <= {"EditControl", "DocumentControl"}
    best = exact = None
    for c, _ in auto.WalkControl(w, maxDepth=50):
        try:
            if c.ControlTypeName not in want: continue
            nm = (c.Name or "").lower()
            if name and name.lower() not in nm: continue
            if id and id != c.AutomationId: continue
            if text_kind and not (c.GetPattern(auto.PatternId.ValuePattern) or c.NativeWindowHandle): continue
            if text_kind and c.HasKeyboardFocus: return c
            if name and nm == name.lower() and exact is None: exact = c
            best = best or c
        except Exception: pass
    c = exact or best
    if c is None:
        raise ValueError(("no text field found" if text_kind else "nothing with that name found") + ": use find to pick one by ref")
    return c


def _value(c):
    try:
        vp = c.GetPattern(auto.PatternId.ValuePattern)
        if vp: return vp.Value
    except Exception: pass
    try:
        tp = c.GetPattern(auto.PatternId.TextPattern)
        if tp: return tp.DocumentRange.GetText(-1)
    except Exception: pass
    return c.Name or ""


# ---- never touch the person's own words ----------------------------------------------------------
_mine = {}   # field runtime id -> the text the field held right after OUR last typing in it
_opened = set()   # windows this agent opened itself with bg_open (their contents are the agent's to edit)


def _fid(c):
    try: return tuple(c.GetRuntimeId())
    except Exception: return (id(c),)


def _note_mine(c, res):
    try: _mine[_fid(c)] = _value(c)
    except Exception: pass
    return res


def _guard_people_text(c, replace, others_text):
    """Seen Dec 17: the person started a message in the very chat box under test, the agent's text landed
    after their words and a 'replace' then wiped them. So: never type into the window the person is using,
    and never replace or add to text that an agent didn't put there, unless others_text=True on purpose."""
    top = _top_hwnd(c)
    if top and user32.GetForegroundWindow() == top:
        raise ValueError("refused: the person is using that window right now. Use another window, or wait until they leave it")
    cur = (_value(c) or "").strip("\n\r \u200b")
    if cur and not others_text and int(top or 0) not in _opened and _mine.get(_fid(c), "").strip("\n\r \u200b") != cur:
        raise ValueError("refused: that box already has text an agent didn't type (maybe the person's draft). "
                         "Pick an empty box, or pass others_text=True only if the person asked you to edit that text")


def type_text(window, text, ref=None, name=None, id=None, replace=False, how="auto", force=False, newline="soft",
              others_text=False):
    """Type into a field in the background. how: "auto" (Chromium/Electron web fields: "chromium";
    native fields with a writable ValuePattern: "set"; else "messages"), "messages" (WM_CHAR to the field's own
    window, like real typing), "chromium" (fake-activate + posted keys, see the top of this file),
    "set" (UI Automation SetValue; append = old text + new. On Chromium fields this ACTIVATES the
    window and steals focus, so it needs force=True there).
    newline: what to do with line breaks in text for Chromium/Electron fields. "soft" (default): type each
    line and put Shift+Enter between lines (a soft break: never a plain Enter, so a chat box doesn't send);
    refused in one-line fields and while the person is working in that same app. "refuse": error out on
    any line break (the old behaviour). Native fields are not affected by this option."""
    if newline not in ("soft", "refuse"): raise ValueError("newline must be 'soft' or 'refuse'")
    with _lock:
        _init(); c = _target(window, ref, name, id)
        h = c.NativeWindowHandle; web = _is_chromium(c)
        _guard_people_text(c, replace, others_text)
        if how == "auto":
            # UI Automation SetValue is the most reliable for native fields (posted WM_CHAR got reordered by
            # Win11 Notepad's editor); it appends at the end. Window messages are the fallback.
            if web: how = "chromium"
            else:
                vp = c.GetPattern(auto.PatternId.ValuePattern)
                how = "set" if (vp and not vp.IsReadOnly) else "messages"
        if how == "chromium":
            if not web: raise ValueError("this isn't a Chromium/Electron web field; use how='messages' or 'set'")
            ok = _chromium_type(c, text, replace, newline); method = "chromium fake-activate + posted keys"
            return _note_mine(c, {"ok": ok, "method": method, "field": _desc(c), "now": _value(c)[-200:],
                    **({} if ok else {"error": "typed, but the field's text didn't change as expected: read it back"})})
        if how == "messages":
            if not h: raise ValueError("this field has no window handle; use how='chromium' (web) or 'set'")
            if replace: user32.SendMessageW(h, 0x000C, 0, 0)      # WM_SETTEXT "" then type
            for ch in text.replace("\r\n", "\n"):
                if ch == "\n": user32.PostMessageW(h, 0x0102, 13, 0)
                else:
                    raw = ch.encode("utf-16-le")
                    for k in range(0, len(raw), 2): user32.PostMessageW(h, 0x0102, int.from_bytes(raw[k:k+2], "little"), 0)
                time.sleep(0.002)
            time.sleep(0.15); method = "window messages"
        elif how == "set":
            if web and not force:
                raise ValueError("SetValue on a Chromium field activates its window (steals the person's focus); use how='chromium', or force=true if that's fine")
            vp = c.GetPattern(auto.PatternId.ValuePattern)
            if not vp: raise ValueError("field has no ValuePattern and no window handle: background typing isn't possible here")
            if vp.IsReadOnly: raise ValueError("field is read-only")
            vp.SetValue(text if replace else (vp.Value or "") + text); method = "UI Automation SetValue"
        else: raise ValueError("how must be auto, messages, chromium or set")
        return _note_mine(c, {"ok": True, "method": method, "field": _desc(c), "now": _value(c)[-200:]})


_APPROVAL_WORDS = ("allow", "always allow", "approve", "yes, allow", "yes, and don't ask again", "run anyway",
                   "trust", "accept", "agree", "i agree", "pay", "buy", "place order", "confirm purchase", "delete forever")

def _guard_approval(c):
    """Agents may press ordinary buttons, but never approve their own permission prompts (in Claude
    apps or terminals) or accept/pay/permanently delete on the person's behalf: those stay the person's."""
    nm = (c.Name or "").strip().lower()
    try: proc = auto.ControlFromHandle(_top_hwnd(c) or 0).ProcessName.lower() if _top_hwnd(c) else ""
    except Exception: proc = ""
    if proc in ("claude", "claude.exe", "windowsterminal", "conhost", "consent") and any(nm.startswith(w) for w in ("allow", "always allow", "approve", "yes")):
        raise ValueError("refused: that is a Claude permission prompt. Only the person approves those (bring_up the window for them)")
    if any(nm == w or nm.startswith(w + " ") for w in _APPROVAL_WORDS) and proc not in ("notepad", "calculatorapp"):
        raise ValueError(f"refused: '{c.Name}' accepts, pays, approves or deletes for the person. bring_up the window and let them press it")


def press(window, ref=None, name=None, id=None):
    """Press a button/link/checkbox/tab/menu item in the background (no pointer, no focus)."""
    with _lock:
        _init()
        c = _target(window, ref, name, id, want=tuple(INTERESTING - {"EditControl", "DocumentControl", "TextControl"}))
        _guard_approval(c)
        if _is_chromium(c):
            # Seen Dec 17: UI Automation Invoke on an Edge page button brought the whole window to the front,
            # over the person's work. Web buttons get a posted click instead (no pointer, no foreground).
            top = _top_hwnd(c)
            if user32.GetForegroundWindow() == top:
                raise ValueError("refused: the person is using that window right now")
            with _Dpi():
                r = c.BoundingRectangle
                if r.width() <= 0 or r.height() <= 0: raise ValueError("that button has no visible box (scrolled away or hidden)")
                x, y = r.left + r.width() // 2, r.top + r.height() // 2
            _mods_up(shift=True)
            with _HandBack(top) as hb:
                with _FakeActive(top): _post_click(top, x, y)
            return {"ok": True, "pressed": _desc(c), "method": "posted click (web page)", **_hb_note(hb)}
        for pid, fn in [(auto.PatternId.InvokePattern, lambda p: p.Invoke()),
                        (auto.PatternId.TogglePattern, lambda p: p.Toggle()),
                        (auto.PatternId.SelectionItemPattern, lambda p: p.Select()),
                        (auto.PatternId.ExpandCollapsePattern, lambda p: p.Expand()),
                        (auto.PatternId.LegacyIAccessiblePattern, lambda p: p.DoDefaultAction())]:
            p = c.GetPattern(pid)
            if p:
                with _HandBack(_top_hwnd(c)) as hb: fn(p)
                return {"ok": True, "pressed": _desc(c), **_hb_note(hb)}
        raise ValueError("that element can't be pressed in the background")


def read(window, ref=None, name=None, id=None):
    """Read a field's text (or the main text area when nothing is named)."""
    with _lock:
        _init(); c = _target(window, ref, name, id, want=tuple(INTERESTING))
        return {"ok": True, "element": _desc(c), "text": _value(c)[:20000]}


def key(window, keys, ref=None, name=None, id=None):
    """Send Enter/Tab/Backspace/arrows to a field in the background. Win32/RichEdit fields: window messages
    to the field. Chromium/Electron web fields: fake-activate + posted keys (Enter in a chat box sends!)."""
    VK = {"enter": 0x0D, "tab": 0x09, "backspace": 0x08, "delete": 0x2E, "left": 0x25, "right": 0x27,
          "up": 0x26, "down": 0x28, "home": 0x24, "end": 0x23, "esc": 0x1B}
    with _lock:
        _init(); c = _target(window, ref, name, id); h = c.NativeWindowHandle
        if _is_chromium(c):
            vks = []
            for k in keys.lower().split():
                if k not in VK: raise ValueError(f"unsupported background key {k}")
                vks.append(VK[k])
            _chromium_keys(c, vks); return {"ok": True, "method": "chromium fake-activate + posted keys", "now": _value(c)[-200:]}
        if not h: raise ValueError("this field has no window handle: background keys aren't possible here; press a button instead")
        for k in keys.lower().split():
            vk = VK.get(k)
            if vk is None: raise ValueError(f"unsupported background key {k}")
            if vk in (0x0D, 0x09, 0x08): user32.PostMessageW(h, 0x0102, vk, 0)
            else: user32.PostMessageW(h, 0x0100, vk, 0); user32.PostMessageW(h, 0x0101, vk, 0xC0000000)
        return {"ok": True}


# ---- background clicking, selecting and scrolling (never the real pointer) -----------------------
class _Dpi:
    """Physical pixels for this thread (the same coordinates as screen_shot and the overlay)."""
    def __enter__(self): self.old = user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
    def __exit__(self, *a):
        if self.old: user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(self.old))


def _rect(h):
    r = wt.RECT(); user32.GetWindowRect(wt.HWND(h), ctypes.byref(r)); return r


def _child_at(top, x, y):
    """Deepest visible child window of `top` under screen point x,y, found by walking the window tree
    (WindowFromPoint can't be used: the point may be covered by the person's own window)."""
    h = int(top.value if hasattr(top, 'value') else top) or 0      # a plain int (int() of a ctypes HWND fails)
    user32.ChildWindowFromPointEx.restype = wt.HWND
    user32.ChildWindowFromPointEx.argtypes = [wt.HWND, wt.POINT, wt.UINT]
    with _Dpi():                                                  # x,y are physical px: map them DPI-aware
      for _ in range(30):
        p = wt.POINT(x, y); user32.ScreenToClient(wt.HWND(h), ctypes.byref(p))
        c = user32.ChildWindowFromPointEx(wt.HWND(h), p, 0x0001 | 0x0004)   # CWP_SKIPINVISIBLE | CWP_SKIPTRANSPARENT
        c = int(c.value if hasattr(c, 'value') else c or 0)
        if not c or c == h:                                       # a WS_EX_TRANSPARENT host panel (WebView2 hosts): look inside it too
            c = user32.ChildWindowFromPointEx(wt.HWND(h), p, 0x0001); c = int(c.value if hasattr(c, 'value') else c or 0)
        if not c or c == h: break
        h = c
    return h


def _click_spot(window, x=None, y=None, ref=None, name=None, id=None):
    """-> (top hwnd, x, y, element or None). x,y are screen pixels (as in screen_shot)."""
    c = None
    if ref or name or id:
        c = _target(window, ref, name, id, want=tuple(INTERESTING))
        top = _top_hwnd(c)
        with _Dpi():
            r = c.BoundingRectangle
            if r.width() <= 0 or r.height() <= 0: raise ValueError("that element has no visible box (scrolled away or hidden)")
            if x is None: x, y = r.left + r.width() // 2, r.top + r.height() // 2
    else:
        if x is None or y is None: raise ValueError("give a target: ref/name from bg_find, or screen x and y")
        top = int(_window(window).NativeWindowHandle)
        try:
            with _Dpi(): e = auto.ControlFromPoint(int(x), int(y))
            if e and _top_hwnd(e) == top: c = e
        except Exception: pass
    if not top: raise ValueError("can't find that window")
    with _Dpi(): wr = _rect(top)
    if not (wr.left <= x < wr.right and wr.top <= y < wr.bottom):
        raise ValueError(f"point {x},{y} is outside that window ({wr.left},{wr.top} to {wr.right},{wr.bottom})")
    return top, int(x), int(y), c


def _bg_checks(top, c, by_point):
    if user32.GetForegroundWindow() == top:
        raise ValueError("refused: the person is using that window right now. Background clicks are for windows they are not in")
    if user32.IsIconic(wt.HWND(top)): raise ValueError("that window is minimized: show it without focus first")
    proc = ""
    try: proc = (auto.ControlFromHandle(top).ProcessName or "").lower()
    except Exception: pass
    if by_point and c is None and proc in ("claude", "claude.exe", "windowsterminal", "conhost", "consent"):
        raise ValueError("refused: blind clicks by position in a Claude or terminal window could hit a permission prompt. Use a ref or name from bg_find")
    if c is not None: _guard_approval(c)


def _mouse_target(top, x, y):
    """(window to post to, its client point as lParam). Chromium: the page's render window under the point."""
    with _Dpi():
        hit = None
        if _wtext(top, cls=True).startswith("Chrome_WidgetWin"):
            for h in _render_hwnds(top):
                r = _rect(h)
                if r.left <= x < r.right and r.top <= y < r.bottom: hit = int(h or 0); break
            if hit is None: raise ValueError("that point isn't on the page (browser toolbar/tabs can't be clicked in the background), or the page isn't showing")
        else:
            hit = _child_at(top, x, y)
        p = wt.POINT(x, y); user32.ScreenToClient(wt.HWND(hit), ctypes.byref(p))
    return hit, ((p.y & 0xffff) << 16) | (p.x & 0xffff)


def _post_mouse(h, msgs):
    for m, w, l in msgs: user32.PostMessageW(wt.HWND(h), m, w, l); time.sleep(0.012)


class _HandBack:
    """Safety net for every background action: if the target window came to the front anyway, hand the
    front straight back to the window the person was in (and say so in the result)."""
    def __init__(self, top): self.top = int(top or 0); self.prev = user32.GetForegroundWindow(); self.stole = False
    def __enter__(self): return self
    def __exit__(self, *a):
        time.sleep(0.05)
        fg = user32.GetForegroundWindow()
        if self.top and self.prev and int(fg or 0) == self.top and int(self.prev) != self.top:
            self.stole = True
            user32.keybd_event(0xE8, 0, 0, 0); user32.keybd_event(0xE8, 0, 2, 0)
            user32.SetForegroundWindow(self.prev)


def _hb_note(hb):
    return {"foreground_unchanged": not hb.stole} if not hb.stole else {
        "foreground_unchanged": False, "warning": "the window jumped to the front; it was handed straight back to the person"}


def _post_click(top, x, y, double=False):
    h, l = _mouse_target(top, x, y)
    seq = [(0x0200, 0, l), (0x0201, 1, l), (0x0202, 0, l)]
    if double: seq += [(0x0203, 1, l), (0x0202, 0, l)]
    _post_mouse(h, seq); time.sleep(0.25); user32.PostMessageW(wt.HWND(h), 0x02A3, 0, 0)   # WM_MOUSELEAVE: drop hover


def click(window, x=None, y=None, ref=None, name=None, id=None, double=False):
    """Left-click in a window that is NOT in front, with posted mouse messages: the real pointer, the
    foreground window and the person's keyboard don't change. Target: ref/name from bg_find (its center)
    or screen x,y (screen_shot pixels). Works on web pages in Edge/Chrome/Electron and classic Win32 windows;
    browser tabs/toolbar and WinUI apps (new Notepad, Calculator) don't take posted clicks: use bg_press there.
    Right-click is not offered (context menus are real pop-ups over the person's screen)."""
    with _lock:
        _init()
        top, x, y, c = _click_spot(window, x, y, ref, name, id)
        _bg_checks(top, c, not (ref or name or id))
        _mods_up(shift=True)                                       # a held Ctrl would make it Ctrl+click (new tab)
        with _HandBack(top) as hb:
            if _wtext(top, cls=True).startswith("Chrome_WidgetWin"):
                with _FakeActive(top): _post_click(top, x, y, double)
            else: _post_click(top, x, y, double)
        return {"ok": True, "clicked": {"x": x, "y": y, **({"element": _desc(c)} if c is not None else {})},
                **_hb_note(hb), "x": x, "y": y, "w": 1, "h": 1}


def drag(window, x, y, to_x, to_y, steps=12):
    """Press at x,y, move to to_x,to_y and let go, all as posted messages (select text on a page, move a slider).
    For selecting known text, select_text is more reliable."""
    with _lock:
        _init()
        top, x, y, c = _click_spot(window, x, y)
        with _Dpi(): wr = _rect(top)
        if not (wr.left <= to_x < wr.right and wr.top <= to_y < wr.bottom): raise ValueError("the end point is outside that window")
        _bg_checks(top, c, True)
        _mods_up(shift=True)
        def go():
            h, l = _mouse_target(top, x, y)
            with _Dpi(): o = wt.POINT(0, 0); user32.ClientToScreen(wt.HWND(h), ctypes.byref(o))
            seq = [(0x0200, 0, l), (0x0201, 1, l)]
            for i in range(1, steps + 1):
                px = x + (to_x - x) * i // steps - o.x; py = y + (to_y - y) * i // steps - o.y
                seq.append((0x0200, 1, ((py & 0xffff) << 16) | (px & 0xffff)))
            seq.append((0x0202, 0, seq[-1][2])); _post_mouse(h, seq); time.sleep(0.2)
            user32.PostMessageW(wt.HWND(h), 0x02A3, 0, 0)
        with _HandBack(top) as hb:
            if _wtext(top, cls=True).startswith("Chrome_WidgetWin"):
                with _FakeActive(top): go()
            else: go()
        return {"ok": True, "from": [x, y], "to": [to_x, to_y], **_hb_note(hb), "x": to_x, "y": to_y, "w": 1, "h": 1}


def scroll(window, x=None, y=None, clicks=-3, ref=None, name=None):
    """Scroll in a background window: clicks < 0 scrolls down, > 0 up. Uses the element's ScrollPattern when
    there is one, else a posted mouse wheel at x,y (or the element's center)."""
    with _lock:
        _init()
        top, x, y, c = _click_spot(window, x, y, ref, name)
        if user32.GetForegroundWindow() == top: raise ValueError("refused: the person is using that window right now")
        x0 = None if _wtext(top, cls=True).startswith("Chrome_WidgetWin") else c   # web pages: wheel only (UIA can pull Edge to the front)
        for _ in range(8):                                          # the nearest scrollable container
            if x0 is None: break
            try:
                sp = x0.GetPattern(auto.PatternId.ScrollPattern)
                if sp and sp.VerticallyScrollable:
                    for _ in range(abs(int(clicks))): sp.Scroll(auto.ScrollAmount.NoAmount, auto.ScrollAmount.SmallIncrement if clicks < 0 else auto.ScrollAmount.SmallDecrement)
                    return {"ok": True, "method": "ScrollPattern", "percent": round(sp.VerticalScrollPercent, 1)}
            except Exception: pass
            x0 = x0.GetParentControl()
        def go():
            h, _ = _mouse_target(top, x, y)
            w = ((int(clicks) * 120) & 0xffff) << 16
            _post_mouse(h, [(0x020A, w, ((y & 0xffff) << 16) | (x & 0xffff))])   # WM_MOUSEWHEEL takes screen coordinates
        with _HandBack(top) as hb:
            if _wtext(top, cls=True).startswith("Chrome_WidgetWin"):
                with _FakeActive(top): go()
            else: go()
        return {"ok": True, "method": "posted wheel", **_hb_note(hb), "x": x, "y": y}


def select_text(window, text, ref=None, name=None, id=None):
    """Select the first match of `text` inside a field or page (UI Automation TextPattern), no pointer.
    Then bg_key or a copy can act on it."""
    with _lock:
        _init()
        if ref or name or id: c = _target(window, ref, name, id, want=("EditControl", "DocumentControl", "TextControl"))
        else:                                                       # the whole page/document
            c = next((d for d, _ in auto.WalkControl(_window(window), maxDepth=30)
                      if d.ControlTypeName == "DocumentControl" and d.GetPattern(auto.PatternId.TextPattern)), None)
            if c is None: raise ValueError("no page or document with text in that window: pass ref/name of the field")
        if user32.GetForegroundWindow() == _top_hwnd(c): raise ValueError("refused: the person is using that window right now")
        tp = c.GetPattern(auto.PatternId.TextPattern)
        if not tp: raise ValueError("that element has no text to select (no TextPattern)")
        r = tp.DocumentRange.FindText(text, False, False)
        if not r: raise ValueError("that text isn't there")
        with _HandBack(_top_hwnd(c)) as hb: r.Select()
        sel = ""
        try: sel = tp.GetSelection()[0].GetText(-1)
        except Exception: pass
        res = {"ok": sel == text or not sel, "selected": sel or text, "element": _desc(c), **_hb_note(hb)}
        if not res["ok"]:
            res["error"] = ("the selection landed on other text (web pages in Edge/Chrome report text offsets slightly off): "
                            "use bg_drag across the words instead, then check")
        return res


def windows():
    out = []
    def cb(h, l):
        if user32.IsWindowVisible(h):
            n = _wtext(h)
            if n and n != "Claude Cursor":
                pid = wt.DWORD(); user32.GetWindowThreadProcessId(wt.HWND(h), ctypes.byref(pid))
                out.append({"hwnd": h, "title": n, "class": _wtext(h, cls=True), "pid": pid.value, "minimized": bool(user32.IsIconic(wt.HWND(h)))})
        return True
    user32.EnumWindows(_ENUM(cb), 0)
    return {"ok": True, "windows": out}


def _top_windows():
    out = []
    def cb(h, l):
        if user32.IsWindowVisible(h) and _wtext(h): out.append(int(h or 0))
        return True
    user32.EnumWindows(_ENUM(cb), 0); return set(out)


def open_app(command, monitor=None, wait=5.0):
    """Start an app for background work WITHOUT keeping focus, so the person keeps typing.
    Many apps (Store apps like Notepad and Calculator) ignore 'start inactive' and jump to the front,
    so the new window is found, focus is handed straight back to where the person was, and the window
    is left visible but behind (on `monitor` if given: "left", "right", "primary" or a number). It is
    not minimized: minimized Store apps and Chromium pages take no input. Keys the person pressed in the
    split second the new window was in front may have landed there."""
    prev = user32.GetForegroundWindow(); before = _top_windows()
    si = subprocess.STARTUPINFO(); si.dwFlags |= subprocess.STARTF_USESHOWWINDOW; si.wShowWindow = 4   # SW_SHOWNOACTIVATE
    # No inherited pipes: inside an MCP stdio server the app would otherwise hold Claude's channel open.
    subprocess.Popen(command, startupinfo=si, shell=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, close_fds=True, creationflags=0x00000200)   # new process group
    import os, shlex
    try: words = [os.path.splitext(os.path.basename(a))[0].lower() for a in shlex.split(command, posix=False)[1:]]
    except Exception: words = []
    words = [w.strip('"') for w in words if len(w.strip('"')) >= 3]
    new = None; jumped = None; end = time.time() + wait
    while time.time() < end and not new:
        fg = user32.GetForegroundWindow()
        if fg and fg != prev and _wtext(fg) != "Claude Cursor":
            if int(fg) not in before: new = int(fg); break
            jumped = int(fg)                                                     # an existing window took it (e.g. a new tab)
            if words and any(w in _wtext(fg).lower() for w in words): new = jumped; break
        diff = [h for h in _top_windows() - before if _wtext(wt.HWND(h)) != "Claude Cursor"]
        if diff: new = diff[0]
        time.sleep(0.03)
    if user32.GetForegroundWindow() != prev and prev:                         # hand focus back at once
        user32.keybd_event(0xE8, 0, 0, 0); user32.keybd_event(0xE8, 0, 2, 0)
        user32.SetForegroundWindow(prev)
    if not new and words:                                                       # opened as a tab of a window that was already there
        def cb(h, l):
            nonlocal new
            if not new and user32.IsWindowVisible(h) and any(w in _wtext(h).lower() for w in words): new = int(h)
            return True
        user32.EnumWindows(_ENUM(cb), 0)
    new = new or jumped
    if not new: return {"ok": False, "error": "no new window appeared (the app may already have been open: use its existing window)"}
    h = wt.HWND(new)
    time.sleep(0.3)
    if user32.GetForegroundWindow() == h and prev:                             # some apps grab it twice
        user32.keybd_event(0xE8, 0, 0, 0); user32.keybd_event(0xE8, 0, 2, 0); user32.SetForegroundWindow(prev)
    if monitor:
        mons = []
        class MI(ctypes.Structure): _fields_ = [("cb", wt.DWORD), ("m", wt.RECT), ("w", wt.RECT), ("f", wt.DWORD)]
        MON = ctypes.WINFUNCTYPE(wt.BOOL, wt.HMONITOR, wt.HDC, ctypes.POINTER(wt.RECT), wt.LPARAM)
        def mcb(m, dc, r, l):
            mi = MI(); mi.cb = ctypes.sizeof(MI); user32.GetMonitorInfoW(m, ctypes.byref(mi)); mons.append((mi.w, bool(mi.f & 1))); return True
        user32.EnumDisplayMonitors(None, None, MON(mcb), 0)
        mon = str(monitor).lower(); t = None
        if mon == "left": t = min(mons, key=lambda m: m[0].left)[0]
        elif mon == "right": t = max(mons, key=lambda m: m[0].right)[0]
        elif mon == "primary": t = next((m[0] for m in mons if m[1]), mons[0][0])
        elif mon.isdigit() and 1 <= int(mon) <= len(mons): t = mons[int(mon) - 1][0]
        if t:
            user32.SetWindowPos(h, wt.HWND(1), t.left + 40, t.top + 40, min(1000, t.right - t.left - 80), min(800, t.bottom - t.top - 80), 0x0010)  # behind, no activate
    _opened.add(int(new))
    return {"ok": True, "hwnd": new, "title": _wtext(h), "focus_back": user32.GetForegroundWindow() == prev,
            "note": "use window=<hwnd> in the next calls (titles of new windows are often the same)"}
