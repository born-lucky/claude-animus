// BringW.cs - the one shared "bring a window up" helper (BRINGUP-1). Loaded by bringw.ps1 (bringup.ps1, need.ps1, bringup-hold.ps1).
// Place(): move a window onto a monitor's work area (centred, then maximized when it can be).
// Force(): to the front AND topmost, with AttachThreadInput so Windows accepts the foreground change. Returns whether it is really
//          the foreground window afterwards (retries once after 200 ms). The only key it sends is a tap of the unassigned key 0x88 (was Alt, which opened menu bars).
// Unpin(): drop topmost again (callers do this in a finally, so a window is never left topmost).
using System; using System.Runtime.InteropServices; using System.Threading;
public struct BwR { public int l, t, r, b; }
public static class BringW {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out BwR r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  static readonly IntPtr TOP = new IntPtr(-1), NOTOP = new IntPtr(-2);

  public static bool IsTopmost(IntPtr h) { return (GetWindowLong(h, -20) & 0x8) != 0; }
  public static bool IsMaximized(IntPtr h) { return (GetWindowLong(h, -16) & 0x01000000) != 0; }
  public static bool CanMaximize(IntPtr h) { return (GetWindowLong(h, -16) & 0x10000) != 0; }
  public static bool IsFg(IntPtr h) { IntPtr f = GetForegroundWindow(); return f != IntPtr.Zero && (f == h || GetAncestor(f, 3) == h); }

  public static void Place(IntPtr h, int x, int y, int w, int hh, bool maximize) {
    ShowWindow(h, 9);                                                    // restore if minimized
    if (IsMaximized(h)) { ShowWindow(h, 1); Thread.Sleep(150); }          // a maximized window will not change monitor
    BwR r; GetWindowRect(h, out r);
    int mw = Math.Min(r.r - r.l, w), mh = Math.Min(r.b - r.t, hh);
    if (mw < 200) mw = Math.Min(w, 800); if (mh < 150) mh = Math.Min(hh, 600);
    SetWindowPos(h, IntPtr.Zero, x + (w - mw) / 2, y + (hh - mh) / 2, mw, mh, 0x0004 | 0x0010);   // NOZORDER|NOACTIVATE
    if (maximize && CanMaximize(h)) { ShowWindow(h, 3); Thread.Sleep(250); }
  }

  static bool Front(IntPtr h, bool topmost) {
    uint me = GetCurrentThreadId(), fgT = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero), tgT = GetWindowThreadProcessId(h, IntPtr.Zero);
    bool a1 = fgT != 0 && fgT != me && AttachThreadInput(me, fgT, true);
    bool a2 = tgT != 0 && tgT != me && tgT != fgT && AttachThreadInput(me, tgT, true);
    try {
      keybd_event(0x88, 0, 0, UIntPtr.Zero); keybd_event(0x88, 0, 2, UIntPtr.Zero);   // tap of an unassigned key (0x88): lets Windows accept the change without opening the target's menu bar (a lone Alt did, Dec 21)
      SetWindowPos(h, TOP, 0, 0, 0, 0, 0x0003 | 0x0040);                              // NOMOVE|NOSIZE|SHOWWINDOW
      if (!topmost) SetWindowPos(h, NOTOP, 0, 0, 0, 0, 0x0003 | 0x0040);
      BringWindowToTop(h); SetForegroundWindow(h);
    } finally { if (a2) AttachThreadInput(me, tgT, false); if (a1) AttachThreadInput(me, fgT, false); }
    Thread.Sleep(60);
    return IsFg(h);
  }
  public static bool Force(IntPtr h, bool topmost) { bool fg = Front(h, topmost); if (!fg) { Thread.Sleep(200); fg = Front(h, topmost); } return fg; }
  public static void Unpin(IntPtr h) { SetWindowPos(h, NOTOP, 0, 0, 0, 0, 0x0003 | 0x0010); }      // NOMOVE|NOSIZE|NOACTIVATE
}
