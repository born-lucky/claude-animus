// AnimaShowcase.exe : the glass window of the Animus app (page served by showcase.mjs on 127.0.0.1:8774).
// Two shapes, both driven by the page:
//   peek    a small card in the corner of a monitor. Topmost and NEVER takes focus, so it can't steal
//           keys from a game or whatever you are typing in. Clicking it is fine (it still won't steal focus).
//   stage   the big app window (Feed, Notes, Agents, Mind, Gallery, Saved, Changes, Studio, Usage, Anima), nearly the whole monitor.
//           It only takes focus when the open came from the owner's own input (the Start menu shortcut / a second start,
//           or a click on the window itself). Opens asked for by the page or the server show it without activating it.
//           No synthetic keys, ever. The page can maximize it and back ('full' / 'unfull'): a real Windows maximize,
//           so it fills the monitor's work area from the top with the system animation, and Win+Up, snap and
//           drag-to-top work like any app (the frame styles are there, WM_NCCALCSIZE hides the frame).
// Quiet report: every 2 s the host POSTs {quns, fullscreen, fg} to http://127.0.0.1:8774/api/quiet (see quiet.mjs);
//   quns = SHQueryUserNotificationState, fullscreen = the foreground window covers its monitor without a caption.
//   Each change of quns / fullscreen is written to host.log.
// Glass: the DWM frame covers the whole window, so the transparent page shows the desktop through a blur.
// Build: build.ps1 (csc from .NET Framework 4.x + the WebView2 SDK dlls in lib\).
//
// Args: --url=<url>   --monitor=left|right|primary|<index>   --tint=AARRGGBB (accent tint, default 33F8FAFC)
//       --glass=acrylic|blur|tint|off   (default acrylic: Windows 11 system acrylic, else the accent blur.
//                                         blur/tint force the accent path even when Windows transparency effects are off;
//                                         off = an opaque window, the page draws its solid look)
//       --section=feed|saved|gallery|changes|studio|anima|usage|notes|agents|mind   (also: --section <name>) open the app on that section
// Page -> host (window.chrome.webview.postMessage):
//   'peek:<w>,<h>'  'stage'  'hide'  'drag'  'ping'  'full' (maximize)  'unfull' (restore)  'owner' (the owner asked for this open)
// Host -> page: 'open' or 'open:<section>' (shortcut started again: show the app)  'shown'  'hidden'  'active'  'inactive'
//   'glass:on' | 'glass:off' (after each page load: is the desktop really showing through?)  'full:1' | 'full:0'
// Starting AnimaShowcase.exe while it runs sends 'open' (or 'open:<section>') to the running one.
// A first start with --section loads the page with '#open=<section>'.
using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class N {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(Point p, int f);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr mon, int type, out uint x, out uint y);
  [DllImport("user32.dll")] public static extern bool ReleaseCapture();
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string s);
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT p);
  [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT p);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, int f);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFO mi);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO li);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point p);
  [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
  [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);
  [DllImport("dwmapi.dll")] public static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref MARGINS m);
  [DllImport("user32.dll")] public static extern int SetWindowCompositionAttribute(IntPtr h, ref WCA d);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string id);
  [StructLayout(LayoutKind.Sequential)] public struct ACCENT { public int State, Flags, Color, Anim; }
  [StructLayout(LayoutKind.Sequential)] public struct WCA { public int Attr; public IntPtr Data; public int Size; }
  [StructLayout(LayoutKind.Sequential)] public struct MARGINS { public int Left, Right, Top, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int Size; public RECT Monitor, Work; public int Flags; }
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public int Size; public uint Time; }
  [StructLayout(LayoutKind.Sequential)] public struct WINDOWPLACEMENT { public int Length, Flags, ShowCmd; public Point MinPos, MaxPos; public RECT Normal; }
}

class ShowcaseForm : Form {
  const int WM_NCCALCSIZE = 0x83, WM_NCLBUTTONDOWN = 0xA1, WM_ACTIVATE = 0x06, WM_MOUSEACTIVATE = 0x21, MA_NOACTIVATE = 3;
  const int GWL_EXSTYLE = -20, WS_EX_NOACTIVATE = 0x08000000, WS_EX_TOPMOST = 8, WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000;
  public static int OpenMsg;
  // wParam of OpenMsg: 0 = just open, 1..10 = open on that section (new names are only ever appended, so indices stay)
  public static readonly string[] Sections = { "", "feed", "saved", "gallery", "changes", "studio", "anima", "usage", "notes", "agents", "mind", "board", "history" };
  const int WS_CAPTION = 0x00C00000, GWL_STYLE = -16, WS_THICKFRAME = 0x00040000, WS_MINIMIZEBOX = 0x00020000, WS_MAXIMIZEBOX = 0x00010000, WS_SYSMENU = 0x00080000;
  const int WM_SIZE = 0x05, SIZE_RESTORED = 0, SIZE_MAXIMIZED = 2;
  const string QuietUrl = "http://127.0.0.1:8774/api/quiet";
  static readonly int MyPid = System.Diagnostics.Process.GetCurrentProcess().Id;
  readonly WebView2 web = new WebView2();
  readonly string url, monitor, logFile, dataDir, glass;
  readonly uint tint;
  bool peekMode = true;     // while true the window can never become the foreground window
  bool full;                // the stage is maximized
  bool hiddenMin, startClosed;           // closed = minimized with its taskbar button, so one click on the button opens Animus
  bool glassOn;             // the desktop really shows through (told to the page as 'glass:on' / 'glass:off')
  bool sysBackdrop;         // Windows 11 22H2+: DWMWA_SYSTEMBACKDROP_TYPE works
  int accentState = 4;      // accent path: 4 acrylic blur, 3 blur, 2 see-through tint, 0 off
  int navTries;
  DateTime ownerUntil = DateTime.MinValue;   // an owner's open (shortcut / second start) may activate the stage until then
  readonly System.Windows.Forms.Timer quietTimer = new System.Windows.Forms.Timer();
  int lastQuns = -1, lastFull = -1, quietBusy;
  readonly System.Collections.Generic.List<DateTime> crashes = new System.Collections.Generic.List<DateTime>();

  public ShowcaseForm(string url, string monitor, uint tint, string glass, bool ownerOpen) {
    this.url = url; this.monitor = monitor; this.tint = tint; this.glass = glass;
    if (ownerOpen) ownerUntil = DateTime.UtcNow.AddSeconds(20);   // first start with --section: the page needs a moment to load
    string dir = AppDomain.CurrentDomain.BaseDirectory;
    dataDir = Path.Combine(dir, "data"); logFile = Path.Combine(dir, "host.log");
    try { if (File.Exists(logFile) && new FileInfo(logFile).Length > 200000) File.Delete(logFile); } catch { }
    Text = "Animus";
    FormBorderStyle = FormBorderStyle.None;
    BackColor = Color.Black;
    ShowInTaskbar = false;
    StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None;
    try { string ico = Path.Combine(dir, "anima.ico"); if (File.Exists(ico)) Icon = new Icon(ico); } catch { }
    Bounds = new Rectangle(-32000, -32000, 400, 300);   // lives off-screen until the page asks to be seen
    web.Dock = DockStyle.Fill;
    web.DefaultBackgroundColor = Color.Transparent;
    Controls.Add(web);
    Load += delegate { Init(); };
    quietTimer.Interval = 2000;
    quietTimer.Tick += delegate { QuietReport(); };
    quietTimer.Start();
  }

  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams; cp.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW;
      cp.Style |= WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;   // a real app frame (hidden by WM_NCCALCSIZE): maximize, snap, Win+Up. No WS_SYSMENU: DWM would paint its caption buttons on the glass
      return cp;
    }
  }

  void Log(string s) { try { File.AppendAllText(logFile, DateTime.Now.ToString("HH:mm:ss") + " " + s + "\r\n"); } catch { } }

  protected override void OnHandleCreated(EventArgs e) {
    base.OnHandleCreated(e);
    Round(true);                                                                  // rounded corners (Windows 11)
    ApplyGlass();
  }

  void Round(bool on) { int round = on ? 2 : 1; N.DwmSetWindowAttribute(Handle, 33, ref round, 4); }   // DWMWCP_ROUND / DONOTROUND

  static bool TransparencyOn() {
    int on = 0;
    try { object v = Microsoft.Win32.Registry.GetValue("HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", "EnableTransparency", 0); if (v is int) on = (int)v; } catch { }
    return on == 1;
  }

  void ApplyGlass() {
    // The DWM frame is stretched over the whole client area: the black form background becomes glass and the
    // transparent WebView2 page sits on it. Then the backdrop: Windows 11 system acrylic when there is one, else the accent blur.
    bool trans = TransparencyOn();
    if (glass == "off") {
      BackColor = Color.FromArgb(248, 250, 252); glassOn = false; Log("glass off"); return;
    }
    try { N.MARGINS mg = new N.MARGINS(); mg.Left = -1; mg.Right = -1; mg.Top = -1; mg.Bottom = -1; N.DwmExtendFrameIntoClientArea(Handle, ref mg); } catch { }
    int light = 0; try { N.DwmSetWindowAttribute(Handle, 20, ref light, 4); } catch { }   // DWMWA_USE_IMMERSIVE_DARK_MODE off: light acrylic
    accentState = glass == "tint" ? 2 : glass == "blur" ? 3 : (trans ? 4 : 2);
    if (glass == "acrylic") {
      int none = 1; int hr = -1;                                                  // DWMWA_SYSTEMBACKDROP_TYPE: does this Windows have it?
      try { hr = N.DwmSetWindowAttribute(Handle, 38, ref none, 4); } catch { }
      sysBackdrop = hr == 0;
    }
    Backdrop(false);
    // acrylic follows Windows' transparency effects switch; blur and tint were asked for by name, so they count as on
    glassOn = glass == "blur" || glass == "tint" || trans;
    Log("glass " + glass + (sysBackdrop ? " (system backdrop)" : " (accent " + accentState + ")") + " transparency " + (trans ? "on" : "off") + " -> " + (glassOn ? "on" : "off"));
  }

  // The system acrylic is only used for the stage: Windows draws it flat while a window is inactive, and the peek card
  // is never active, so peek (and hidden) keep the accent blur.
  void Backdrop(bool stage) {
    if (glass == "off") return;
    if (!sysBackdrop) { Glass(accentState); return; }
    int type = stage ? 3 : 1;                                                     // DWMSBT_TRANSIENTWINDOW (acrylic) / DWMSBT_NONE
    if (stage) Glass(0);                                                          // accent off under the system backdrop
    try { N.DwmSetWindowAttribute(Handle, 38, ref type, 4); } catch { }
    if (!stage) Glass(accentState);
  }

  void Glass(int state) {
    // Accent path (Windows 10, early Windows 11): 4 = acrylic blur, 3 = blur, 2 = see-through tint. Colour is --tint (AARRGGBB -> AABBGGRR).
    N.ACCENT a = new N.ACCENT();
    a.State = state; a.Flags = 2;
    a.Color = (int)(((tint >> 24) & 0xFF) << 24 | (tint & 0xFF) << 16 | (tint & 0xFF00) | ((tint >> 16) & 0xFF));
    IntPtr p = Marshal.AllocHGlobal(Marshal.SizeOf(a)); Marshal.StructureToPtr(a, p, false);
    N.WCA d = new N.WCA(); d.Attr = 19; d.Data = p; d.Size = Marshal.SizeOf(a);
    N.SetWindowCompositionAttribute(Handle, ref d); Marshal.FreeHGlobal(p);
  }

  Screen Target() {
    Screen[] all = Screen.AllScreens; Screen pick = Screen.PrimaryScreen;
    int idx;
    if (monitor == "left") { foreach (Screen s in all) if (s.Bounds.X < pick.Bounds.X) pick = s; }
    else if (monitor == "right") { foreach (Screen s in all) if (s.Bounds.X > pick.Bounds.X) pick = s; }
    else if (int.TryParse(monitor, out idx) && idx >= 0 && idx < all.Length) pick = all[idx];
    return pick;
  }
  double Scale(Screen s) {
    uint dx = 96, dy;
    try { N.GetDpiForMonitor(N.MonitorFromPoint(new Point(s.Bounds.Left + 10, s.Bounds.Top + 10), 2), 0, out dx, out dy); } catch { }
    return dx / 96.0;
  }

  void SetNoActivate(bool on) {
    int ex = N.GetWindowLong(Handle, GWL_EXSTYLE);
    ex = on ? (ex | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW : (ex & ~WS_EX_NOACTIVATE & ~WS_EX_TOOLWINDOW) | WS_EX_APPWINDOW;
    N.SetWindowLong(Handle, GWL_EXSTYLE, ex);
  }

  void Unmin() { if (N.IsIconic(Handle)) { hiddenMin = false; N.ShowWindow(Handle, 4); } }   // SW_SHOWNOACTIVATE: out of the closed state before a peek or the stage

  void Peek(int lw, int lh) {
    Unmin();
    Screen s = Target(); double k = Scale(s); Rectangle wa = s.WorkingArea;
    int w = Math.Min((int)(lw * k), wa.Width - 20), h = Math.Min((int)(lh * k), wa.Height - 20), m = (int)(18 * k);
    peekMode = true; ShowInTaskbar = false; SetNoActivate(true);   // ShowInTaskbar first: changing it rebuilds the window from CreateParams
    N.SetWindowPos(Handle, (IntPtr)(-1), wa.Right - w - m, wa.Bottom - h - m, w, h, 0x0010 | 0x0040);   // TOPMOST, NOACTIVATE, SHOWWINDOW
    Post("shown"); Log("peek " + w + "x" + h + " on " + s.DeviceName);
  }

  void Stage() {
    Unmin();
    Screen s = Target(); double k = Scale(s); Rectangle wa = s.WorkingArea; int m = (int)(14 * k);
    bool owner = OwnerInput();
    peekMode = false; ShowInTaskbar = true; SetNoActivate(false);  // ShowInTaskbar first, or the rebuilt window keeps the tool-window style: no taskbar button, no activation
    // NOTOPMOST so other apps can go over it; SWP_NOACTIVATE unless the owner asked for it with their own input
    N.SetWindowPos(Handle, (IntPtr)(-2), wa.Left + m, wa.Top + m, wa.Width - 2 * m, wa.Height - 2 * m, owner ? 0x0040u : 0x0040u | 0x0010u);
    if (owner) {
      ownerUntil = DateTime.MinValue;                                             // one owner open = one activation
      N.SetForegroundWindow(Handle); Activate();                                  // no synthetic keys
      if (!IsForeground()) N.SwitchToThisWindow(Handle, true);                    // the foreground lock said no: the owner asked, so switch to it
      try { web.Focus(); } catch { }
    }
    Post("shown"); Log("stage on " + s.DeviceName + (owner ? " (owner, activate)" : " (no activate)"));
  }

  bool IsForeground() { return N.GetForegroundWindow() == Handle; }

  // Did this open come from the owner's own input? Yes when: we are already the foreground window; an owner open
  // (shortcut / second start) arrived a moment ago; or the owner just clicked or typed on this window (the peek card).
  bool OwnerInput() {
    if (IsForeground()) return true;
    if (DateTime.UtcNow < ownerUntil) return true;
    try {
      N.LASTINPUTINFO li = new N.LASTINPUTINFO(); li.Size = Marshal.SizeOf(li);
      if (!N.GetLastInputInfo(ref li)) return false;
      uint idle = unchecked((uint)Environment.TickCount - li.Time);
      if (idle > 1500) return false;
      Point p; N.RECT r;
      if (!N.GetCursorPos(out p) || !N.GetWindowRect(Handle, out r)) return false;
      return p.X >= r.Left && p.X < r.Right && p.Y >= r.Top && p.Y < r.Bottom;
    } catch { return false; }
  }

  // ---- quiet report (every 2 s) ----
  void QuietReport() {
    int quns = 0;
    try { int qs; if (N.SHQueryUserNotificationState(out qs) == 0) quns = qs; } catch { }
    bool fs = false; string fg = "";
    try {
      IntPtr h = N.GetForegroundWindow();
      if (h != IntPtr.Zero) {
        int pid; N.GetWindowThreadProcessId(h, out pid);
        try { if (pid > 0) using (System.Diagnostics.Process pr = System.Diagnostics.Process.GetProcessById(pid)) fg = pr.ProcessName; } catch { }
        bool ours = pid == MyPid;
        if (!ours && h != N.GetShellWindow()) {
          System.Text.StringBuilder cls = new System.Text.StringBuilder(64); N.GetClassName(h, cls, 64);
          string c = cls.ToString();
          if (c != "WorkerW" && c != "Progman") {                                 // the desktop itself is not a full-screen app
            N.RECT r; N.MONITORINFO mi = new N.MONITORINFO(); mi.Size = Marshal.SizeOf(mi);
            if (N.GetWindowRect(h, out r) && N.GetMonitorInfo(N.MonitorFromWindow(h, 2), ref mi)) {
              bool covers = r.Left <= mi.Monitor.Left && r.Top <= mi.Monitor.Top && r.Right >= mi.Monitor.Right && r.Bottom >= mi.Monitor.Bottom;
              bool framed = (N.GetWindowLong(h, GWL_STYLE) & WS_CAPTION) == WS_CAPTION;
              fs = covers && !framed;
            }
          }
        }
      }
    } catch { }
    if (quns != lastQuns || (fs ? 1 : 0) != lastFull) {
      Log("quiet quns " + quns + " fullscreen " + (fs ? "1" : "0") + " fg " + fg);
      lastQuns = quns; lastFull = fs ? 1 : 0;
    }
    string body = "{\"quns\":" + quns + ",\"fullscreen\":" + (fs ? "true" : "false") + ",\"fg\":\"" + JsonText(fg) + "\"}";
    if (Interlocked.CompareExchange(ref quietBusy, 1, 0) != 0) return;           // the last post is still out
    ThreadPool.QueueUserWorkItem(delegate {
      try {
        System.Net.HttpWebRequest req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(QuietUrl);
        req.Method = "POST"; req.ContentType = "application/json"; req.Proxy = null; req.Timeout = 1500; req.KeepAlive = false;
        byte[] b = System.Text.Encoding.UTF8.GetBytes(body);
        req.ContentLength = b.Length;
        using (Stream st = req.GetRequestStream()) st.Write(b, 0, b.Length);
        using (System.Net.WebResponse resp = req.GetResponse()) { }
      } catch { }                                                                 // server down: the gate is busy by itself (no report)
      finally { Interlocked.Exchange(ref quietBusy, 0); }
    });
  }

  static string JsonText(string s) {
    System.Text.StringBuilder o = new System.Text.StringBuilder();
    foreach (char ch in s) {
      if (ch == '"' || ch == '\\') o.Append('\\').Append(ch);
      else if (ch < ' ') o.Append(' ');
      else o.Append(ch);
    }
    return o.ToString();
  }

  // stage size (same as Stage()) on the monitor the window is on now
  void StageBounds() {
    Screen s = Screen.FromHandle(Handle); double k = Scale(s); Rectangle wa = s.WorkingArea; int m = (int)(14 * k);
    N.SetWindowPos(Handle, (IntPtr)(-2), wa.Left + m, wa.Top + m, wa.Width - 2 * m, wa.Height - 2 * m, 0x0040);   // NOTOPMOST, SHOWWINDOW
  }

  // 'full' = a real maximize: the work area of the window's monitor, anchored at the top, taskbar still visible,
  // with the system animation. 'unfull' restores the stage size. WM_SIZE keeps 'full' in step when Windows does it
  // (Win+Up / Win+Down, drag to the top edge, drag a maximized window away).
  void Full(bool on) {
    if (peekMode) { Post("full:0"); return; }                                     // only the stage maximizes
    if (on) { full = true; Round(false); N.ShowWindow(Handle, 3); }               // SW_MAXIMIZE
    else if (N.IsZoomed(Handle)) N.ShowWindow(Handle, 9);                         // SW_RESTORE: back to the stage size
    else { full = false; Round(true); }
    Post(N.IsZoomed(Handle) ? "full:1" : "full:0"); Log(on ? "maximize" : "restore");
  }

  // keep 'full' in step with Windows (Win+Up / Win+Down, drag to the top, drag a maximized window away). Restored by Windows,
  // WinForms puts back a rect grown by the hidden frame, so the stage size is set again (not while the owner is dragging it).
  bool moving;
  void SyncZoom() {
    bool z = N.IsZoomed(Handle);
    if (z && !full) { full = true; Round(false); Post("full:1"); Log("maximized"); }
    else if (!z && full && !peekMode) { full = false; Round(true); Post("full:0"); Log("restored"); if (!moving) StageBounds(); }
  }

  // peek / hide leave the maximize first, without taking focus (Peek and HideAll keep their own geometry)
  void LeaveFull() {
    if (N.IsZoomed(Handle)) {
      N.WINDOWPLACEMENT wp = new N.WINDOWPLACEMENT(); wp.Length = Marshal.SizeOf(wp);
      if (N.GetWindowPlacement(Handle, ref wp)) { wp.ShowCmd = 4; wp.Flags = 0; N.SetWindowPlacement(Handle, ref wp); }   // SW_SHOWNOACTIVATE
    }
    if (!full) return; full = false; Round(true); Post("full:0");
  }

  void HideAll() {
    // Closed = minimized off screen and still on the taskbar (the user, Dec 18: the taskbar button must open Animus). Never activates anything.
    peekMode = true; ShowInTaskbar = true; SetNoActivate(false);   // ShowInTaskbar can rebuild the window: hiddenMin is set only once it is minimized
    N.SetWindowPos(Handle, (IntPtr)(-2), -32000, -32000, 0, 0, 0x0001 | 0x0010);   // NOTOPMOST, NOACTIVATE
    N.ShowWindow(Handle, 0); N.ShowWindow(Handle, 7); hiddenMin = true; Post("hidden");   // SW_HIDE then SW_SHOWMINNOACTIVE: the taskbar only re-reads the styles on a show
  }

  void Post(string m) { try { if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsString(m); } catch { } }

  // Some graphics drivers (virtual machines, remote desktop, old PCs) keep crashing the drawing part, which leaves a white window.
  // Then Animus starts itself once more and draws without the graphics card from then on. Delete the file to try the card again.
  public static bool StartAgain; public static bool AgainOpen;
  string SoftFile { get { return Path.Combine(dataDir, "no-graphics-card.txt"); } }
  bool DrawWithoutCard() {
    if (File.Exists(SoftFile)) return false;
    try { File.WriteAllText(SoftFile, "The graphics card kept failing on " + DateTime.Now + ". Delete this file to try it again."); } catch { return false; }
    Log("the graphics part failed 3 times, starting again without the graphics card"); StartAgain = true; AgainOpen = !peekMode; Application.Exit(); return true;
  }

  async void Init() {
    try {
      Directory.CreateDirectory(dataDir);
      CoreWebView2EnvironmentOptions opt = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required" + (File.Exists(SoftFile) ? " --disable-gpu" : ""));
      CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, dataDir, opt);
      await web.EnsureCoreWebView2Async(env);
      CoreWebView2 core = web.CoreWebView2;
      Log("webview2 " + env.BrowserVersionString);
      core.Settings.IsStatusBarEnabled = false;
      core.Settings.AreDefaultContextMenusEnabled = true;
      await core.AddScriptToExecuteOnDocumentCreatedAsync("window.showcaseHost = true;");
      core.WebMessageReceived += OnMessage;
      core.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs a) {
        a.Handled = true; try { if (a.Uri.StartsWith("http")) System.Diagnostics.Process.Start(a.Uri); } catch { }
      };
      core.NavigationCompleted += async delegate(object s, CoreWebView2NavigationCompletedEventArgs a) {
        Log("nav " + (a.IsSuccess ? "ok" : "fail " + a.WebErrorStatus));
        if (!a.IsSuccess) {                                                       // server not up yet: retry forever, 1 s doubling to 30 s
          int wait = 1000 << Math.Min(navTries, 5); if (wait > 30000) wait = 30000; navTries++;
          await System.Threading.Tasks.Task.Delay(wait); try { core.Navigate(url); } catch { }
        }
        else { navTries = 0; Post(glassOn ? "glass:on" : "glass:off"); if (full) Post("full:1"); if (!startClosed) { startClosed = true; if (peekMode && !hiddenMin) HideAll(); } }   // first load: closed, on the taskbar
      };
      core.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs f) {                                            // reload, at most 3 times a minute
        DateTime now = DateTime.UtcNow; crashes.RemoveAll(delegate(DateTime d) { return (now - d).TotalSeconds > 60; });
        if (crashes.Count >= 2 && f.ProcessFailedKind == CoreWebView2ProcessFailedKind.GpuProcessExited && DrawWithoutCard()) return;
        if (crashes.Count >= 3) { Log("webview process failed, not reloading (3 in a minute)"); return; }
        crashes.Add(now); Log("webview process failed, reloading"); try { core.Reload(); } catch { }
      };
      core.Navigate(url);
    } catch (Exception ex) {
      Log("init failed: " + ex.Message);
      // No WebView2 on this PC: show the same page in an Edge app window, or the normal browser, instead of nothing. Not at sign-in, when Animus only waits.
      if (url.IndexOf("#open=") > 0) {
        try { System.Diagnostics.Process.Start("msedge.exe", "--app=" + url); Log("opened in Edge instead"); }
        catch { try { System.Diagnostics.Process.Start(url); Log("opened in the browser instead"); } catch (Exception e2) { Log("could not open a browser: " + e2.Message); } }
      }
      Environment.Exit(2);
    }
  }

  void OnMessage(object s, CoreWebView2WebMessageReceivedEventArgs a) {
    string m = null; try { m = a.TryGetWebMessageAsString(); } catch { }
    if (m == null) return;
    string arg = ""; int i = m.IndexOf(':'); if (i > 0) { arg = m.Substring(i + 1); m = m.Substring(0, i); }
    switch (m) {
      case "peek": { LeaveFull(); Backdrop(false); string[] p = arg.Split(','); int w = 400, h = 300; if (p.Length == 2) { int.TryParse(p[0], out w); int.TryParse(p[1], out h); } Peek(w, h); break; }
      case "stage":
        if (!peekMode && N.IsZoomed(Handle)) { if (OwnerInput()) { ownerUntil = DateTime.MinValue; N.SetForegroundWindow(Handle); if (!IsForeground()) N.SwitchToThisWindow(Handle, true); } Post("shown"); break; }   // already open and maximized: keep it
        LeaveFull(); Backdrop(true); Stage(); break;
      case "owner": ownerUntil = DateTime.UtcNow.AddSeconds(5); break;          // the page got an owner open from the server (start.ps1)
      case "hide": LeaveFull(); HideAll(); Backdrop(false); break;
      case "full": Full(true); break;
      case "unfull": Full(false); break;
      case "glass": Post(glassOn ? "glass:on" : "glass:off"); break;
      case "drag": if (!peekMode) { N.ReleaseCapture(); N.SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)2, IntPtr.Zero); } break;   // maximized too: Windows restores it as you drag
      case "ping": Post("pong"); break;
    }
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == OpenMsg && OpenMsg != 0) {
      int si = (int)m.WParam.ToInt64();
      string sec = si > 0 && si < Sections.Length ? Sections[si] : "";
      ownerUntil = DateTime.UtcNow.AddSeconds(8);                                 // a second start = the owner's own launch
      Log("open request " + sec); Post(sec.Length > 0 ? "open:" + sec : "open"); return;
    }
    if (m.Msg == WM_MOUSEACTIVATE && peekMode) { m.Result = (IntPtr)MA_NOACTIVATE; return; }   // click the peek card without stealing focus
    if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero) {                      // no visible frame: the whole window is the page
      if (N.IsZoomed(Handle)) {                                                   // maximized: Windows overhangs by the frame, so fit the work area exactly
        N.MONITORINFO mi = new N.MONITORINFO(); mi.Size = Marshal.SizeOf(mi);
        if (N.GetMonitorInfo(N.MonitorFromWindow(Handle, 2), ref mi)) Marshal.StructureToPtr(mi.Work, m.LParam, false);
      }
      m.Result = IntPtr.Zero; return;
    }
    base.WndProc(ref m);
    if (m.Msg == 0x0231) moving = true;                                          // WM_ENTERSIZEMOVE
    else if (m.Msg == 0x0232) { moving = false; BeginInvoke((MethodInvoker)SyncZoom); }   // WM_EXITSIZEMOVE
    else if (m.Msg == WM_SIZE && IsHandleCreated && hiddenMin && ((int)m.WParam.ToInt64() == SIZE_RESTORED || (int)m.WParam.ToInt64() == SIZE_MAXIMIZED)) {
      hiddenMin = false; ownerUntil = DateTime.UtcNow.AddSeconds(5); Log("open from the taskbar"); Post("open");   // the user clicked the taskbar button
    }
    else if (m.Msg == WM_SIZE && IsHandleCreated) BeginInvoke((MethodInvoker)SyncZoom);             // after the size settles (WinForms sends a few on the way)
    if (m.Msg == WM_ACTIVATE) Post((((int)m.WParam.ToInt64()) & 0xFFFF) != 0 ? "active" : "inactive");
  }
}

static class Program {
  [STAThread]
  static int Main(string[] args) {
    try { N.SetCurrentProcessExplicitAppUserModelID("Animus.App"); } catch { }   // one Animus group on the taskbar
    string url = "http://127.0.0.1:8774/", monitor = "left", section = "", glass = "acrylic"; uint tint = 0x33F8FAFC;   // cool white, low alpha
    for (int ai = 0; ai < args.Length; ai++) {
      string a = args[ai];
      if (a.StartsWith("--url=")) url = a.Substring(6);
      else if (a.StartsWith("--monitor=")) monitor = a.Substring(10).ToLowerInvariant();
      else if (a.StartsWith("--tint=")) uint.TryParse(a.Substring(7), System.Globalization.NumberStyles.HexNumber, null, out tint);
      else if (a.StartsWith("--glass=")) { string g = a.Substring(8).Trim().ToLowerInvariant(); if (g == "acrylic" || g == "blur" || g == "tint" || g == "off") glass = g; }
      else if (a.StartsWith("--section=")) section = a.Substring(10);
      else if (a == "--section" && ai + 1 < args.Length) section = args[++ai];
    }
    int sectionIndex = Array.IndexOf(ShowcaseForm.Sections, section.Trim().ToLowerInvariant());
    if (sectionIndex < 0) sectionIndex = 0;   // unknown name: plain open
    try { if (!N.SetProcessDpiAwarenessContext((IntPtr)(-4))) N.SetProcessDPIAware(); } catch { N.SetProcessDPIAware(); }
    ShowcaseForm.OpenMsg = N.RegisterWindowMessage("AnimaShowcaseOpen");
    bool first;
    using (Mutex mx = new Mutex(true, "Local\\AnimaShowcaseHost", out first)) {
      if (!first) { N.AllowSetForegroundWindow(-1); N.PostMessage((IntPtr)0xFFFF, ShowcaseForm.OpenMsg, (IntPtr)sectionIndex, IntPtr.Zero); return 0; }
      if (sectionIndex > 0 && url.IndexOf('#') < 0) url += "#open=" + ShowcaseForm.Sections[sectionIndex];
      Application.EnableVisualStyles();
      Application.Run(new ShowcaseForm(url, monitor, tint, glass, sectionIndex > 0));
    }
    if (ShowcaseForm.StartAgain) {
      string line = ""; foreach (string a in args) line += "\"" + a + "\" ";
      if (ShowcaseForm.AgainOpen && sectionIndex <= 0) line += "--section=feed";
      try { System.Diagnostics.Process.Start(Application.ExecutablePath, line.Trim()); } catch { }
    }
    return 0;
  }
}
