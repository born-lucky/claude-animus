// ClaudePointer v4 (Dec 21): the bring-upper as a SIT-REP card in Animus icy glass. Nothing is forced on screen:
//  the card says what needs you and the steps, with buttons Approve / Deny / Open / Later. Approve presses the real
//  Allow button for you (UI Automation) - ONLY after a real, physical click on the card (injected clicks are refused,
//  so no agent or script can approve through it). Every action is logged to kotone\approvals.log.
// v3 look: no circles, no ripples.
//  - Task card, top centre of the MAIN monitor: "NEEDS YOU" chip, what to do, what it is, numbered steps,
//    and the task list of everything else waiting on you.
//  - Highlight: a glass rounded frame hugging the exact button (UI Automation rectangle) with a "Click Allow" tag.
//  - A thin icy glow around the main monitor while something needs you.
// Click-through, never takes focus, local only (no model calls).
// http://127.0.0.1:8767
//   /ask?name=<chat or project>[&link=claude://claude.ai/code/session_..]   read-only, JSON: the waiting questions the card would show
//   /sign?id=&title=&chat=&preview=<png>&out=<png in %TEMP%>   signature card for one document (see scripts/sign.ps1)
//   /need?title=&chat=&sub=&steps=a|b|c&also=x|y&secs=&id=&hwnd=&actions=approve|deny|open|later&open=link:<url>|claude:<name>|hwnd
//                                                           show / update the card (title alone also works; old text= too)
//                                                           with ask=<chat or project>: the question card (AskCard.cs) with the real question and an answer box
//   /done[?id=]                                             hide the card (only if it is that id)
//   /last                                                   the last action taken on a card (JSON), for the caller's log
//   /point?x=&y=&w=&h=&secs=&label=                         highlight (x,y = centre; w,h = button size, optional)
//   /hide                                                   hide everything
// ClaudePointer.exe --render <png>   proof sheet of the card + highlight over dark, light and busy backdrops, then exits.
// Build: csc /nologo /target:winexe /out:ClaudePointer.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll
//        /r:<Framework64>\v4.0.30319\WPF\UIAutomationClient.dll /r:<...>\WPF\UIAutomationTypes.dll /r:<...>\WPF\WindowsBase.dll ClaudePointer.cs AskWindow.cs AskCard.cs
using System; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging; using System.Drawing.Text; using System.Linq; using System.Windows.Forms; using System.Net; using System.Threading; using System.Runtime.InteropServices; using System.Windows.Automation; using System.Collections.Generic;

public class Layer : Form {
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, ref Point pd, ref Size sz, IntPtr src, ref Point ps, int key, ref BLEND b, int flags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h); [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc); [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o); [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND { public byte op, flags, alpha, fmt; }
  public Layer(){ FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x8000000 | 0x8; return c; } }
  protected override bool ShowWithoutActivation { get { return true; } }
  public void Push(Bitmap bmp, Rectangle where, double alpha){
    if (!IsHandleCreated) CreateHandle(); if (!Visible) Show(); Bounds = where;
    IntPtr scr = GetDC(IntPtr.Zero), mem = CreateCompatibleDC(scr), hb = bmp.GetHbitmap(Color.FromArgb(0)), old = SelectObject(mem, hb);
    var size = new Size(bmp.Width, bmp.Height); var src = new Point(0, 0); var dst = new Point(where.X, where.Y);
    var bl = new BLEND { op = 0, flags = 0, alpha = (byte)(255 * Math.Max(0, Math.Min(1, alpha))), fmt = 1 };
    UpdateLayeredWindow(Handle, scr, ref dst, ref size, mem, ref src, 0, ref bl, 2);
    SelectObject(mem, old); DeleteObject(hb); DeleteDC(mem); ReleaseDC(IntPtr.Zero, scr);
    SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
  }
}

// The card's own window: clickable (no WS_EX_TRANSPARENT) but it never takes focus, so typing is never stolen.
public class CardLayer : Layer {
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle &= ~0x20; return c; } }
  protected override void WndProc(ref Message m){ if (m.Msg == 0x21) { m.Result = (IntPtr)3; return; } base.WndProc(ref m); }   // WM_MOUSEACTIVATE -> MA_NOACTIVATE
}

public class ClaudePointer : Form {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  // ---- colours: Animus icy glass. Every colour of this file is in this block. ----
  static readonly Color Ice = Color.FromArgb(0x4F, 0xA3, 0xE0);      // accent: chip, frame, highlight, step numbers
  static readonly Color IceSoft = Color.FromArgb(0xBF, 0xE2, 0xFA);  // inner glow, soft fills
  static readonly Color Ink = Color.FromArgb(0x1E, 0x29, 0x33);      // text (cool charcoal), outer hairline
  static readonly Color InkDim = Color.FromArgb(0x55, 0x66, 0x75);   // second lines
  static readonly Color Glass = Color.White;                         // glass body, border, gloss band
  static readonly Color Shade = Color.FromArgb(0x0A, 0x1A, 0x2A);    // shadows only
  const int GlassTopA = 248, GlassBotA = 240;                        // near-opaque glass (Windows transparency is off on this PC)
  const int BorderA = 230, InnerGlowA = 70, HairA = 40;
  // ----
  static string Fam(string want, string fallback){ return new InstalledFontCollection().Families.Any(f => f.Name == want) ? want : fallback; }
  static readonly string Display = Fam("Segoe UI Variable Display", "Segoe UI"), TextF = Fam("Segoe UI Variable Text", "Segoe UI");
  volatile int tx = -99999, ty = -99999, tw = 0, th = 0; volatile string label = "", title = "", chat = "", sub = "", steps = "", also = "", cid = "", actions = "", openSpec = "", note = ""; volatile int chwnd = 0, hover = -1, cpid = 0; 
  RectangleF[] btnRects = new RectangleF[0]; string[] btnIds = new string[0]; Rectangle cardAt; readonly Dictionary<string, DateTime> snooze = new Dictionary<string, DateTime>(); volatile string lastAction = "{}";
  DateTime needUntil = DateTime.MinValue, needAt = DateTime.MinValue, needOff = DateTime.MinValue, until = DateTime.MinValue, pointAt = DateTime.MinValue, start = DateTime.Now;
  CardLayer card = new CardLayer(); Layer frame = new Layer(), mark = new Layer(); bool frameDrawn = false; string frameKey = "", cardKey = ""; Bitmap cardBmp; System.Windows.Forms.Timer t;
  [STAThread] public static void Main(string[] args){ SetProcessDPIAware();
    if (args.Length >= 2 && args[0] == "--render-ask") { RenderAsk(args[1]); return; }
    if (args.Length >= 2 && args[0] == "--test-card") { TestCard(args[1]); return; }
    if (args.Length >= 2 && args[0] == "--render") { try { RenderProof(args[1]); } catch (Exception ex) { try { System.IO.File.WriteAllText(args[1] + ".error.txt", ex.ToString()); } catch { } Environment.Exit(1); } return; }
    Application.EnableVisualStyles(); var f = new ClaudePointer(); var fh = f.Handle; f.MakeCards(); f.Listen(); Application.Run(f); }
  public ClaudePointer(){ FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; Opacity = 0; Size = new Size(1, 1); StartPosition = FormStartPosition.Manual; Location = new Point(-32000, -32000);
    t = new System.Windows.Forms.Timer { Interval = 33 }; t.Tick += (s, e) => { try { Tick(); } catch { } }; t.Start();
    card.MouseMove += (s, e) => { int h = HitBtn(e.Location); if (h != hover) { hover = h; card.Cursor = h >= 0 ? Cursors.Hand : Cursors.Default; } };
    card.MouseLeave += (s, e) => { hover = -1; };
    card.MouseUp += (s, e) => { if (e.Button == MouseButtons.Left) { int h = HitBtn(e.Location); if (h >= 0 && h < btnIds.Length) Clicked(btnIds[h]); } };
    hookProc = HookCb; hook = SetWindowsHookEx(14, hookProc, GetModuleHandle(null), 0); }
  // ---- real-click guard: a low-level mouse hook sees whether the button press came from a real mouse or was injected
  //      (SendInput / any agent). Approve, Deny and Open only act on a real press made in the last 2 s.
  delegate IntPtr LLProc(int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, LLProc fn, IntPtr mod, uint tid);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
  [StructLayout(LayoutKind.Sequential)] struct MSLL { public int x, y; public uint data, flags, time; public IntPtr extra; }
  LLProc hookProc; IntPtr hook; volatile bool downInjected = true; DateTime downAt = DateTime.MinValue;
  IntPtr HookCb(int code, IntPtr w, IntPtr l){ if (code >= 0 && (int)w == 0x201) { var m = (MSLL)Marshal.PtrToStructure(l, typeof(MSLL)); downInjected = (m.flags & 3) != 0; downAt = DateTime.Now; } return CallNextHookEx(hook, code, w, l); }
  int HitBtn(Point p){ var r = btnRects; for (int i = 0; i < r.Length; i++) if (r[i].Contains(p)) return i; return -1; }
  static readonly string Home = AppDomain.CurrentDomain.BaseDirectory;
  static void AppLog(string m){ try { System.IO.File.AppendAllText(System.IO.Path.Combine(Home, "approvals.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + m + Environment.NewLine); } catch { } }
  static string J(string v){ return "\"" + (v ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "\\n").Replace("\t", " ") + "\""; }
  void Clicked(string act){
    if (downInjected || (DateTime.Now - downAt).TotalSeconds > 2) { note = "That click did not come from your mouse, so nothing was done."; AppLog("REFUSED injected click: " + act + " | " + chat + " | " + title); return; }
    string id = cid, ch = chat, tt = title, spec = openSpec; IntPtr h = (IntPtr)chwnd; int tpid = cpid;
    if (act == "later") { lock (snooze) snooze[id] = DateTime.Now.AddMinutes(10); needUntil = DateTime.MinValue; Done(act, "ok", id, ch, tt, "snoozed 10 min"); return; }
    note = act == "approve" ? "Approving..." : act == "deny" ? "Denying..." : "Opening...";
    var th = new Thread(() => { string res, why; try { res = tpid > 0 && (act == "approve" || act == "deny") ? TermAnswer(act, tpid, h, out why) : Act(act, h, spec, out why); } catch (Exception ex) { res = "fail"; why = ex.GetType().Name + ": " + ex.Message; }
      if (res == "ok") { needUntil = DateTime.MinValue; note = ""; } else note = "Could not do it: " + why + ". Use Open it and answer it yourself.";
      Done(act, res, id, ch, tt, why); });
    th.IsBackground = true; th.SetApartmentState(ApartmentState.MTA); th.Start();
  }
  // ---- the question card and the signature card ----
  AskCard askCard; SignCard signCard; DateTime askUntil = DateTime.MinValue;
  bool RealClick(){ return !downInjected && (DateTime.Now - downAt).TotalSeconds <= 2; }
  void MakeCards(){ askCard = new AskCard { RealClick = RealClick }; signCard = new SignCard { RealClick = RealClick };
    askCard.OnLater = () => { lock (snooze) foreach (var nid in askCard.Needs) snooze[nid] = DateTime.Now.AddMinutes(10); Done("later", "ok", askCard.Id, "", "question", "snoozed 10 min"); };
    askCard.OnRefuse = s => AppLog("REFUSED on the question card | " + s);
    askCard.OnOpen = it => { string spec = it.Url.Length > 0 && !it.Url.Contains("thread=") ? "link:" + it.Url.Replace("https://", "claude://") : it.Open; var th = new Thread(() => { string why, res; try { res = Act("open", IntPtr.Zero, spec, out why); } catch (Exception ex) { res = "fail"; why = ex.Message; } AppLog("OPEN " + res + " | " + it.Where + " | " + why); }); th.SetApartmentState(ApartmentState.MTA); th.IsBackground = true; th.Start(); };
    askCard.OnResult = (act, res, it, why, last) => { AppLog(act.ToUpper() + " " + res + " | " + it.Where + " | " + why); if (res == "ok" && !askCard.Has(it.Need)) lastAction = Json(it.Need, act, res, why); }; }
  static string Json(string id, string act, string res, string why){ return "{\"id\":" + J(id) + ",\"action\":" + J(act) + ",\"result\":" + J(res) + ",\"why\":" + J(why) + ",\"at\":" + J(DateTime.Now.ToString("o")) + "}"; }
  void AskFlow(string id, string name, string open, double secs){
    askUntil = DateTime.Now.AddSeconds(secs); BeginInvoke((Action)(() => askCard.Begin(id)));
    var th = new Thread(() => AskWindow.Fetch(name, open.StartsWith("link:") ? open.Substring(5) : "", it => { it.Need = id; it.Open = open;
      if (it.Err.Length > 0) AppLog("READ fail | " + it.Where + " | " + it.Err);
      if (it.Err == "you already answered this one" || AskWindow.InGame() || DateTime.Now > askUntil) return;
      ThreadPool.QueueUserWorkItem(_ => { AskExplain.Fill(it); if (AskWindow.InGame() || DateTime.Now > askUntil) return; BeginInvoke((Action)(() => { askCard.Put(it); })); }); }));
    th.SetApartmentState(ApartmentState.MTA); th.IsBackground = true; th.Start(); }
  void Done(string act, string res, string id, string ch, string tt, string why){
    AppLog(act.ToUpper() + " " + res + " | " + ch + " | " + tt + " | " + why);
    lastAction = Json(id, act, res, why);
  }
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  static void Front(IntPtr h){ if (h == IntPtr.Zero) return; if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); }
  static IntPtr ClaudeApp(){ foreach (var p in System.Diagnostics.Process.GetProcessesByName("claude")) { try { if (p.MainWindowHandle != IntPtr.Zero && p.MainWindowTitle.Length > 0 && !p.MainModule.FileName.Contains("node_modules")) return p.MainWindowHandle; } catch { } } return IntPtr.Zero; }
  static bool IsClaudeApp(IntPtr h){ uint pid; GetWindowThreadProcessId(h, out pid); try { var p = System.Diagnostics.Process.GetProcessById((int)pid); return p.ProcessName == "claude" && !p.MainModule.FileName.Contains("node_modules"); } catch { return false; } }
  static AutomationElement FindBtn(IntPtr h, System.Text.RegularExpressions.Regex rx, System.Text.RegularExpressions.Regex not){
    var root = AutomationElement.FromHandle(h); AutomationElement best = null;
    foreach (AutomationElement b in root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button))) {
      string n = b.Current.Name ?? ""; if (b.Current.IsOffscreen || !rx.IsMatch(n) || (not != null && not.IsMatch(n))) continue; best = b; break; }
    return best; }
  static void GlideCursor(int x, int y, string label){
    try { var rq = (System.Net.HttpWebRequest)System.Net.WebRequest.Create("http://127.0.0.1:47811/move"); rq.Method = "POST"; rq.ContentType = "application/json"; rq.Headers.Add("X-Claude-Cursor", "1"); rq.Timeout = 1500; rq.Proxy = null;
      var body = System.Text.Encoding.UTF8.GetBytes("{\"x\":" + x + ",\"y\":" + y + ",\"agent\":\"Anima\",\"say\":" + J("Pressing " + label + " for you") + ",\"say_ms\":1800}");
      rq.ContentLength = body.Length; using (var st = rq.GetRequestStream()) st.Write(body, 0, body.Length); using (rq.GetResponse()) { } } catch { }
  }
  // ---- Claude Code in a terminal (Dec 21, the user: "make sure this is also working as good in Claude command line").
  // Approve = the key "1" (Yes, once), Deny = Esc, written straight into THAT session's console input (AttachConsole +
  // WriteConsoleInput): no focus, no keyboard, nothing typed anywhere else. Only while its session file says "waiting".
  [StructLayout(LayoutKind.Explicit, CharSet = CharSet.Unicode)] struct KeyRec {
    [FieldOffset(0)] public ushort EventType; [FieldOffset(4)] public int KeyDown; [FieldOffset(8)] public ushort Repeat; [FieldOffset(10)] public ushort VK;
    [FieldOffset(12)] public ushort Scan; [FieldOffset(14)] public char Ch; [FieldOffset(16)] public uint Ctrl; }
  [DllImport("kernel32.dll")] static extern bool FreeConsole(); [DllImport("kernel32.dll")] static extern bool AttachConsole(int pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFile(string n, uint acc, uint share, IntPtr sa, uint disp, uint flags, IntPtr tpl);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool WriteConsoleInput(IntPtr h, KeyRec[] recs, uint n, out uint written);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h); [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r); [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
  static readonly object conLock = new object();
  static string SessStatus(int pid){
    try { string f = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".claude", "sessions", pid + ".json");
      var m = System.Text.RegularExpressions.Regex.Match(System.IO.File.ReadAllText(f), "\"status\"\\s*:\\s*\"([a-z_]+)\""); return m.Success ? m.Groups[1].Value : ""; } catch { return ""; } }
  static string TermAnswer(string act, int pid, IntPtr h, out string why){
    if (SessStatus(pid) != "waiting") { why = "that terminal is not waiting for an answer any more"; return "fail"; }
    ushort vk = (ushort)(act == "approve" ? 0x31 : 0x1B); char ch = act == "approve" ? '1' : (char)27; string lbl = act == "approve" ? "Yes" : "No";
    RECT r; if (h != IntPtr.Zero && GetWindowRect(h, out r) && r.r > r.l) GlideCursor(r.l + Math.Min(160, (r.r - r.l) / 3), r.b - 70, lbl);
    var recs = new KeyRec[2]; ushort sc = (ushort)MapVirtualKey(vk, 0);
    recs[0] = new KeyRec { EventType = 1, KeyDown = 1, Repeat = 1, VK = vk, Scan = sc, Ch = ch }; recs[1] = recs[0]; recs[1].KeyDown = 0;
    lock (conLock) {
      FreeConsole();
      if (!AttachConsole(pid)) { why = "could not reach that terminal (error " + Marshal.GetLastWin32Error() + ")"; return "fail"; }
      try { IntPtr hin = CreateFile("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
        if (hin == new IntPtr(-1)) { why = "the terminal's input could not be opened"; return "fail"; }
        uint n; bool ok = WriteConsoleInput(hin, recs, 2, out n); CloseHandle(hin);
        if (!ok || n != 2) { why = "the key did not reach the terminal"; return "fail"; } }
      finally { FreeConsole(); } }
    for (int i = 0; i < 10; i++) { Thread.Sleep(200); if (SessStatus(pid) != "waiting") break; }
    why = "answered " + lbl + " in the terminal" + (SessStatus(pid) == "waiting" ? " (it still shows waiting)" : ""); return "ok";
  }
  // The one place anything is pressed for the user, and only from Clicked() after a real click on the card.
  static string Act(string act, IntPtr h, string spec, out string why){
    why = "";
    if (act == "approve" || act == "deny") {
      if (h == IntPtr.Zero || !IsWindow(h)) h = ClaudeApp();
      if (h == IntPtr.Zero || !IsWindow(h)) { why = "the chat window is gone"; return "fail"; }
      if (!IsClaudeApp(h)) { why = "this only presses buttons in the Claude app"; return "fail"; }
      var rx = new System.Text.RegularExpressions.Regex(act == "approve" ? "^(Allow|Yes|Approve)" : "^(Deny|No|Reject|Don.t allow)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
      var not = act == "approve" ? new System.Text.RegularExpressions.Regex("^Always", System.Text.RegularExpressions.RegexOptions.IgnoreCase) : null;
      var b = FindBtn(h, rx, not);
      if (b == null && spec.Length > 0) { string w2; Act("open", h, spec, out w2); for (int k = 0; k < 8 && b == null; k++) { Thread.Sleep(400); b = FindBtn(h, rx, not); } }   // the chat was not on screen: open it, then look again
      if (b == null) { why = "no " + (act == "approve" ? "Allow" : "Deny") + " button on screen any more"; return "fail"; }
      string name = b.Current.Name; object ip; if (!b.TryGetCurrentPattern(InvokePattern.Pattern, out ip)) { why = "the button cannot be pressed"; return "fail"; }
      // the user Dec 21 9:33: "I should see the cursor go and hit the button". Anima's Claude Cursor glides there first (<0.6 s),
      // then the press. If the cursor app is down, busy or in a game, the press still happens right away.
      try { var r = b.Current.BoundingRectangle; GlideCursor((int)(r.X + r.Width / 2), (int)(r.Y + r.Height / 2), name); } catch { }
      try { ((InvokePattern)ip).Invoke(); }
      catch { Thread.Sleep(300); b = FindBtn(h, rx, not); if (b == null || !b.TryGetCurrentPattern(InvokePattern.Pattern, out ip)) { why = "the button moved away before it could be pressed"; return "fail"; } ((InvokePattern)ip).Invoke(); }
      why = "pressed '" + name + "'"; return "ok"; }
    if (act == "open") {
      if (spec.StartsWith("link:")) { System.Diagnostics.Process.Start(spec.Substring(5)); Thread.Sleep(900); Front(ClaudeApp()); why = "opened the chat"; return "ok"; }
      if (spec.StartsWith("claude:")) { string nm = spec.Substring(7); IntPtr a = ClaudeApp(); if (a == IntPtr.Zero) { why = "the Claude app is not open"; return "fail"; }
        Front(a); var root = AutomationElement.FromHandle(a);
        foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, Condition.TrueCondition)) { string n = e.Current.Name ?? ""; var ct = e.Current.ControlType;
          if ((ct == ControlType.Button || ct == ControlType.Hyperlink) && n.StartsWith(nm) && !n.StartsWith("More options")) { object ip; if (e.TryGetCurrentPattern(InvokePattern.Pattern, out ip)) { ((InvokePattern)ip).Invoke(); why = "opened " + nm; return "ok"; } } }
        why = "brought the Claude app up"; return "ok"; }
      if (h != IntPtr.Zero && IsWindow(h)) { Front(h); why = "brought the window up"; return "ok"; }
      why = "nothing to open"; return "fail"; }
    why = "unknown action"; return "fail";
  }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80 | 0x8000000; return c; } }
  protected override bool ShowWithoutActivation { get { return true; } }
  static Rectangle MainScreen(){ return Screen.PrimaryScreen.Bounds; }
  static GraphicsPath RR(RectangleF r, float rad){ var p = new GraphicsPath(); float d = Math.Min(rad * 2, Math.Min(r.Width, r.Height)); p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p; }
  static GraphicsPath TagPath(RectangleF r, float cx, int tip, float rad){ var p = new GraphicsPath(); float d = rad * 2;
    p.AddArc(r.X, r.Y, d, d, 180, 90); if (tip < 0) { p.AddLine(cx - 9, r.Y, cx, r.Y - 10); p.AddLine(cx, r.Y - 10, cx + 9, r.Y); }
    p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); if (tip > 0) { p.AddLine(cx + 9, r.Bottom, cx, r.Bottom + 10); p.AddLine(cx, r.Bottom + 10, cx - 9, r.Bottom); }
    p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p; }
  static double Ease(double x){ x = Math.Max(0, Math.Min(1, x)); return 1 - Math.Pow(1 - x, 3); }
  // Icy glass: soft shadow outside, white body, one gloss band at the top, icy inner glow, white border, fine hairline.
  static void GlassFill(Graphics g, GraphicsPath path, RectangleF box, float bandMax, float rad){
    var st = g.Save(); g.SetClip(path, CombineMode.Exclude);
    for (int i = 12; i >= 1; i--) using (var sp = RR(new RectangleF(box.X - i, box.Y - i + 6, box.Width + 2 * i, box.Height + 2 * i), rad + i)) using (var sb = new SolidBrush(Color.FromArgb(5, Shade))) g.FillPath(sb, sp);
    using (var pen = new Pen(Color.FromArgb(HairA, Ink), 2f)) g.DrawPath(pen, path); g.Restore(st);
    using (var b = new LinearGradientBrush(new RectangleF(box.X, box.Y - 1, box.Width, box.Height + 2), Color.FromArgb(GlassTopA, Glass), Color.FromArgb(GlassBotA, Color.FromArgb(0xF2, 0xF8, 0xFD)), 90f)) g.FillPath(b, path);
    st = g.Save(); g.SetClip(path, CombineMode.Intersect);
    float bh = Math.Min(bandMax, box.Height * 0.38f); var band = new RectangleF(box.X, box.Y - 1, box.Width, bh + 1);
    using (var b = new LinearGradientBrush(band, Color.FromArgb(90, Glass), Color.FromArgb(0, Glass), 90f)) g.FillRectangle(b, band);
    using (var pen = new Pen(Color.FromArgb(InnerGlowA, IceSoft), 5f)) g.DrawPath(pen, path);
    g.Restore(st);
    using (var pen = new Pen(Color.FromArgb(BorderA, Glass), 1.4f)) g.DrawPath(pen, path);
  }
  static string[] Split(string s){ return (s ?? "").Split('|').Select(x => x.Trim()).Where(x => x.Length > 0).ToArray(); }

  void Tick(){
    var now = DateTime.Now; double p = (now - start).TotalSeconds;
    bool need = now < needUntil && title.Length > 0;
    if (need) { needOff = now; DrawCard((now - needAt).TotalMilliseconds, 1, p); DrawFrame(Ease((now - needAt).TotalMilliseconds / 420.0)); }
    else { double gone = (now - needOff).TotalMilliseconds; if (gone < 260 && title.Length > 0) { DrawCard(9999, 1 - gone / 260.0, p); DrawFrame(1 - gone / 260.0); } else { if (card.Visible) card.Hide(); if (frame.Visible) frame.Hide(); frameDrawn = false; } }
    if (askCard != null) { askCard.Shift(need ? cardAt.Bottom - Pad + 8 : 18); if (askCard.Visible && now > askUntil && !askCard.HasDraft) askCard.PutAway(false); }
    if (now < until) DrawMark((now - pointAt).TotalMilliseconds, p); else if (mark.Visible) mark.Hide();
  }

  // ---- the task card ----
  const int Pad = 28;
  static string BtnLabel(string a){ return a == "approve" ? "Approve" : a == "deny" ? "Deny" : a == "open" ? "Open it" : a == "later" ? "Later" : a; }
  static Bitmap CardBmp(string title, string chat, string sub, string[] steps, string[] also, int screenW){ RectangleF[] r; return CardBmp(title, chat, sub, steps, also, screenW, new string[0], -1, "", out r); }
  static Bitmap CardBmp(string title, string chat, string sub, string[] steps, string[] also, int screenW, string[] acts, int hoverIdx, string note, out RectangleF[] rects){
    int W = Math.Min(760, screenW - 120), inner = W - 2 * 30;
    using (var fChip = new Font(TextF, 9f, FontStyle.Bold, GraphicsUnit.Point)) using (var fChat = new Font(TextF, 10.5f, FontStyle.Regular, GraphicsUnit.Point))
    using (var fT = new Font(Display, 22f, FontStyle.Bold, GraphicsUnit.Point)) using (var fS = new Font(TextF, 11f, FontStyle.Regular, GraphicsUnit.Point))
    using (var fStep = new Font(TextF, 12f, FontStyle.Regular, GraphicsUnit.Point)) using (var fNum = new Font(TextF, 10f, FontStyle.Bold, GraphicsUnit.Point))
    using (var fH = new Font(TextF, 9f, FontStyle.Bold, GraphicsUnit.Point)) using (var fA = new Font(TextF, 10.5f, FontStyle.Regular, GraphicsUnit.Point)) using (var fB = new Font(TextF, 11.5f, FontStyle.Bold, GraphicsUnit.Point)) {
      rects = new RectangleF[acts.Length]; float btnH = acts.Length > 0 ? 40 : 0, noteH = 0;
      string chip = "NEEDS YOU"; SizeF sChip, sT, sS = SizeF.Empty; var stepH = new float[steps.Length]; float alsoH = 0;
      using (var m = new Bitmap(1, 1)) using (var g0 = Graphics.FromImage(m)) {
        sChip = g0.MeasureString(chip, fChip); sT = g0.MeasureString(title, fT, inner); if (sub.Length > 0) sS = g0.MeasureString(sub, fS, inner);
        for (int i = 0; i < steps.Length; i++) stepH[i] = g0.MeasureString(steps[i], fStep, inner - 40).Height;
        if (also.Length > 0) alsoH = g0.MeasureString("x", fA).Height * Math.Min(also.Length, 4) + g0.MeasureString("x", fH).Height + 18;
        if (note.Length > 0) noteH = g0.MeasureString(note, fA, inner).Height + 8; }
      float h = 24 + sChip.Height + 8 + 12 + sT.Height + (sub.Length > 0 ? 4 + sS.Height : 0) + (steps.Length > 0 ? 16 + stepH.Sum() + 10 * steps.Length : 0) + (btnH > 0 ? 18 + btnH : 0) + noteH + alsoH + 24;
      int bw = W + Pad * 2, bh = (int)h + Pad * 2;
      var bmp = new Bitmap(bw, bh, PixelFormat.Format32bppPArgb);
      using (var g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit; g.Clear(Color.Transparent);
        var box = new RectangleF(Pad, Pad, W, h);
        using (var cp = RR(box, 22)) GlassFill(g, cp, box, 26f, 22);
        // accent rule on the left edge (a straight bar, not a dot)
        using (var bar = RR(new RectangleF(box.X + 12, box.Y + 22, 4, h - 44), 2)) using (var b = new SolidBrush(Color.FromArgb(200, Ice))) g.FillPath(b, bar);
        float x = box.X + 30, y = box.Y + 24;
        var chipR = new RectangleF(x, y, sChip.Width + 14, sChip.Height + 6);
        using (var cpth = RR(chipR, 6)) using (var b = new SolidBrush(Ice)) g.FillPath(b, cpth);
        using (var b = new SolidBrush(Glass)) g.DrawString(chip, fChip, b, x + 7, y + 3);
        if (chat.Length > 0) using (var b = new SolidBrush(InkDim)) g.DrawString(chat, fChat, b, new RectangleF(chipR.Right + 10, y + 2, inner - chipR.Width - 10, sChip.Height + 6), new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap });
        y += sChip.Height + 6 + 12;
        using (var b = new SolidBrush(Ink)) g.DrawString(title, fT, b, new RectangleF(x, y, inner, sT.Height + 2)); y += sT.Height;
        if (sub.Length > 0) { y += 4; using (var b = new SolidBrush(InkDim)) g.DrawString(sub, fS, b, new RectangleF(x, y, inner, sS.Height + 2)); y += sS.Height; }
        if (steps.Length > 0) { y += 16;
          for (int i = 0; i < steps.Length; i++) {
            var nr = new RectangleF(x, y + 1, 24, 22);
            using (var np = RR(nr, 7)) { using (var b = new SolidBrush(Color.FromArgb(40, Ice))) g.FillPath(b, np); using (var pen = new Pen(Color.FromArgb(150, Ice), 1.2f)) g.DrawPath(pen, np); }
            using (var b = new SolidBrush(Ink)) g.DrawString((i + 1).ToString(), fNum, b, nr, new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center });
            using (var b = new SolidBrush(Ink)) g.DrawString(steps[i], fStep, b, new RectangleF(x + 36, y, inner - 40, stepH[i] + 2));
            y += stepH[i] + 10; } }
        if (acts.Length > 0) { y += 18; float bx = x;
          for (int i = 0; i < acts.Length; i++) {
            string lab = BtnLabel(acts[i]); float bwid = g.MeasureString(lab, fB).Width + 34; var br = new RectangleF(bx, y, bwid, btnH); rects[i] = br;
            bool primary = acts[i] == "approve", hov = i == hoverIdx;
            using (var bp = RR(br, 12)) {
              if (primary) { using (var b = new LinearGradientBrush(br, Color.FromArgb(hov ? 255 : 235, Color.FromArgb(0x6A, 0xB8, 0xF0)), Color.FromArgb(hov ? 255 : 235, Ice), 90f)) g.FillPath(b, bp);
                using (var pen = new Pen(Color.FromArgb(220, Glass), 1.4f)) g.DrawPath(pen, bp); }
              else { using (var b = new SolidBrush(Color.FromArgb(hov ? 70 : 28, Ice))) g.FillPath(b, bp); using (var pen = new Pen(Color.FromArgb(hov ? 230 : 150, Ice), 1.4f)) g.DrawPath(pen, bp); } }
            using (var b = new SolidBrush(primary ? Glass : Ink)) g.DrawString(lab, fB, b, br, new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center });
            bx += bwid + 10; }
          y += btnH; }
        if (note.Length > 0) { y += 8; using (var b = new SolidBrush(InkDim)) g.DrawString(note, fA, b, new RectangleF(x, y, inner, noteH)); y += noteH - 8; }
        if (also.Length > 0) { y += 8;
          using (var pen = new Pen(Color.FromArgb(60, Ice), 1f)) g.DrawLine(pen, x, y, x + inner, y); y += 10;
          string head = "ALSO WAITING ON YOU (" + also.Length + ")";
          using (var b = new SolidBrush(InkDim)) g.DrawString(head, fH, b, x, y); y += g.MeasureString(head, fH).Height + 2;
          for (int i = 0; i < Math.Min(also.Length, 4); i++) { using (var b = new SolidBrush(Ink)) g.DrawString("\u2013  " + also[i], fA, b, new RectangleF(x, y, inner, 22), new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap }); y += g.MeasureString("x", fA).Height; } }
      }
      return bmp; }
  }
  void DrawCard(double ms, double fade, double p){
    var scr = MainScreen(); double e = Ease(ms / 380.0);
    string key = title + "\n" + chat + "\n" + sub + "\n" + steps + "\n" + also + "\n" + actions + "\n" + hover + "\n" + note + "\n" + scr;
    if (cardBmp == null || key != cardKey) { if (cardBmp != null) cardBmp.Dispose(); RectangleF[] r; var acts = Split(actions); cardBmp = CardBmp(title, chat, sub, Split(steps), Split(also), scr.Width, acts, hover, note, out r); btnRects = r; btnIds = acts; cardKey = key; }
    int bx = scr.X + (scr.Width - cardBmp.Width) / 2, by = scr.Y + 18 - Pad + (int)((1 - e) * -30);
    cardAt = new Rectangle(bx, by, cardBmp.Width, cardBmp.Height);
    card.Push(cardBmp, cardAt, Math.Min(1, ms / 220.0) * fade);
  }

  // ---- a thin icy glow around the main monitor while something needs you. Drawn once, then only faded. ----
  Bitmap frameBmp;
  void DrawFrame(double alpha){
    var scr = MainScreen(); string key = scr.ToString();
    if (frameBmp == null || frameKey != key) { frameKey = key; if (frameBmp != null) frameBmp.Dispose(); frameBmp = new Bitmap(scr.Width, scr.Height, PixelFormat.Format32bppPArgb);
      using (var g = Graphics.FromImage(frameBmp)) { g.Clear(Color.Transparent);
        for (int i = 0; i < 22; i++) { int a = (int)(90 * Math.Pow(1 - i / 22.0, 2.4)); using (var pen = new Pen(Color.FromArgb(a, Ice), 1f)) g.DrawRectangle(pen, i, i, scr.Width - 1 - 2 * i, scr.Height - 1 - 2 * i); }
        using (var pen = new Pen(Color.FromArgb(200, Ice), 2f)) g.DrawRectangle(pen, 1, 1, scr.Width - 3, scr.Height - 3); }
      frameDrawn = false; }
    if (frameDrawn && alpha >= 1 && frame.Visible) return;
    frame.Push(frameBmp, scr, alpha); frameDrawn = alpha >= 1;
  }

  // ---- highlight: glass frame hugging the button + a tag that says what to click ----
  const int M = 60;   // room around the button for glow and tag
  static Bitmap MarkBmp(int w, int h, string lab, double ms, double p, bool tagBelow, out int ox, out int oy){
    w = Math.Max(w, 44); h = Math.Max(h, 28);
    using (var fL = new Font(TextF, 12f, FontStyle.Bold, GraphicsUnit.Point)) {
      SizeF sL; using (var m = new Bitmap(1, 1)) using (var g0 = Graphics.FromImage(m)) sL = lab.Length > 0 ? g0.MeasureString(lab, fL) : SizeF.Empty;
      float tagW = sL.Width + 30, tagH = sL.Height + 12;
      int bw = (int)Math.Max(w + 2 * M, tagW + 40), bh = h + 2 * M + (int)tagH + 16;
      ox = (bw - w) / 2; oy = tagBelow ? M : M + (int)tagH + 16;
      var bmp = new Bitmap(bw, bh, PixelFormat.Format32bppPArgb);
      using (var g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit; g.Clear(Color.Transparent);
        double e = Ease(ms / 360.0), pulse = 0.5 + 0.5 * Math.Sin(p * 3.0); float grow = (float)((1 - e) * 18);
        var r = new RectangleF(ox - 6 - grow, oy - 6 - grow, w + 12 + 2 * grow, h + 12 + 2 * grow); float rad = Math.Min(14, r.Height / 2);
        for (int i = 10; i >= 1; i--) using (var gp = RR(new RectangleF(r.X - i, r.Y - i, r.Width + 2 * i, r.Height + 2 * i), rad + i)) using (var pen = new Pen(Color.FromArgb((int)((6 + 10 * pulse) * (11 - i) / 5.0 * e), Ice), 2f)) g.DrawPath(pen, gp);
        using (var gp = RR(r, rad)) { using (var b = new SolidBrush(Color.FromArgb((int)(22 * e), Ice))) g.FillPath(b, gp);
          using (var pen = new Pen(Color.FromArgb((int)(255 * e), Ice), 3f)) g.DrawPath(pen, gp); }
        using (var gp = RR(new RectangleF(r.X - 3, r.Y - 3, r.Width + 6, r.Height + 6), rad + 3)) using (var pen = new Pen(Color.FromArgb((int)(220 * e), Glass), 1.4f)) g.DrawPath(pen, gp);
        if (lab.Length > 0) {
          float cx = ox + w / 2f, lx = cx - tagW / 2, ly = tagBelow ? r.Bottom + 16 + (float)(3 * Math.Sin(p * 3)) : r.Y - 16 - tagH - (float)(3 * Math.Sin(p * 3));
          var lr = new RectangleF(lx, ly, tagW, tagH);
          using (var tag = TagPath(lr, cx, tagBelow ? -1 : 1, 10)) GlassFill(g, tag, lr, 14f, 10);
          using (var b = new SolidBrush(Ink)) g.DrawString(lab, fL, b, lx + 15, ly + 6); } }
      return bmp; }
  }
  void DrawMark(double ms, double p){
    int w = tw > 0 ? tw : 44, h = th > 0 ? th : 28;
    var scr = Screen.FromPoint(new Point(tx, ty)).Bounds; bool below = ty + h / 2 + M + 60 < scr.Bottom - 10;
    int ox, oy; using (var bmp = MarkBmp(w, h, label, ms, p, below, out ox, out oy))
      mark.Push(bmp, new Rectangle(tx - w / 2 - ox, ty - h / 2 - oy, bmp.Width, bmp.Height), Math.Min(1, ms / 200.0));
  }

  // --render <png>: one settled card + highlight over dark, light and busy backdrops.
  static void RenderProof(string file){
    int pw = 860, ph = 760; var rnd = new Random(7); RectangleF[] pr;
    using (var sheet = new Bitmap(pw * 3, ph, PixelFormat.Format32bppArgb)) { using (var g = Graphics.FromImage(sheet)) {
        g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        for (int k = 0; k < 3; k++) { var area = new Rectangle(k * pw, 0, pw, ph); g.SetClip(area);
          if (k == 0) g.Clear(Color.FromArgb(24, 26, 30)); else if (k == 1) g.Clear(Color.FromArgb(244, 246, 248));
          else { g.Clear(Color.FromArgb(52, 60, 74)); using (var f = new Font("Consolas", 10f)) for (int i = 0; i < 46; i++) { var c = Color.FromArgb(255, rnd.Next(60, 250), rnd.Next(60, 250), rnd.Next(60, 250)); using (var b = new SolidBrush(c)) { if (i % 3 == 0) g.FillRectangle(b, area.X + rnd.Next(pw), rnd.Next(ph), rnd.Next(40, 220), rnd.Next(8, 60)); else g.DrawString("const result = await run(step);", f, b, area.X + rnd.Next(pw - 60) - 40, rnd.Next(ph)); } } }
          using (var a = CardBmp("Press Allow (PowerShell)", "Find why CS2 fps is low \u00b7 Claude app", "Wants to run: Get-Process | Sort-Object CPU -Descending | Select -First 10",
              new[] { "Read what it wants to run.", "Approve lets it run once. Deny stops it.", "Open it to look first." }, new[] { "VTUBER CLAUDE PROJECT (2 threads)", "TTS setup with Twitch login" }, pw + 120, new[] { "approve", "deny", "open", "later" }, k == 1 ? 0 : -1, "", out pr)) g.DrawImage(a, area.X + (pw - a.Width) / 2, 0);
          // a fake Allow button and its highlight
          var btn = new Rectangle(area.X + pw / 2 - 40, 610, 80, 32);
          using (var b = new SolidBrush(Color.FromArgb(230, 230, 236))) g.FillRectangle(b, btn); using (var f = new Font("Segoe UI", 10f)) using (var b = new SolidBrush(Color.Black)) g.DrawString("Allow", f, b, btn.X + 20, btn.Y + 6);
          int ox, oy; using (var a = MarkBmp(btn.Width, btn.Height, "Click Allow", 9999, 0.3, false, out ox, out oy)) g.DrawImage(a, btn.X - ox, btn.Y - oy);
          g.ResetClip(); } }
      sheet.Save(file, ImageFormat.Png); }
  }

  // --render-ask <png>: the question card with sample text, drawn off screen.
  // --test-card <txt>: the card's own rules with a fake sender: nothing is read, sent or shown on the screen
  static void TestCard(string file){ Application.EnableVisualStyles(); var o = new List<string>(); Action<string, bool> t = (n, ok) => o.Add((ok ? "PASS " : "FAIL ") + n);
    var sent = new List<string>(); string reply = "ok"; var log = new List<string>(); bool real = true; var k = new AskCard { TopOffset = -5000, RealClick = () => real, OnRefuse = log.Add }; k.Sender = (i, a, p) => { sent.Add(i.Chat + "=" + a); return new[] { reply, reply == "ok" ? "sent" : "the chat box is not there" }; };
    Func<string, AskItem> mk = n => new AskItem { Url = n, Chat = n, Need = n, Question = "Q " + n + "?", Text = "Text " + n }; Action pump = () => { for (int i = 0; i < 25; i++) { Application.DoEvents(); Thread.Sleep(10); } };
    k.Begin("a"); k.Put(mk("a")); k.Typed = "half an answer"; k.Begin("b"); t("typing survives a second request", k.Visible && k.Typed == "half an answer" && k.Showing == "a"); k.Put(mk("b")); t("second question joins", k.Typed == "half an answer" && k.Showing == "a" && k.Has("b"));
    real = false; k.Press("Send"); pump(); t("refused click says so, keeps text, is logged", sent.Count == 0 && k.Note.Length > 0 && k.Typed == "half an answer" && log.Count == 1); real = true;
    reply = "fail"; k.Press("Send"); pump(); t("failed send says so and keeps text", sent.Count == 1 && k.Note.Contains("chat box") && k.Typed == "half an answer"); reply = "ok"; k.Press("Send"); pump(); t("send goes to the right chat, next one shows", sent.Last() == "a=half an answer" && k.Showing == "b" && k.Typed == "");
    k.Press("Later"); pump(); k.Put(mk("b")); t("put away stays away", !k.Visible); k.Begin("c"); k.Put(mk("c")); t("next request opens fresh", k.Visible && k.Showing == "c" && !k.Has("b")); k.Begin("d"); k.Drop("c"); t("finished request leaves", !k.Visible); k.Put(mk("d")); t("a request still being read is not lost", k.Visible && k.Showing == "d");
    k.Typed = "yes"; k.Press("Send"); pump(); t("last one confirms before it closes", k.Visible && k.Note.StartsWith("Sent to")); for (int i = 0; i < 10; i++) pump(); t("then closes", !k.Visible); System.IO.File.WriteAllLines(file, o.ToArray()); }
  static void RenderAsk(string file){ Application.EnableVisualStyles(); var k = new AskCard { TopOffset = -5000 }; var it = new AskItem { Url = "x", Chat = "Trip planner", Project = "Summer", Question = "Which city should I plan around first?", Head = "Which city should your summer trip start in?", Plain = "This chat is planning your summer trip and has compared the three routes you gave it. It needs you to choose the first city, because the flights and dates depend on it. Lisbon has the cheapest flights and Kyoto has to be booked now. Once you answer, it will plan the days and show you the cost.", Text = "I compared the three routes you gave me.\n\u2022 Lisbon: cheapest flights, warm by May\n\u2022 Kyoto: best in early April, needs booking now\nWhich city should I plan around first?" }; k.Put(it); k.Put(new AskItem { Url = "y", Chat = "Other" }); Application.DoEvents(); using (var b = new Bitmap(k.Width, k.Height)) { k.DrawToBitmap(b, new Rectangle(0, 0, k.Width, k.Height)); b.Save(file, ImageFormat.Png); } }

  static System.Collections.Specialized.NameValueCollection Q(string raw){ var o = new System.Collections.Specialized.NameValueCollection(); int i = raw.IndexOf('?'); if (i < 0) return o;
    foreach (var kv in raw.Substring(i + 1).Split('&')) { int e = kv.IndexOf('='); if (e <= 0) continue; try { o[Uri.UnescapeDataString(kv.Substring(0, e))] = Uri.UnescapeDataString(kv.Substring(e + 1).Replace('+', ' ')); } catch { } } return o; }
  void Listen(){ var thr = new Thread(() => { var l = new HttpListener(); l.Prefixes.Add("http://127.0.0.1:" + (Environment.GetEnvironmentVariable("KOTONE_POINTER_PORT") ?? "8767") + "/"); l.Start();
    while (true) { try { var c = l.GetContext(); var q = Q(c.Request.RawUrl); string path = c.Request.Url.AbsolutePath;
      if (path == "/hide") { until = DateTime.MinValue; needUntil = DateTime.MinValue; BeginInvoke((Action)(() => { askCard.PutAway(true); signCard.Hide(); })); }
      else if (path == "/need") { double ns = 60; double.TryParse(q["secs"], out ns); if (ns <= 0) ns = 60; string tt = q["title"] ?? ""; if (tt.Length == 0) tt = q["text"] ?? "";
        string id = q["id"] ?? ""; bool snoozed = false; lock (snooze) { DateTime u; snoozed = id.Length > 0 && snooze.TryGetValue(id, out u) && DateTime.Now < u; }
        string ask = q["ask"] ?? ""; if (ask.Length > 0) { if (!snoozed) AskFlow(id, ask, q["open"] ?? "", ns); }
        else if (!snoozed) { if (DateTime.Now >= needUntil || tt != title || id != cid) { needAt = DateTime.Now; note = ""; }
          title = tt; chat = q["chat"] ?? ""; sub = q["sub"] ?? ""; steps = q["steps"] ?? ""; also = q["also"] ?? ""; cid = id; actions = q["actions"] ?? ""; openSpec = q["open"] ?? "";
          int hw; int.TryParse(q["hwnd"], out hw); chwnd = hw; int tp; int.TryParse(q["pid"], out tp); cpid = tp; needUntil = DateTime.Now.AddSeconds(ns); } }
      else if (path == "/done") { string id = q["id"] ?? ""; if (id.Length == 0 || id == cid) needUntil = DateTime.MinValue; bool game = AskWindow.InGame(); BeginInvoke((Action)(() => { if (game || (id.Length == 0 && !askCard.HasDraft)) askCard.PutAway(true); else if (id.Length > 0) askCard.Drop(id); })); }
      else if (path == "/ask") { string an = q["name"] ?? "", al = q["link"] ?? ""; var ctx = c; var at = new Thread(() => { var got = new List<AskItem>(); try { AskWindow.Fetch(an, al, got.Add); if (q["plain"] == "1") foreach (var g in got) AskExplain.Fill(g); } catch { }
          try { ctx.Response.ContentType = "application/json; charset=utf-8"; var ab = System.Text.Encoding.UTF8.GetBytes("[" + string.Join(",", got.Select(i => "{\"chat\":" + J(i.Chat) + ",\"project\":" + J(i.Project) + ",\"url\":" + J(i.Url) + ",\"question\":" + J(i.Question) + ",\"options\":" + J(string.Join("|", i.Options.ToArray())) + ",\"card\":" + (i.Card ? "true" : "false") + ",\"head\":" + J(i.Head) + ",\"plain\":" + J(i.Plain) + ",\"text\":" + J(i.Text) + ",\"error\":" + J(i.Err) + "}").ToArray()) + "]"); ctx.Response.OutputStream.Write(ab, 0, ab.Length); ctx.Response.Close(); } catch { } });
        at.SetApartmentState(ApartmentState.MTA); at.IsBackground = true; at.Start(); continue; }
      else if (path == "/sign") { string sid = q["id"] ?? "", so = System.IO.Path.GetFullPath(q["out"] ?? "x"), sp = q["preview"] ?? "", st = q["title"] ?? "Sign here", sc = q["chat"] ?? "";
        if (!so.StartsWith(System.IO.Path.GetFullPath(System.IO.Path.GetTempPath()), StringComparison.OrdinalIgnoreCase) || !so.EndsWith(".png") || !System.IO.File.Exists(sp) || AskWindow.InGame() || signCard.Visible) { c.Response.StatusCode = 409; c.Response.Close(); continue; }
        BeginInvoke((Action)(() => { try { signCard.OnDone = (res, tt2) => { AppLog("SIGN " + res + " | " + sc + " | " + tt2); lastAction = Json(sid, "sign", res, ""); }; signCard.Ask(st, sc, sp, so); } catch (Exception ex) { AppLog("SIGN fail | " + ex.Message); } })); }
      else if (path == "/last") { c.Response.ContentType = "application/json"; var lb = System.Text.Encoding.UTF8.GetBytes(lastAction); c.Response.OutputStream.Write(lb, 0, lb.Length); c.Response.Close(); continue; }
      else if (path == "/point") { int x, y, w, h; int.TryParse(q["x"], out x); int.TryParse(q["y"], out y); int.TryParse(q["w"], out w); int.TryParse(q["h"], out h); double s = 8; double.TryParse(q["secs"], out s); if (s <= 0) s = 8;
        if (DateTime.Now >= until || Math.Abs(x - tx) + Math.Abs(y - ty) > 40) pointAt = DateTime.Now; tx = x; ty = y; tw = w; th = h; label = q["label"] ?? ""; until = DateTime.Now.AddSeconds(s); }
      var buf = System.Text.Encoding.UTF8.GetBytes("ok"); c.Response.OutputStream.Write(buf, 0, buf.Length); c.Response.Close(); } catch { } } }); thr.IsBackground = true; thr.Start(); }
}
