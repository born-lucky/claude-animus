"""
Claude Cursor - Claude's own pointers on your desktop. Every agent (each Claude Code chat,
Claude app chat, subagent, or script) gets its own colored, named cursor, while you keep yours.

* Draws a Claude-orange arrow + spinning sparkle in a tiny click-through, always-on-top window.
* Claude controls it through a local HTTP port (127.0.0.1:47811, local machine only).
* Clicks: mode "real"  -> your pointer teleports to the spot for ~30 ms, clicks, and snaps back
          mode "post"  -> window messages only; your pointer never moves (works in classic Win32
                          apps like Notepad/Explorer, not in most browsers/games)
* Many cursors: pass "agent" with any action; each new name gets its own cursor and color.
  Real input is one at a time (there is one keyboard and one real pointer), so actions from
  different agents queue and run in turn; each cursor glides on its own.
* Idle cursors fade out after 90 s and come back on their next action.
* Safety: Ctrl+Alt+End pauses/resumes Claude Cursor instantly. While paused it refuses every action.
  While a full-screen game is in front, all cursors hide and every action is refused.
  "window" on type/key: only types if that window is in front.
"""
import ctypes, ctypes.wintypes as wt, json, math, queue, sys, threading, time, tkinter as tk
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 47811
W, H = 380, 150          # overlay window size
HX, HY = 26, 26          # hotspot (arrow tip) inside the window
KEY = "#00FF01"          # transparent key colour
ORANGE, INK, CREAM, GRAY = "#D97757", "#231713", "#FAF6F0", "#8A8580"

user32 = ctypes.WinDLL("user32", use_last_error=True)
try:
    user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # per-monitor v2: physical pixels
except Exception:
    try: ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception: pass

HWND = wt.HWND
user32.WindowFromPoint.argtypes = [wt.POINT]; user32.WindowFromPoint.restype = HWND
user32.GetAncestor.argtypes = [HWND, wt.UINT]; user32.GetAncestor.restype = HWND
user32.GetParent.argtypes = [HWND]; user32.GetParent.restype = HWND
user32.ScreenToClient.argtypes = [HWND, ctypes.POINTER(wt.POINT)]
user32.PostMessageW.argtypes = [HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.GetWindowThreadProcessId.argtypes = [HWND, ctypes.c_void_p]; user32.GetWindowThreadProcessId.restype = wt.DWORD
user32.GetGUIThreadInfo.argtypes = [wt.DWORD, ctypes.c_void_p]
user32.SetWindowPos.argtypes = [HWND, HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wt.UINT]
user32.GetWindowLongPtrW.argtypes = [HWND, ctypes.c_int]; user32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
user32.SetWindowLongPtrW.argtypes = [HWND, ctypes.c_int, ctypes.c_ssize_t]; user32.SetWindowLongPtrW.restype = ctypes.c_ssize_t
user32.ShowWindow.argtypes = [HWND, ctypes.c_int]
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]; user32.GetAsyncKeyState.restype = ctypes.c_short
user32.GetCursorPos.argtypes = [ctypes.POINTER(wt.POINT)]
user32.SetCursorPos.argtypes = [ctypes.c_int, ctypes.c_int]
user32.GetWindowTextW.argtypes = [HWND, wt.LPWSTR, ctypes.c_int]
user32.GetClassNameW.argtypes = [HWND, wt.LPWSTR, ctypes.c_int]
user32.SendInput.argtypes = [wt.UINT, ctypes.c_void_p, ctypes.c_int]


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", wt.LONG), ("dy", wt.LONG), ("mouseData", wt.DWORD), ("dwFlags", wt.DWORD),
                ("time", wt.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wt.WORD), ("wScan", wt.WORD), ("dwFlags", wt.DWORD), ("time", wt.DWORD),
                ("dwExtraInfo", ctypes.c_size_t)]

class _U(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT)]

class INPUT(ctypes.Structure):
    _fields_ = [("type", wt.DWORD), ("u", _U)]

class GUITHREADINFO(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("flags", wt.DWORD), ("hwndActive", HWND), ("hwndFocus", HWND),
                ("hwndCapture", HWND), ("hwndMenuOwner", HWND), ("hwndMoveSize", HWND),
                ("hwndCaret", HWND), ("rcCaret", wt.RECT)]


# ---------------------------------------------------------------- low-level input
def _send(inp):
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))

def send_mouse(flags, data=0):
    i = INPUT(type=0); i.u.mi = MOUSEINPUT(0, 0, data & 0xFFFFFFFF, flags, 0, 0); _send(i)

EXTENDED = {0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B}
def send_key(vk=0, up=False, scan=0, unicode=False):
    flags = (0x2 if up else 0) | (0x4 if unicode else 0) | (0x1 if vk in EXTENDED else 0)
    i = INPUT(type=1); i.u.ki = KEYBDINPUT(vk, scan, flags, 0, 0); _send(i)

MOUSE_FLAGS = {"left": (0x2, 0x4), "right": (0x8, 0x10), "middle": (0x20, 0x40)}
POST_MSGS = {"left": (0x201, 0x202, 0x203, 1), "right": (0x204, 0x205, 0x206, 2), "middle": (0x207, 0x208, 0x209, 0x10)}

def user_buttons_down():
    return any(user32.GetAsyncKeyState(k) & 0x8000 for k in (1, 2, 4))

class borrowed_pointer:
    """Teleport the real pointer, do something, put it back exactly where the user had it."""
    def __init__(self, x, y): self.x, self.y = x, y
    def __enter__(self):
        self.old = wt.POINT(); user32.GetCursorPos(ctypes.byref(self.old))
        user32.SetCursorPos(self.x, self.y); time.sleep(0.008)
    def __exit__(self, *a):
        time.sleep(0.01); user32.SetCursorPos(self.old.x, self.old.y)

def real_click(x, y, button, count):
    wait_user_keys_up(3.0)       # don't pull focus away in the middle of the person's typing
    d, u = MOUSE_FLAGS[button]
    with borrowed_pointer(x, y):
        for _ in range(count):
            send_mouse(d); send_mouse(u); time.sleep(0.012)

def post_click(h, x, y, button, count):
    pt = wt.POINT(x, y); user32.ScreenToClient(h, ctypes.byref(pt))
    lp = ((pt.y & 0xFFFF) << 16) | (pt.x & 0xFFFF)
    down, up, dbl, mk = POST_MSGS[button]
    user32.PostMessageW(h, 0x200, 0, lp)
    for i in range(count):
        user32.PostMessageW(h, dbl if i == 1 else down, mk, lp)
        user32.PostMessageW(h, up, 0, lp)

def real_scroll(x, y, amount):
    with borrowed_pointer(x, y):
        send_mouse(0x0800, int(amount) * 120)

def post_scroll(h, x, y, amount):
    wp = ((int(amount) * 120) & 0xFFFF) << 16
    user32.PostMessageW(h, 0x20A, wp, ((y & 0xFFFF) << 16) | (x & 0xFFFF))

def real_drag(x1, y1, x2, y2, button="left"):
    d, u = MOUSE_FLAGS[button]
    with borrowed_pointer(x1, y1):
        send_mouse(d); time.sleep(0.03)
        for k in range(1, 21):
            user32.SetCursorPos(int(x1 + (x2 - x1) * k / 20), int(y1 + (y2 - y1) * k / 20)); time.sleep(0.012)
        send_mouse(u)

def _key_pair(vk=0, scan=0, unicode=False, shift=False):
    """One atomic SendInput call per character (down+up together), so nothing can slip in between."""
    seq = []
    if shift: seq.append((0x10, 0, False, False))
    seq += [(vk, scan, unicode, False), (vk, scan, unicode, True)]
    if shift: seq.append((0x10, 0, False, True))
    arr = (INPUT * len(seq))()
    for i, (v, sc, uni, up) in enumerate(seq):
        arr[i].type = 1
        arr[i].u.ki = KEYBDINPUT(v, sc, (0x2 if up else 0) | (0x4 if uni else 0) | (0x1 if v in EXTENDED else 0), 0, 0)
    user32.SendInput(len(seq), arr, ctypes.sizeof(INPUT))

def user_typing():
    """True while the person is holding any key (ignores mouse buttons and toggle keys)."""
    return any(user32.GetAsyncKeyState(k) & 0x8000 for k in range(0x08, 0xFF) if k not in (0x14, 0x90, 0x91))

def wait_user_keys_up(limit=8.0):
    t0 = time.time()
    while user_typing() and time.time() - t0 < limit: time.sleep(0.05)

class Interrupted(Exception): pass

def real_type(text, delay=0.012):
    """Types text. Stops at once if the window in front changes or the person starts typing,
    so nothing ever lands in another app. Raises Interrupted with how far it got."""
    wait_user_keys_up()
    fg = user32.GetForegroundWindow()
    for i, ch in enumerate(text):
        if user32.GetForegroundWindow() != fg:
            raise Interrupted(f"stopped after {i} of {len(text)} chars: another window came to the front")
        if user_typing():
            raise Interrupted(f"stopped after {i} of {len(text)} chars: the user started typing")
        if ch == "\n":
            _key_pair(0x0D)
        elif ch == "\t":
            _key_pair(0x09)
        else:
            vks = user32.VkKeyScanW(ch) if len(ch.encode("utf-16-le")) == 2 else -1
            mods = (vks >> 8) & 0xFF if vks != -1 else 0xFF
            if vks != -1 and mods in (0, 1) and 0x20 <= ord(ch) < 0x7F:
                _key_pair(vks & 0xFF, shift=bool(mods & 1))      # plain keyboard keys: most compatible
            else:
                raw = ch.encode("utf-16-le")                    # emoji, accents, symbols: Unicode input
                for k in range(0, len(raw), 2):
                    _key_pair(0, scan=int.from_bytes(raw[k:k + 2], "little"), unicode=True)
        time.sleep(delay)

def focus_of(h):
    if not h: return None
    tid = user32.GetWindowThreadProcessId(h, None)
    info = GUITHREADINFO(); info.cbSize = ctypes.sizeof(GUITHREADINFO)
    if user32.GetGUIThreadInfo(tid, ctypes.byref(info)) and info.hwndFocus:
        return info.hwndFocus
    return h

def post_type(h, text):
    for ch in text:
        if ch == "\n": user32.PostMessageW(h, 0x102, 13, 0); continue
        raw = ch.encode("utf-16-le")
        for k in range(0, len(raw), 2):
            user32.PostMessageW(h, 0x102, int.from_bytes(raw[k:k + 2], "little"), 0)

VK = {"ctrl": 0x11, "control": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B, "enter": 0x0D, "return": 0x0D,
      "tab": 0x09, "esc": 0x1B, "escape": 0x1B, "backspace": 0x08, "delete": 0x2E, "del": 0x2E, "insert": 0x2D,
      "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27, "home": 0x24, "end": 0x23, "pageup": 0x21,
      "pagedown": 0x22, "space": 0x20}
VK.update({f"f{n}": 0x6F + n for n in range(1, 13)})

def real_keys(combo):
    wait_user_keys_up()
    vks = []
    for part in combo.lower().replace(" ", "").split("+"):
        if part in VK: vks.append(VK[part])
        elif len(part) == 1: vks.append(user32.VkKeyScanW(part) & 0xFF)
        else: raise ValueError(f"unknown key: {part}")
    for v in vks: send_key(v)
    for v in reversed(vks): send_key(v, up=True)

def describe(h):
    if not h: return None
    root = user32.GetAncestor(h, 2) or h
    t = ctypes.create_unicode_buffer(256); c = ctypes.create_unicode_buffer(128)
    user32.InternalGetWindowText(root, t, 256); user32.GetClassNameW(h, c, 128)
    return {"window": t.value, "class": c.value}

user32.VkKeyScanW.argtypes = [wt.WCHAR]; user32.VkKeyScanW.restype = ctypes.c_short
user32.GetForegroundWindow.restype = HWND
user32.SetForegroundWindow.argtypes = [HWND]
user32.BringWindowToTop.argtypes = [HWND]
user32.IsIconic.argtypes = [HWND]; user32.IsZoomed.argtypes = [HWND]; user32.IsWindowVisible.argtypes = [HWND]
user32.GetWindowRect.argtypes = [HWND, ctypes.POINTER(wt.RECT)]
user32.MonitorFromWindow.argtypes = [HWND, wt.DWORD]; user32.MonitorFromWindow.restype = wt.HMONITOR
user32.GetWindowTextLengthW.argtypes = [HWND]
WNDENUMPROC = ctypes.WINFUNCTYPE(wt.BOOL, HWND, wt.LPARAM)
user32.EnumWindows.argtypes = [WNDENUMPROC, wt.LPARAM]
MONENUMPROC = ctypes.WINFUNCTYPE(wt.BOOL, wt.HMONITOR, wt.HDC, ctypes.POINTER(wt.RECT), wt.LPARAM)
user32.EnumDisplayMonitors.argtypes = [wt.HDC, ctypes.c_void_p, MONENUMPROC, wt.LPARAM]
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
kernel32.OpenProcess.restype = wt.HANDLE
kernel32.QueryFullProcessImageNameW.argtypes = [wt.HANDLE, wt.DWORD, wt.LPWSTR, ctypes.POINTER(wt.DWORD)]
dwm = ctypes.WinDLL("dwmapi")

class MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", wt.RECT), ("rcWork", wt.RECT), ("dwFlags", wt.DWORD)]
user32.GetMonitorInfoW.argtypes = [wt.HMONITOR, ctypes.POINTER(MONITORINFO)]

def win_title(h):
    n = user32.GetWindowTextLengthW(h); b = ctypes.create_unicode_buffer(n + 1)
    user32.InternalGetWindowText(h, b, n + 1); return b.value   # never blocks on a hung window

def win_proc(h):
    pid = wt.DWORD(); user32.GetWindowThreadProcessId(h, ctypes.byref(pid))
    hp = kernel32.OpenProcess(0x1000, False, pid.value)
    if not hp: return "?"
    try:
        b = ctypes.create_unicode_buffer(512); n = wt.DWORD(512)
        if kernel32.QueryFullProcessImageNameW(hp, 0, b, ctypes.byref(n)):
            return b.value.rsplit("\\", 1)[-1].rsplit(".", 1)[0].lower()
        return "?"
    finally: kernel32.CloseHandle(hp)

def win_rect(h):
    r = wt.RECT(); user32.GetWindowRect(h, ctypes.byref(r)); return r

def win_info(h):
    r = win_rect(h)
    return {"hwnd": int(h or 0), "title": win_title(h), "process": win_proc(h),
            "x": r.left, "y": r.top, "w": r.right - r.left, "h": r.bottom - r.top,
            "minimized": bool(user32.IsIconic(h))}

def cloaked(h):
    v = ctypes.c_int(0); dwm.DwmGetWindowAttribute(h, 14, ctypes.byref(v), 4); return v.value != 0

def list_windows():
    out = []
    def cb(h, l):
        if user32.IsWindowVisible(h) and not cloaked(h) and user32.GetWindowTextLengthW(h) > 0:
            r = win_rect(h)
            if r.right - r.left >= 50 and r.bottom - r.top >= 50: out.append(win_info(h))
        return True
    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return out

def find_window(part):
    part = part.lower()
    for w in list_windows():
        if part in w["title"].lower() and w["title"] != "Claude Cursor": return w["hwnd"]
    return None

def force_front(h):
    if user32.GetForegroundWindow() == h: return True
    if user32.IsIconic(h): user32.ShowWindow(h, 9)
    send_key(0xE8); send_key(0xE8, up=True)          # an unassigned key: counts as our input so SetForegroundWindow is allowed
    user32.BringWindowToTop(h); user32.SetForegroundWindow(h); time.sleep(0.2)
    return user32.GetForegroundWindow() == h

def screens():
    out = []
    def cb(m, dc, r, l):
        mi = MONITORINFO(); mi.cbSize = ctypes.sizeof(MONITORINFO); user32.GetMonitorInfoW(m, ctypes.byref(mi))
        rc = mi.rcMonitor
        out.append({"x": rc.left, "y": rc.top, "w": rc.right - rc.left, "h": rc.bottom - rc.top, "primary": bool(mi.dwFlags & 1)})
        return True
    user32.EnumDisplayMonitors(None, None, MONENUMPROC(cb), 0)
    return out

NOT_GAMES = {"explorer", "msedge", "chrome", "firefox", "brave", "opera", "vlc", "mpc-hc", "mpc-hc64", "wmplayer",
             "claude", "applicationframehost", "powerpnt", "obs64", "obs", "kotonestage", "airi", "searchhost",
             "shellexperiencehost", "startmenuexperiencehost", "lockapp", "pythonw", "python"}
ALWAYS_GAMES = {"cs2", "csgo", "valorant-win64-shipping", "eldenring", "fortniteclient-win64-shipping"}

def game_in_front():
    """Same idea as Kotone's game mode: a non-maximized foreground window that covers its whole monitor."""
    h = user32.GetForegroundWindow()
    if not h: return None
    p = win_proc(h)
    if p in ALWAYS_GAMES: return p
    if p in NOT_GAMES or user32.IsZoomed(h): return None
    r = win_rect(h); mi = MONITORINFO(); mi.cbSize = ctypes.sizeof(MONITORINFO)
    if not user32.GetMonitorInfoW(user32.MonitorFromWindow(h, 2), ctypes.byref(mi)): return None
    m = mi.rcMonitor
    if r.left <= m.left and r.top <= m.top and r.right >= m.right and r.bottom >= m.bottom: return p
    return None


# ---------------------------------------------------------------- the overlay (one small window per cursor)
PALETTE = ["#D97757", "#E05A9B", "#2BB3A3", "#8B6CEF", "#E8B23A", "#3D8BEA", "#5DBB4C", "#E0533D",
           "#C77DFF", "#00A6D6", "#F28C28", "#9C6B4E"]
IDLE_HIDE_S = 90
MAX_CURSORS = 16


def _tint(hexcol, k):
    """Mix a #rrggbb colour toward white by k (0..1)."""
    r, g, b = (int(hexcol[i:i + 2], 16) for i in (1, 3, 5))
    return "#%02X%02X%02X" % tuple(int(v + (255 - v) * k) for v in (r, g, b))


def _pill(c, x1, y1, x2, y2, **kw):
    r = (y2 - y1) / 2
    pts = [x1 + r, y1, x2 - r, y1, x2, y1, x2, y1 + r, x2, y2 - r, x2, y2, x2 - r, y2, x1 + r, y2, x1, y2, x1, y2 - r, x1, y1 + r, x1, y1]
    return c.create_polygon(pts, smooth=True, width=1, **kw)


class Cursor:
    def __init__(self, app, name, color, x, y):
        self.app, self.name, self.color = app, name, color
        self.ghost = False
        self.x, self.y = float(x), float(y)
        self.angle = 0.0; self.bubble_after = None; self.last_used = time.time()
        self.hidden = False
        w = self.win = tk.Toplevel(app.root)
        w.title("Claude Cursor"); w.overrideredirect(True)
        w.attributes("-topmost", True); w.config(bg=KEY); w.attributes("-transparentcolor", KEY)
        w.geometry(f"{W}x{H}+0+0")
        self.c = tk.Canvas(w, width=W, height=H, bg=KEY, highlightthickness=0); self.c.pack()
        w.update_idletasks()
        self.hwnd = user32.GetParent(w.winfo_id()) or w.winfo_id()
        ex = user32.GetWindowLongPtrW(self.hwnd, -20)
        # layered | click-through | no taskbar | never takes focus
        user32.SetWindowLongPtrW(self.hwnd, -20, ex | 0x80000 | 0x20 | 0x80 | 0x08000000)
        self.draw(); self.place()

    # drawing -----------------------------------------------------------------
    def draw(self):
        c = self.c; c.delete("cur")
        fill = GRAY if self.app.paused else self.color
        light = _tint(fill, 0.55)
        s = 1.25
        arrow = [(0, 0), (0, 24), (6, 18.5), (10.5, 28.5), (14.5, 26.8), (10.3, 17), (18, 17)]
        pts = [v for px, py in arrow for v in (HX + px * s, HY + py * s)]
        c.create_polygon([v + 2.5 for v in pts], fill="#0E0B0A", outline="", tags="cur")       # soft drop shadow
        c.create_polygon(pts, fill=fill, outline=INK, width=2, joinstyle="round", tags="cur")
        c.create_line(HX + 2.2, HY + 5, HX + 2.2, HY + 22, fill=light, width=2, tags="cur")   # highlight edge
        cx, cy, n, spts = HX + 31, HY + 35, 8, []
        if self.ghost:                       # working in the background: a dashed halo around the sparkle
            c.create_oval(cx - 16, cy - 16, cx + 16, cy + 16, outline=light, width=2, dash=(3, 3), tags="cur")
        for k in range(n * 2):
            a = self.angle + k * math.pi / n
            rr = 11 if k % 2 == 0 else 4.6
            spts += [cx + rr * math.cos(a), cy + rr * math.sin(a)]
        c.create_polygon(spts, fill=fill, outline="", tags="cur")
        c.create_oval(cx - 2.5, cy - 2.5, cx + 2.5, cy + 2.5, fill=light, outline="", tags="cur")
        if self.name != "Claude":           # rounded name pill so you can tell the agents apart
            t = c.create_text(HX + 28, HY + 3, text=self.name[:24], anchor="nw", fill=CREAM,
                              font=("Segoe UI Semibold", 8), tags="cur")
            x1, y1, x2, y2 = c.bbox(t)
            r = _pill(c, x1 - 7, y1 - 3, x2 + 7, y2 + 3, fill=fill, outline=INK, tags="cur")
            c.tag_raise(t, r)
        c.tag_raise("bub")

    def place(self):
        user32.SetWindowPos(self.hwnd, HWND(-1), int(round(self.x)) - HX, int(round(self.y)) - HY, 0, 0, 0x1 | 0x10)

    def show(self, on):
        if on == (not self.hidden): return
        self.hidden = not on
        user32.ShowWindow(self.hwnd, 4 if on else 0)
        if on: self.place()

    def say(self, text, ms=4000):
        c = self.c; c.delete("bub")
        if self.bubble_after:
            self.app.root.after_cancel(self.bubble_after); self.bubble_after = None
        if not text: return
        bx, by = HX + 50, HY + 36
        t = c.create_text(bx + 10, by + 7, text=str(text)[:160], anchor="nw", fill=INK,
                          font=("Segoe UI", 10), width=W - bx - 26, tags="bub")
        x1, y1, x2, y2 = c.bbox(t)
        rect = c.create_rectangle(x1 - 10, y1 - 6, x2 + 10, y2 + 6, fill=CREAM, outline=self.color, width=2, tags="bub")
        c.tag_raise(rect); c.tag_raise(t)
        if ms: self.bubble_after = self.app.root.after(int(ms), lambda: self.say(""))

    def ripple(self):
        t0 = time.perf_counter()
        def step():
            t = (time.perf_counter() - t0) / 0.35
            self.c.delete("rip")
            if t < 1:
                r = 4 + 22 * t
                self.c.create_oval(HX - r, HY - r, HX + r, HY + r, outline=self.color, width=max(1, 4 * (1 - t)), tags="rip")
                self.c.tag_lower("rip")
                self.app.root.after(15, step)
        step()

    def glide(self, tx, ty, done):
        sx, sy = self.x, self.y
        d = math.hypot(tx - sx, ty - sy)
        if d < 1:
            self.x, self.y = tx, ty; self.place(); return done()
        dur = min(0.55, 0.1 + d / 3000)
        t0 = time.perf_counter()
        def step():
            t = min(1.0, (time.perf_counter() - t0) / dur)
            e = 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2
            self.x, self.y = sx + (tx - sx) * e, sy + (ty - sy) * e
            self.angle += 0.22; self.draw(); self.place()
            if t < 1: self.app.root.after(8, step)
            else: done()
        step()

    def state(self):
        return {"agent": self.name, "x": int(round(self.x)), "y": int(round(self.y)), "color": self.color}


class App:
    def __init__(self):
        r = self.root = tk.Tk()
        r.withdraw()                                   # the root is invisible; every cursor is its own Toplevel
        self.paused = False; self.visible = True; self.game = None
        self.cursors = {}; self.jobs = queue.Queue(); self.busy = False
        self.last_target = {}; self._hk = False; self._tick = 0
        first = self.cursor("Claude")
        first.say("Claude Cursor is here  ✦", 3500)
        r.after(10, self.pump)

    def cursor(self, name):
        name = (str(name or "Claude").strip() or "Claude")[:40]
        cur = self.cursors.get(name)
        if cur is None:
            if len(self.cursors) >= MAX_CURSORS:      # recycle the one idle the longest
                old = min(self.cursors.values(), key=lambda c: c.last_used)
                old.win.destroy(); del self.cursors[old.name]
            used = {c.color for c in self.cursors.values()}
            color = next((p for p in PALETTE if p not in used), PALETTE[len(self.cursors) % len(PALETTE)])
            if name == "Claude": color = PALETTE[0]
            px = wt.POINT(); user32.GetCursorPos(ctypes.byref(px))
            cur = self.cursors[name] = Cursor(self, name, color, px.x + 40 + 30 * len(self.cursors), px.y + 40)
        cur.last_used = time.time()
        if self.visible and not self.game: cur.show(True)
        return cur

    def target_at(self, x, y):
        h = user32.WindowFromPoint(wt.POINT(x, y))
        if h and any(user32.GetAncestor(h, 2) == c.hwnd for c in self.cursors.values()): return None
        return h

    def state(self):
        return {"ok": True, "paused": self.paused, "visible": self.visible, "game": self.game,
                "cursors": [c.state() for c in self.cursors.values()]}

    def toggle_pause(self):
        self.paused = not self.paused
        for c in self.cursors.values(): c.draw()
        main = self.cursors.get("Claude") or next(iter(self.cursors.values()))
        main.say("Paused - your turn (Ctrl+Alt+End to resume)" if self.paused else "Back on it  ✦", 0 if self.paused else 2000)

    def pump(self):
        down = all(user32.GetAsyncKeyState(k) & 0x8000 for k in (0x11, 0x12, 0x23))
        if down and not self._hk: self.toggle_pause()
        self._hk = down
        self._tick += 1
        if self._tick % 25 == 0:                       # ~4x a second: game guard + idle fade
            g = game_in_front()
            if g != self.game:
                self.game = g
                for c in self.cursors.values(): c.show(not g and self.visible and time.time() - c.last_used < IDLE_HIDE_S)
            now = time.time()
            for c in self.cursors.values():
                if not c.hidden and now - c.last_used > IDLE_HIDE_S: c.show(False)
        if not self.busy:
            try: job = self.jobs.get_nowait()
            except queue.Empty: job = None
            if job:
                self.busy = True; self.run(job)
            elif self._tick % 5 == 0 and not self.paused:
                for c in self.cursors.values():
                    if not c.hidden: c.angle += 0.04; c.draw()
        self.root.after(10, self.pump)

    def run(self, job):
        a, p = job["action"], job["params"]
        def finish(res):
            job["result"] = res; self.busy = False; job["event"].set()
        def guard(fn):
            def wrapped(*args):
                try: fn(*args)
                except Exception as e: finish({"ok": False, "error": f"{type(e).__name__}: {e}"})
            return wrapped
        INFO = ("state", "show", "hide", "pause", "resume", "quit", "windows", "screens", "foreground", "game", "bye")
        try:
            if a in INFO:
                if a == "state": return finish(self.state())
                if a == "windows": return finish({"ok": True, "windows": list_windows()})
                if a == "screens": return finish({"ok": True, "screens": screens()})
                if a == "foreground": return finish({"ok": True, "window": win_info(user32.GetForegroundWindow())})
                if a == "game": return finish({"ok": True, "game": game_in_front()})
                if a == "bye":
                    c = self.cursors.pop(str(p.get("agent") or ""), None)
                    if c and c.name != "Claude": c.win.destroy()
                    elif c: self.cursors[c.name] = c; c.show(False)
                    return finish({"ok": True})
                if a in ("hide", "show"):
                    self.visible = a == "show"
                    for c in self.cursors.values(): c.show(self.visible and not self.game)
                    return finish(self.state())
                if a in ("pause", "resume"):
                    if self.paused != (a == "pause"): self.toggle_pause()
                    return finish(self.state())
                if a == "quit":
                    finish({"ok": True}); return self.root.after(100, self.root.destroy)
            if self.paused:
                return finish({"ok": False, "error": "Paused by the user (Ctrl+Alt+End). Wait for them to resume."})
            if game_in_front() and not p.get("force"):
                return finish({"ok": False, "error": f"A full-screen game is in front ({game_in_front()}). "
                                                     "Nothing is done while the user plays; try again later."})
            cur = self.cursor(p.get("agent"))
            if a != "glance" and cur.ghost: cur.ghost = False; cur.draw()
            if p.get("say"): cur.say(p["say"], p.get("say_ms", 4000))
            win = p.get("window")
            def window_ok():
                if not win: return True
                t = win_title(user32.GetForegroundWindow())
                return win.lower() in t.lower()
            if a == "move":
                cur.glide(int(p["x"]), int(p["y"]), lambda: finish({"ok": True, **cur.state()}))
            elif a == "click":
                x, y = int(p["x"]), int(p["y"])
                btn = p.get("button", "left"); mode = p.get("mode", "real")
                n = 2 if p.get("double") else int(p.get("clicks", 1))
                @guard
                def do(tries=0):
                    if mode == "real" and user_buttons_down() and tries < 150:   # never fight a user drag
                        return self.root.after(20, lambda: do(tries + 1))
                    h = self.target_at(x, y)
                    if mode == "post":
                        if not h: return finish({"ok": False, "error": "no window at that point"})
                        post_click(h, x, y, btn, n)
                    else:
                        real_click(x, y, btn, n)      # a real click also brings its window to the front
                    self.last_target[cur.name] = h; cur.ripple()
                    finish({"ok": True, "agent": cur.name, "mode": mode, "x": x, "y": y, "target": describe(h)})
                cur.glide(x, y, do)
            elif a == "scroll":
                x, y, amt, mode = int(p["x"]), int(p["y"]), int(p.get("amount", -3)), p.get("mode", "real")
                @guard
                def do():
                    h = self.target_at(x, y)
                    post_scroll(h, x, y, amt) if mode == "post" else real_scroll(x, y, amt)
                    finish({"ok": True, "agent": cur.name, "target": describe(h)})
                cur.glide(x, y, do)
            elif a == "drag":
                x1, y1, x2, y2 = int(p["x1"]), int(p["y1"]), int(p["x2"]), int(p["y2"])
                @guard
                def do():
                    real_drag(x1, y1, x2, y2, p.get("button", "left"))
                    cur.glide(x2, y2, lambda: finish({"ok": True, "agent": cur.name}))
                cur.glide(x1, y1, do)
            elif a == "type":
                text, mode = str(p["text"]), p.get("mode", "real")
                if mode == "post":
                    h = focus_of(self.last_target.get(cur.name))
                    if not h: return finish({"ok": False, "error": "post mode needs a click first"})
                    post_type(h, text); finish({"ok": True, "chars": len(text), "target": describe(h)})
                else:
                    if not window_ok():
                        return finish({"ok": False, "error": f"'{win}' is not in front (front: '{win_title(user32.GetForegroundWindow())}'). Nothing typed."})
                    enter = bool(p.get("enter"))
                    def worker():
                        try:
                            real_type(text)
                            if enter: time.sleep(0.08); send_key(0x0D); send_key(0x0D, up=True)
                            finish({"ok": True, "agent": cur.name, "chars": len(text),
                                    "into": win_title(user32.GetForegroundWindow())})
                        except Exception as e: finish({"ok": False, "agent": cur.name, "error": str(e)})
                    threading.Thread(target=worker, daemon=True).start()
            elif a == "key":
                if not window_ok():
                    return finish({"ok": False, "error": f"'{win}' is not in front. Nothing pressed."})
                real_keys(str(p["keys"])); finish({"ok": True, "agent": cur.name, "into": win_title(user32.GetForegroundWindow())})
            elif a == "focus":
                h = find_window(str(p.get("title", "")))
                if not h: return finish({"ok": False, "error": "no visible window with that title"})
                ok = force_front(h)
                finish({"ok": ok, "window": win_info(h), **({} if ok else {"error": "Windows kept it behind"})})
            elif a == "bringup":
                # "Bring it up to me": restore, move to a monitor, maximize, put in front, and point at it.
                h = find_window(str(p.get("title", "")))
                if not h: return finish({"ok": False, "error": "no visible window with that title"})
                mons = screens(); mon = str(p.get("monitor") or "same").lower()
                target = None
                if mon == "left": target = min(mons, key=lambda m: m["x"])
                elif mon == "right": target = max(mons, key=lambda m: m["x"] + m["w"])
                elif mon == "primary": target = next((m for m in mons if m["primary"]), mons[0])
                elif mon.isdigit() and 1 <= int(mon) <= len(mons): target = mons[int(mon) - 1]
                user32.ShowWindow(h, 9)                                   # restore first so it can move
                if target:
                    r = win_rect(h); ww = min(r.right - r.left, target["w"]); hh = min(r.bottom - r.top, target["h"])
                    user32.SetWindowPos(h, None, target["x"] + (target["w"] - ww) // 2, target["y"] + (target["h"] - hh) // 2, ww, hh, 0x0004)
                if p.get("maximize", True) and (user32.GetWindowLongPtrW(h, -16) & 0x10000): user32.ShowWindow(h, 3)
                ok = force_front(h)
                r = win_rect(h); cx, cy = (r.left + r.right) // 2, (r.top + r.bottom) // 2
                if p.get("text"): cur.say(p["text"], 8000)
                cur.glide(cx, cy, lambda: finish({"ok": ok, "window": win_info(h)}))
            elif a == "glance":
                # visual only: show this agent's cursor at what it works on in the background (no input at all)
                cur.ghost = True; cur.draw()
                def unghost(c=cur):
                    if time.time() - c.last_used >= 2.9: c.ghost = False; c.draw()
                self.root.after(3000, unghost)
                cur.glide(int(p["x"]), int(p["y"]), lambda: finish({"ok": True}))
            elif a == "say":
                if not p.get("say"): cur.say(p.get("text", ""), p.get("ms", 4000))
                finish({"ok": True})
            else:
                finish({"ok": False, "error": f"unknown action {a}"})
        except Exception as e:
            finish({"ok": False, "error": f"{type(e).__name__}: {e}"})


# ---------------------------------------------------------------- local control port
ACTIONS = {"state", "move", "click", "scroll", "drag", "type", "key", "say", "hide", "show", "pause", "resume",
           "quit", "windows", "screens", "foreground", "focus", "game", "bye", "bringup", "glance"}
APP = None

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def _reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def _handle(self, params):
        # Web pages can't add custom headers to cross-site requests, so this blocks drive-by control from browsers.
        if self.headers.get("Origin") or self.headers.get("X-Claude-Cursor") != "1":
            return self._reply(403, {"ok": False, "error": "forbidden"})
        action = self.path.strip("/").split("?")[0] or "state"
        if action not in ACTIONS: return self._reply(404, {"ok": False, "error": "unknown action"})
        job = {"action": action, "params": params, "event": threading.Event(), "result": None}
        APP.jobs.put(job)
        if not job["event"].wait(120): return self._reply(504, {"ok": False, "error": "timeout"})
        self._reply(200, job["result"])

    def do_GET(self): self._handle({})

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        try: params = json.loads(self.rfile.read(n) or b"{}")
        except json.JSONDecodeError: return self._reply(400, {"ok": False, "error": "bad json"})
        self._handle(params)


if __name__ == "__main__":
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        sys.exit("Claude Cursor is already running.")
    APP = App()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    APP.root.mainloop()
    server.shutdown()
