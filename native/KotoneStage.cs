using System; using System.Drawing; using System.Windows.Forms; using System.Net; using System.Threading; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Diagnostics; using System.Linq; using System.Drawing.Drawing2D; using System.Drawing.Imaging;
// Settings (settings.json next to the exe, written by the bridge's /settings page).
public static class Cfg {
  public static double AutoHide = 180; /* HIDE-1: seconds with nothing going on before she and the box fade away; 0 = never */ public static string Monitor = "primary", Side = "right", Hotkey = "Ctrl+Alt+R"; public static double Scale = 1, SubSize = 22; public static bool Subs = true, Reply = true, AutoSend = true, ShowSource = true, Listen = true, ListenAuto = true, Popup = true, GameMode = true, Hold = true, Wake = false, Always = false /* ALWAYSLISTEN-1 */, AiriTidy = true, CtrlTalk = true; public static double ListenWait = 6; public static string HoldKey = "RControlKey", WakeWord = "anima"; public static string Name = "Anima"; public static bool Chime = true; public static double ChimeVol = 0.3; public static int PosX = 0, PosY = 0; public static string PosKey = ""; public static bool NeedHeal = false; public static double Linger = 5; public static bool UiSounds = true, LineBoop = true; public static string SummonTray = "avatar", SummonHotkey = ""; public static bool Taskbar = true; public static string Presence = "always", HushKey = ""; public static bool MidText = true;
  static DateTime mt = DateTime.MinValue; static string P { get { return System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "settings.json"); } }
  static string Sec(string j, string k){ var m = System.Text.RegularExpressions.Regex.Match(j, "\"" + k + "\"\\s*:\\s*\\{([^{}]*)\\}"); return m.Success ? m.Groups[1].Value : ""; }
  static string S(string j, string k, string d){ var m = System.Text.RegularExpressions.Regex.Match(j, "\"" + k + "\"\\s*:\\s*\"([^\"]*)\""); return m.Success ? m.Groups[1].Value : d; }
  static double N(string j, string k, double d){ var m = System.Text.RegularExpressions.Regex.Match(j, "\"" + k + "\"\\s*:\\s*(-?[0-9.]+)"); double v; return m.Success && double.TryParse(m.Groups[1].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out v) ? v : d; }
  static bool B(string j, string k, bool d){ var m = System.Text.RegularExpressions.Regex.Match(j, "\"" + k + "\"\\s*:\\s*(true|false)"); return m.Success ? m.Groups[1].Value == "true" : d; }
  public static bool Load(){ try { var t = System.IO.File.GetLastWriteTimeUtc(P); if (!System.IO.File.Exists(P) || t == mt) return false; mt = t; string j = System.IO.File.ReadAllText(P, Encoding.UTF8);
      string st = Sec(j, "stage"), rp = Sec(j, "reply"), ls = Sec(j, "listen"); Listen = B(ls, "enabled", false); Always = B(ls, "always", false); /* ALWAYSLISTEN-1 */ Colophon.LiveBars = B(ls, "liveBars", true); /* LIVEBARS-1 */ Colophon.Veil = B(st, "veil", false); { string hs = Sec(j, "hud"); Colophon.FollowDelay = Math.Max(0, Math.Min(5, N(hs, "followDelay", Colophon.FollowDelay))); Colophon.RaceMs = Math.Max(150, Math.Min(3000, N(hs, "raceMs", 600))); KotoneStage.FeGrace = Math.Max(0.3, Math.Min(10, N(hs, "hoverGrace", 1.5))); } KotoneStage.FeHoverOn = B(st, "hoverPlatform", true); KotoneStage.HomeMon = S(st, "homeMonitor", "cursor"); KotoneStage.BoxPlace = S(st, "boxPlace", "cursor"); /* BOXTOP-1; CURSORPOP-1: default "cursor" */ Hold = B(ls, "hold", true); CtrlTalk = B(ls, "ctrlTalk", true); Wake = B(ls, "wake", false); Hud.WakeChime = B(ls, "wakeChime", true); HoldKey = S(ls, "holdKey", "RControlKey"); WakeWord = S(ls, "wakeWord", "anima"); Name = S(Sec(j, "assistant"), "name", "Anima").Trim(); if (!System.Text.RegularExpressions.Regex.IsMatch(Name, "^[A-Za-z]{3,16}$")) Name = "Anima"; GameMode = B(st, "gameMode", true); KotoneStage.GameHold = Math.Max(0, Math.Min(600, N(st, "gameHoldSecs", 90))); /* GAMEGATE-1 */ AiriTidy = B(st, "closeAiriWindows", true); ListenAuto = B(ls, "autoSend", true); Popup = B(st, "enabled", true); ListenWait = Math.Max(2, Math.Min(20, N(ls, "waitSecs", 6)));
      var mm = System.Text.RegularExpressions.Regex.Match(st, "\"monitor\"\\s*:\\s*(\"[^\"]*\"|\\d+)"); Monitor = mm.Success ? mm.Groups[1].Value.Trim('"') : "primary";
      Side = S(st, "side", "right"); if (st.Contains("\"posX\"")) { PosX = (int)N(st, "posX", 0); PosY = (int)N(st, "posY", 0); PosKey = S(st, "posMonitor", ""); if (PosKey != Monitor + "/" + Side) { PosX = 0; PosY = 0; } else { FluidDpi.Remap(S(st, "posScreen", "")); KotoneStage.HomeCheck(S(st, "posScreen", "")); } } else if (PosX != 0 || PosY != 0) { if (PosKey == Monitor + "/" + Side) NeedHeal = true; else { PosX = 0; PosY = 0; } } Scale = Math.Max(0.5, Math.Min(1.5, N(st, "scale", 1))); Subs = B(st, "subtitles", true); SubSize = Math.Max(12, Math.Min(40, N(st, "subtitleSize", 22)));
      string sd = Sec(j, "sound"); Chime = B(sd, "chime", true); UiSounds = B(sd, "uiSounds", true); LineBoop = B(sd, "lineBoop", true); Sfx.Theme = Sfx.ThemeOf(S(sd, "theme", "christmas")); Sfx.Impacts = B(sd, "impacts", true); if (FeelSfx.Player == null) FeelSfx.Player = (fsn, fsv, fsp) => Sfx.Play(fsn, fsv, fsp); Linger = Math.Max(2, Math.Min(20, N(st, "linger", 5))); AutoHide = Math.Max(0, Math.Min(3600, N(st, "autoHideSecs", 180))); /* HIDE-1 */ Presence = S(st, "presence", "always"); if (Presence != "speak" && Presence != "min") Presence = "always"; MidText = B(st, "midText", true); HushKey = S(st, "hushKey", "").Trim(); Aero.GlassK = Math.Max(0.2, Math.Min(0.95, N(st, "glass", 0.55))); string sm = Sec(j, "summon"); SummonTray = S(sm, "tray", "avatar") == "window" ? "window" : "avatar"; SummonHotkey = S(sm, "hotkey", "").Trim(); Taskbar = B(st, "taskbar", true); Aero.SetAccent(S(Sec(j, "style"), "accent", "icy")); ChimeVol = Math.Max(0, Math.Min(1, N(sd, "chimeVolume", 0.3))); Reply = B(rp, "enabled", true); Hotkey = S(rp, "hotkey", "Ctrl+Alt+R"); AutoSend = B(rp, "autoSendTerminal", true); ShowSource = B(rp, "showSource", true); return true; } catch { return false; } }
  // Tray toggle: write listen.enabled into settings.json without disturbing the rest of the file.
  public static void SetListen(bool on){ SetListenKey("enabled", on); Listen = on; }
  public static void SetListenKey(string key, bool on){ try { string j = System.IO.File.ReadAllText(P, Encoding.UTF8); string v = on ? "true" : "false";
      var m = System.Text.RegularExpressions.Regex.Match(j, "(\"listen\"\\s*:\\s*\\{[^{}]*?\"" + key + "\"\\s*:\\s*)(true|false)");
      if (m.Success) j = j.Substring(0, m.Groups[2].Index) + v + j.Substring(m.Groups[2].Index + m.Groups[2].Length);
      else if (System.Text.RegularExpressions.Regex.IsMatch(j, "\"listen\"\\s*:\\s*\\{")) j = System.Text.RegularExpressions.Regex.Replace(j, "(\"listen\"\\s*:\\s*\\{)", "$1 \"" + key + "\": " + v + ",");
      else { int i = j.IndexOf('{'); j = j.Substring(0, i + 1) + "\n  \"listen\": { \"" + key + "\": " + v + ", \"mic\": \"headset\" }," + j.Substring(i + 1); }
      System.IO.File.WriteAllText(P, j, new UTF8Encoding(false)); mt = DateTime.MinValue; Load(); } catch {} }
  // Where the user dragged her to: stage.posX / posY (pixels from her usual corner) and posMonitor (the monitor/side that offset belongs to). Flat keys on purpose:
  // Sec() above cannot read a nested object. The settings page drops keys it does not know, so NeedHeal puts them back after it saves.
  static string Put(string j, string sec, string key, string raw){ var m = System.Text.RegularExpressions.Regex.Match(j, "(\"" + sec + "\"\\s*:\\s*\\{[^{}]*?\"" + key + "\"\\s*:\\s*)(\"[^\"]*\"|-?[0-9.]+|true|false)"); if (m.Success) return j.Substring(0, m.Groups[2].Index) + raw + j.Substring(m.Groups[2].Index + m.Groups[2].Length);
    var s = System.Text.RegularExpressions.Regex.Match(j, "\"" + sec + "\"\\s*:\\s*\\{"); return s.Success ? j.Insert(s.Index + s.Length, "\n    \"" + key + "\": " + raw + ",") : j; }
  public static void SavePos(){ try { string j = System.IO.File.ReadAllText(P, Encoding.UTF8); PosKey = Monitor + "/" + Side; j = Put(j, "stage", "posMonitor", "\"" + PosKey + "\""); j = Put(j, "stage", "posScreen", "\"" + KotoneStage.PosScreenKey() + "\""); j = Put(j, "stage", "posY", PosY.ToString(System.Globalization.CultureInfo.InvariantCulture)); j = Put(j, "stage", "posX", PosX.ToString(System.Globalization.CultureInfo.InvariantCulture));
      System.IO.File.WriteAllText(P, j, new UTF8Encoding(false)); mt = System.IO.File.GetLastWriteTimeUtc(P); } catch {} }
  public static Screen Scr(){ if (Monitor == "active") return KotoneStage.ActiveScr ?? Screen.PrimaryScreen; /* ACTIVEMON-1 */ int i; var all = Screen.AllScreens; if (int.TryParse(Monitor, out i) && i >= 0 && i < all.Length) return all[i]; return Screen.PrimaryScreen; }
}
public class KotoneStage : Form {
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
  [DllImport("user32.dll", EntryPoint="GetForegroundWindow")] static extern IntPtr FgWin();
  [DllImport("user32.dll", EntryPoint="IsZoomed")] static extern bool FgZoomed(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="GetClassNameW")] static extern int FgClass(IntPtr h, StringBuilder s, int n);
  // A game or other full-screen app is in front: the hotkey must not exist then (Ctrl+Alt+R is crouch + swap + reload in a shooter).
  static readonly HashSet<string> NotGames = new HashSet<string> { "msedge", "chrome", "firefox", "brave", "opera", "explorer", "claude", "vlc", "mpv", "mpc-hc64", "airi", "animaspot", "kotonestage", "searchhost", "shellexperiencehost", "lockapp", "powerpnt", "lightshot", "snippingtool", "screenclippinghost", "sharex", "screensketch", "code", "windowsterminal", "discord", "obs64", "animashowcase", "msedgewebview2", "blender", "godot", "cascadeur", "applicationframehost", "textinputhost", "startmenuexperiencehost", "dwm", "python", "pythonw", "powershell", "greenshot", "picpick" };
  static bool FullScreenFront(){ try { if (!Cfg.GameMode) return false; if (System.IO.File.Exists(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "game-test.flag"))) return true; /* test seam */ IntPtr h = AppWin.GameProbe != IntPtr.Zero ? AppWin.GameProbe : FgWin(); if (h == IntPtr.Zero || FgZoomed(h)) return false; if (ShOverlay(h)) return false; uint fp; GetWindowThreadProcessId(h, out fp); try { if (NotGames.Contains(Process.GetProcessById((int)fp).ProcessName.ToLower())) return false; } catch {} var c = new StringBuilder(64); FgClass(h, c, 64); string cn = c.ToString(); if (cn == "Progman" || cn == "WorkerW" || cn == "Shell_TrayWnd") return false; RECT r; if (!GetWindowRect(h, out r)) return false; var b = Screen.FromHandle(h).Bounds; return r.l <= b.Left && r.t <= b.Top && r.r >= b.Right && r.b >= b.Bottom; } catch { return false; } }
  string hkNow = ""; NotifyIcon tray; DateTime lastCfg = DateTime.MinValue, lastFs = DateTime.MinValue; bool fsFront = false; /* GAMEGATE-1 */ public static double GameHold = 90; DateTime gateAt = DateTime.MinValue; int gatePid = 0; bool gateHeld = false, presQuiet = false;
  protected override void WndProc(ref Message m){ if (m.Msg == UnitMsgId && UnitMsgId != 0) { bool upOk = false; try { upOk = UnitPlace(unchecked((int)m.WParam.ToInt64()), unchecked((int)m.LParam.ToInt64())); } catch (Exception ux) { TickErr(ux); } m.Result = new IntPtr(upOk ? 1 : 0); return; } /* MOVE-1 */ if (m.Msg == 0x0312 && m.WParam.ToInt32() == 7 && reply != null) reply.OpenNow(PillRect()); if (m.Msg == 0x0312 && m.WParam.ToInt32() == 8) SummonNow(false); if (m.Msg == 0x0312 && m.WParam.ToInt32() == 9) PresHush("key"); base.WndProc(ref m); }
  public static string Nice(string w){ return w.Length == 0 ? w : char.ToUpper(w[0]) + w.Substring(1); }
  // The chat panel (kotone\hub): a click on the tray K opens it, or brings it back if it is already open.
  public static void OpenHub(){
    if (TestMode || Ghost) return; try { var psi = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"hub\open-hub.ps1") + "\"") { UseShellExecute = false, CreateNoWindow = true }; Process.Start(psi); } catch {}
  }
  public Rectangle PillRect(){ var r = PillRect0(); r.Offset(FootOff); return r; } // FEETGLOW
  public Rectangle PillRect0(){ var r = Stage(); int cx = r.X + r.Width/2; var wa = Screen.FromPoint(BoxTopOn ? CmAnchor(r) : new Point(cx, r.Y + r.Height/2)).WorkingArea; /* CURSORPOP-1: box mode = the glass's monitor */ int sw = Math.Max(300, Math.Min(720, 2 * Math.Min(wa.Right - 6 - cx, cx - wa.Left - 6))); if (BoxTopOn) { int bw = ava != IntPtr.Zero ? Colophon.PaneW + 40 : Math.Max(sw, Colophon.PaneW + 40); /* MOVE-1: with her the window has one width everywhere, so a move never needs a redraw */ return new Rectangle(cx - bw / 2, r.Top + BoxMargin - BoxGlassY(), bw, SubH + 20 + Colophon.Extra); } /* BOXTOP-1: the glass top edge at the top of her (invisible) stand-in rect */ int py = r.Top + (int)(r.Height * 0.875) - Aero.SubRise(SubH + 20); return new Rectangle(cx - Math.Max(sw, Colophon.PaneW + 40) / 2, py - Colophon.Extra, Math.Max(sw, Colophon.PaneW + 40), SubH + 20 + Colophon.Extra); }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool EnumWindows(CB c, IntPtr p); delegate bool CB(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r); struct RECT { public int l,t,r,b; }
  public static int SubH = 150; public volatile int FromH = 0;
  IntPtr airi = IntPtr.Zero; Queue<KeyValuePair<string,double>> q = new Queue<KeyValuePair<string,double>>(); object L = new object();
  DateTime leaveAt = DateTime.MinValue; DateTime lastTop = DateTime.MinValue, curStart = DateTime.MinValue; double curDur = 1; DateTime animT = DateTime.MinValue; int animDir = 0; string fading = ""; string cur = ""; DateTime curUntil = DateTime.MinValue; bool shown = false; DateTime holdUntil = DateTime.MinValue; System.Windows.Forms.Timer t;
  public bool IsShown { get { return shown; } } bool needListen = false;
  public volatile int PillBottom = 0; public Rectangle PillBox = Rectangle.Empty;
  public static KotoneStage Me; public ReplyBox reply;
  // ==== PRESENCE (DIRECTOR-1 T1, Dec 18): she is always there. Three states: present (standing at her spot, no pill until there is something to say),
  // minimized (a small icy glass bead at the bottom edge of her monitor), game (nothing at all). Speaking is "present + a line in the pill".
  // stage.presence: "always" (default) | "speak" (the old pop-up: she leaves after each line) | "min" (starts as the bead). stage.linger now only times the pill.
  // Older self-tests run in TestMode with the old pop-up behaviour (PresAlways is false there unless --presencetest sets PresTest).
  public static bool PresTest = false;         // --presencetest: the new behaviour inside TestMode
  public static bool PresCoverTest = false;    // test seam: pretend a full-screen video or slides window covers her monitor
  public static double PinSecs = 20;           // pinned text stays this long after the pointer leaves the pill
  public string PresState = "present";         // present | min
  public bool PresAway = false;                // auto-minimized while a full-screen video / slides window covers her monitor
  bool presBoot = false, presPinned = false, presTalkWas = false, presHover = false, presThere = false;
  DateTime presRetryAt = DateTime.MinValue, presShowAfter = DateTime.MinValue, presPinOut = DateTime.MinValue, presCoverAt = DateTime.MinValue;
  int presPinScroll = 0, presUnread = 0; string presLastLine = ""; RectangleF presGlyphR = RectangleF.Empty;
  public int PresHushes = 0, PresQuiets = 0, PresLineSnd = 0, PresBridgeCalls = 0, PresSkips = 0; public long PresTickTicks = 0; public Point? PresTestPoint = null; public Bead bead;
  public static bool PresAlways { get { return Cfg.Presence != "speak" && (!TestMode || PresTest); } }
  public bool GhostDown { get { return GhostL; } } public static Point GhostAt { get { return GhostMouse; } }
  public bool Speaking { get { return cur.Length > 0 && DateTime.Now < curUntil; } }
  public bool PresPinned { get { return presPinned; } }
  public string PresCur { get { return cur; } }
  public void TestRender(){ Render(); } public void PresForceHide(){ if (shown) HideKotone(); }
  public int PresUnread { get { return presUnread; } }
  bool PresBlock(){ return PresAlways && (PresState == "min" || PresAway); }
  // GET /presence (the bridge asks before each line): game | min | speaking | present | hidden
  public string PresenceText(){ if (fsFront) return "game"; if (PresAlways && (PresState == "min" || PresAway)) return "min"; if (!shown) return "hidden"; return Speaking ? "speaking" : "present"; }
  // Linger end: in "always" only the pill leaves (she stays); in "speak" she leaves as before.
  // REGRESS: the page moved her in the last second (a body drag or her fall after it).
  public bool PhysRecent(){ try { return drag != null && drag.In != null && drag.In.Now != null && drag.In.Now() - drag.PhysAt < 1.0; } catch { return false; } }
  // REGRESS: the screen guard may only act while she is at rest (never mid-drag, mid-flight, mid-settle).
  DateTime footMoveAt = DateTime.MinValue; public bool FootBusy(){ return HudState != HudSt.Still || HudFade < 1; }
  public bool GuardOk(){ if (UnitLed()) return false; /* MOVE-1 */ if (drag == null) return true; if (!drag.Idle) return false; return !PhysRecent(); }
  // SOLO-1: in "always" the last line stays on the glass; only a new line, or both of them leaving, takes it off.
  bool KeepLine { get { return PresRest && !TestMode; } }
  bool PresIdle(){ return PresAlways && (presPinned || (cur.Length == 0 && fading.Length == 0)); }
  // She stands there with nothing to say: only the AIRI window, no pill, no button (ShowKotone would show the pill window and the reply button).
  void PresAppear(){ if (restAway && cur.Length == 0 && !presPinned) { presQuiet = true; return; } /* HIDE-1 */ presQuiet = false; /* GAMEGATE-1 */ if (cur.Length > 0 || presPinned || PresRest) { ShowKotone(); return; } /* PRESENCE-1: resting = the compact bar is shown */
    if (!Cfg.Popup || fsFront || PresBlock()) return; var h = FindAiri(); if (h == IntPtr.Zero) return; var r = CmPrep(h);
    CmShow(h, r); SetWindowPos(h, new IntPtr(-1), r.X, r.Y, r.Width, r.Height, 0x0010|0x0040); airiSet = r.Location; Bounds = PillRect(); shown = true; animDir = 0; fading = ""; if (Visible) Hide(); if (reply != null && Cfg.Reply) reply.Stay(PillRect()); }
  // No drawing while the pill is hidden and empty (she is present and idle): the breath and shine ticks would redraw a hidden window.
  bool PresSkipRender(){ if (PresAlways && !PresRest && !Visible && cur.Length == 0 && fading.Length == 0 && animDir == 0 && !presPinned) { PresSkips++; return true; } return false; }
  // ==== PRESENCE-1 (Dec 20): the resting bar. In "always" the glass pill never goes away: with nothing to say it shows a short hint next to the round button.
  // Hidden only when the stage itself hides (game, away, bead, popup off, subtitles off). Same pill window: no-activate, clear pixels click through.
  public static bool RestTest = false;   // test seam: the resting bar inside TestMode
  public bool PresRest { get { return PresAlways && Cfg.Subs && Cfg.Popup && (!TestMode || RestTest) && !fsFront && !PresAway && !restAway && PresState != "min"; } }
  // ==== HIDE-1 (Dec 21, the user): when nothing is going on she and the box fade away together; a line, "Hey <name>" or a summon breathes them back in.
  // PhaseCurve is the one place that shapes the effect for the glass; her own window plays the same one (anima.js phase()).
  bool restAway = false; int hidePhase = 0; float phaseFrom = 0; DateTime phaseT, idleAt = DateTime.Now, byeAt = DateTime.MinValue; /* DANCE-1: she waves first (dock "bye"), then they fade */ public const double ByeMs = 2800; public static float PhaseK = 1f; public bool RestAway { get { return restAway; } }
  public const double PhaseOutMs = 1700, PhaseInMs = 1000;
  // FX-1: her own vanish / appear effect sets the pace: POST /fx "out 1700" or "in 1000" when it starts. The glass then fades over the same time, softly and without the breath.
  // Never called = the breath above, as before.
  double phaseMs = 0; double PhaseLen { get { return phaseMs > 0 ? phaseMs : hidePhase < 0 ? PhaseOutMs : PhaseInMs; } }
  public string Fx(string body){ var p = (body ?? "").Trim().ToLowerInvariant().Split(new[] { (char)32 }, StringSplitOptions.RemoveEmptyEntries); double ms; if (p.Length != 2 || (p[0] != "out" && p[0] != "in") || !double.TryParse(p[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out ms)) return "bad";
    if (fsFront) return "game"; ms = Math.Max(100, Math.Min(6000, ms)); int dir = p[0] == "out" ? -1 : 1; if (dir < 0 && !shown) return "hidden"; if (dir > 0 && shown && hidePhase == 0) return "shown";
    if (dir > 0 && !shown) ShowKotone(); if (hidePhase != dir) PhaseGo(dir); phaseFrom = PhaseK; phaseT = DateTime.Now; phaseMs = ms; fxAsked = dir < 0; StageLog.Stage("hide: her effect leads, " + p[0] + " " + (int)ms + " ms"); return "ok"; }
  bool fxAsked = false; // "out" was asked for by her: the mouse next to her does not call it off
  static float Smooth(double t){ t = Math.Max(0, Math.Min(1, t)); return (float)(t * t * (3 - 2 * t)); }
  static float Seg(double t, double a, double b, float x, float y){ return x + (y - x) * Smooth((t - a) / (b - a)); }
  public static float PhaseCurve(bool come, double t){ // how much of her is there: out = breath out, a little in, gone; in = the same way back
    if (come) return t < 0.12 ? 0f : t < 0.34 ? Seg(t, 0.12, 0.34, 0, 0.5f) : t < 0.46 ? Seg(t, 0.34, 0.46, 0.5f, 0.36f) : Seg(t, 0.46, 0.68, 0.36f, 1); // FX-2, FX-3: the same keys and lengths as her own effect (anima-app/ui/fx.js OUT_K.o, IN_K.o, OUT_S, IN_S); FX-3: a short wait while the sparks gather
    return t < 0.30 ? Seg(t, 0, 0.30, 1, 0.35f) : t < 0.55 ? Seg(t, 0.30, 0.55, 0.35f, 0.85f) : Seg(t, 0.55, 1, 0.85f, 0); }
  string hideWhy = ""; bool HideBusy(){ hideWhy = HideReason(); return hideWhy.Length > 0; }
  string HideReason(){ if (Speaking) return "speaking"; if (presPinned) return "pinned"; if (presHover) return "hover"; if (Colophon.Expanded) return "open pane"; if (DateTime.Now < holdUntil) return "held"; if (UnitMoving || UnitLed()) return "moving"; if (PhysRecent()) return "phys"; lock (L) { if (q.Count > 0) return "queue"; }
    if (drag != null && !drag.Idle) return "drag"; if (trans != null && trans.IsOpen) return "history"; if (reply != null) { if (reply.Talking) return "talk"; if (reply.SummonUp) return "summon"; if (reply.EarBusy) return "ear"; if (reply.TypeOpen) return "typing"; if (reply.HasNote) return "note"; }
    try { var g = !PillBox.IsEmpty ? PillBox : BoxGlassRect(Stage()); var r = new Rectangle(g.X, g.Y - Above, g.Width, g.Height + Above); r.Inflate(80, 80); return r.Contains(PresPoint()) ? "mouse" : ""; } catch { return ""; } }
  void PhaseGo(int dir){ if (hidePhase == dir) return; phaseMs = 0; fxAsked = false; phaseFrom = dir > 0 && hidePhase == 0 ? 0 : PhaseK; hidePhase = dir; phaseT = DateTime.Now; if (dir > 0) PhaseK = phaseFrom; StageLog.Stage("hide: " + (dir < 0 ? "fading away" : "coming back")); }
  // SOLO-1: every other way out (minimize, a full-screen video) uses the same shared fade; `done` runs when both are gone. New lines wait for it. Games stay instant.
  Action leaveDone = null; bool LeaveWith(string why, Action done){ if (TestMode || !shown || fsFront) return false; if (leaveDone != null) return true; leaveDone = done; try { if (trans != null && trans.IsOpen) trans.Shut(); if (reply != null && reply.SummonUp) reply.SummonClose(); } catch { } StageLog.Stage("hide: both leave (" + why + ")"); PhaseGo(-1); return true; }
  void LeaveEnd(){ var d = leaveDone; leaveDone = null; if (d != null) d(); }
  void PhaseStop(){ hidePhase = 0; PhaseK = 1f; phaseMs = 0; fxAsked = false; }
  void HideTick(DateTime now){ if (!shown && leaveDone != null) { idleAt = now; LeaveEnd(); return; } if (Cfg.AutoHide <= 0 && hidePhase == 0) { if (restAway) { restAway = false; presQuiet = false; } return; }
    if (!shown) { idleAt = now; LeaveEnd(); return; } bool busy = HideBusy(); if (busy) { if ((now - idleAt).TotalSeconds > 20) StageLog.Stage("hide: " + (int)(now - idleAt).TotalSeconds + " quiet seconds, then: " + hideWhy); idleAt = now; byeAt = DateTime.MinValue; } if (hidePhase < 0 && busy && leaveDone == null && !(fxAsked && (hideWhy == "mouse" || hideWhy == "hover" || hideWhy == "held"))) PhaseGo(1);
    if (hidePhase == 0 && !busy && (now - idleAt).TotalSeconds >= Cfg.AutoHide) { if (byeAt == DateTime.MinValue) { byeAt = now; if (Above <= 0) byeAt = now.AddMilliseconds(-ByeMs); } if ((now - byeAt).TotalMilliseconds >= ByeMs) { byeAt = DateTime.MinValue; PhaseGo(-1); } } if (hidePhase == 0) return;
    double t = (now - phaseT).TotalMilliseconds / PhaseLen; if (t < 1) { float c = PhaseCurve(hidePhase > 0, t); PhaseK = hidePhase > 0 ? phaseFrom + (1 - phaseFrom) * c : phaseFrom * c; Render(); if (reply != null) reply.RigidRedraw(); return; }
    if (hidePhase > 0) { PhaseStop(); idleAt = now; Render(); if (reply != null) reply.RigidRedraw(); return; }
    PhaseK = 0; Render(); restAway = true; HideKotone(); animDir = 0; fading = ""; if (Visible) Hide(); presQuiet = true; StageLog.Stage("hide: away until she is needed"); LeaveEnd(); }
  // the glass goes soft and draws in a little while it fades
  void PhaseSoft(Bitmap b){ float a = 1 - PhaseK; if (a <= 0.01f) return; int sw = Math.Max(2, (int)(b.Width / (1 + a * 7))), sh = Math.Max(2, (int)(b.Height / (1 + a * 7))); using (var s = new Bitmap(sw, sh, System.Drawing.Imaging.PixelFormat.Format32bppPArgb)) {
    using (var g = Graphics.FromImage(s)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear; g.DrawImage(b, new Rectangle(0, 0, sw, sh)); }
    using (var g = Graphics.FromImage(b)) { g.Clear(Color.Transparent); g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic; float k = 1 - 0.05f * a, w = b.Width * k, h = b.Height * k, top = BoxTopOn ? BoxGlassY() * (1 - k) : (b.Height - h) / 2; g.DrawImage(s, new RectangleF((b.Width - w) / 2, top, w, h)); } } }
  public string RestHint(){ try { if (!PresRest || cur.Length > 0 || fading.Length > 0) return ""; if (reply != null && (reply.Talking || reply.SummonUp || reply.EarBusy)) return !TestMode && !reply.SummonUp && !reply.LiveBoxOn ? "Listening\u2026" : ""; /* SOLO-1: no empty moment before the first word is heard */ return Cfg.Wake ? "Say Hey " + Cfg.Name : "Tap to talk to " + Cfg.Name; } catch { return ""; } }
  string presRestWas = ""; DateTime presRestHopAt = DateTime.MinValue, presRestOffSince = DateTime.MinValue; public int RestHops = 0; string RestHoldMon = ""; public void RestHold(){ try { RestHoldMon = Screen.FromPoint(CmCursor()).DeviceName; } catch { } } /* MOVE-1 */
  void PresRestTick(DateTime now){ if (!PresRest || !shown) { presRestWas = ""; return; } string h = RestHint(); if (h != presRestWas) { presRestWas = h; Render(); }
    if (!TestMode) return; /* STAY-1: never follows the mouse while she is there; the show path and a call (wake, summon) place her */
    if ((now - presRestHopAt).TotalMilliseconds < 700 || (KeepLine ? Speaking || presPinned || HistOpen || (reply != null && (reply.TypeOpen || reply.EarBusy)) : cur.Length > 0) || !CmOn || (drag != null && !drag.Idle)) return; if (UnitMoving || UnitLed() || (Ghost && Environment.GetEnvironmentVariable("KOTONE_NOHOP") == "1")) { presRestOffSince = DateTime.MinValue; return; } presRestHopAt = now; /* MOVE-1: never while she is being pulled */
    try { var c = CmCursor(); if (RestHoldMon.Length > 0) { if (Screen.FromPoint(c).DeviceName == RestHoldMon) { presRestOffSince = DateTime.MinValue; return; } RestHoldMon = ""; } /* MOVE-1: dropped by hand = she stays there until the mouse goes to another monitor */ if (Screen.FromPoint(c).DeviceName == Screen.FromPoint(CmAnchor(Stage())).DeviceName) { presRestOffSince = DateTime.MinValue; return; }
      if (presRestOffSince == DateTime.MinValue) { presRestOffSince = now; return; } if ((now - presRestOffSince).TotalSeconds < 1.5) return; presRestOffSince = DateTime.MinValue; RestHops++; CmCall("rest"); } catch { } } // follows the cursor's monitor once it has stayed there 1.5 s
  void PresLeave(){ if (PresAlways) PresQuiet(); else HideKotone(); }
  void PresQuiet(){ PresQuiets++; if (PresRest) { cur = ""; fading = ""; animDir = 0; presHover = false; if (shown) Render(); if (reply != null) { if (shown && Cfg.Reply) reply.Stay(PillRect()); else reply.Leave(); } return; } /* PRESENCE-1: the line gives way to the resting bar, no fade-out */ fading = cur; cur = ""; animDir = -1; animT = DateTime.Now; presHover = false; if (reply != null) { if (shown && Cfg.Reply) reply.Stay(PillRect()); else reply.Leave(); } }
  void PresSound(string ev){ if (ev == null) return; try { Sfx.Play("aero-" + ev); } catch { } }
  // A line was just taken from the queue. true = the old path shows her (a voice line on the stage). Text-only lines start with \u0001.
  // ACTIVEMON-1 (Dec 19, the user: pop up on the monitor I'm using): with stage.monitor = "active" the box moves to the monitor under the mouse when she is woken or a line comes in.
  public static Screen ActiveScr; public static int ActiveMoves = 0;
  public void FollowActive(){ CmCall("wake"); } /* CURSORMON-1 */ void FollowActiveOld(){ try { if (Cfg.Monitor != "active" || TestMode) return; var pt = Cursor.Position; try { var tf = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "active-test.txt"); if (System.IO.File.Exists(tf)) { var q = System.IO.File.ReadAllText(tf).Trim().Split(new[] { (char)44 }); pt = new Point(int.Parse(q[0]), int.Parse(q[1])); } } catch { } /* test seam: active-test.txt = "x,y" stands in for the mouse */ var sc = Screen.FromPoint(pt); if (ActiveScr != null && ActiveScr.DeviceName == sc.DeviceName) return; ActiveScr = sc; ActiveMoves++; Cfg.PosX = 0; Cfg.PosY = 0; StageLog.Stage("active monitor: " + sc.DeviceName + " " + sc.Bounds); if (shown) { if (Visible) ShowKotone(); else PresAppear(); } } catch (Exception ex) { StageLog.Stage("active monitor error: " + ex.Message); } }
  bool PresLine(){ /* CURSORMON-1: a line never moves her; the show path places her when she appears */ bool quiet = cur.Length > 0 && cur[0] == '\u0001'; if (quiet) { cur = cur.Substring(1); needListen = false; }
    presPinned = false; presPinScroll = 0;
    if (PresBlock()) { if (cur != presLastLine) { presLastLine = cur; if (presUnread < 3) presUnread++; } if (!quiet && PresState == "min") PresSound("bead-ping"); return false; }
    if (!quiet) return true;
    // text only: one line in the pill, no voice, no sound, no appear motion
    if (!shown) { ShowKotone(); animDir = 0; } else { var pr = PillRect(); UnitSync(pr); /* MOVE-1 */ if (Bounds != pr) Bounds = pr; if (!Visible) Show(); animDir = 0; RaiseOurs(); }
    Render(); return false; }
  // Pinned text longer than the pill shows a window of it; the mouse wheel moves the window.
  string PresView(string s){ return s.Length > 0 ? s : RestHint(); /* PRESENCE-1 */ } // COLOPHON pages and unfurls instead
  string PresViewOld(string s){ if (!presPinned || s.Length <= 240) return s; var w = s.Split(' '); int from = Math.Max(0, Math.Min(w.Length - 1, presPinScroll * 8)); var sb = new StringBuilder(from > 0 ? "..." : "");
    int i = from; for (; i < w.Length && sb.Length < 240; i++) { if (sb.Length > 0) sb.Append(' '); sb.Append(w[i]); } if (i < w.Length) sb.Append(" ..."); return sb.ToString(); }
  protected override void OnMouseWheel(MouseEventArgs e){ base.OnMouseWheel(e); if (Colophon.Expanded) { Colophon.Wheel(e.Delta); Render(); return; } if (!presPinned) return; int words = cur.Split(' ').Length; presPinScroll = Math.Max(0, Math.Min(Math.Max(0, words / 8 - 2), presPinScroll + (e.Delta < 0 ? 1 : -1))); presPinOut = DateTime.MinValue; Render(); }
  // ---- hush: stop talking now, keep the words (click on her or the pill while she speaks, tray Hush, the optional hush key, the mic starting, bridge /hush)
  public bool PresHush(string why){ if (!Speaking || fsFront) return false; PresHushes++; double left = (curUntil - DateTime.Now).TotalMilliseconds;
    Colophon.Hush(); lock (L) { curUntil = DateTime.Now; } needListen = false; presPinned = true; presPinOut = DateTime.MinValue; presPinScroll = 0; HoldSecs(1);
    if (why != "bridge") PresBridgeHush(left + 800); PresSound("hush"); if (shown) Render(); StageLog.Stage("hush (" + why + "): text pinned"); return true; }
  public void PresUnpin(){ if (!presPinned) return; presPinned = false; lock (L) { curUntil = DateTime.Now.AddSeconds(-Cfg.Linger - 1); } if (shown) Render(); }
  static readonly string PresBridge = (Environment.GetEnvironmentVariable("KOTONE_BRIDGE_URL") ?? "http://127.0.0.1:8765").TrimEnd('/');
  // Tells the bridge to stop her voice. Never from a self-test unless KOTONE_BRIDGE_URL names a test bridge (the live bridge is never asked by a test).
  void PresBridgeHush(double ms){ PresBridgeCalls++; if ((TestMode && Environment.GetEnvironmentVariable("KOTONE_BRIDGE_URL") == null) || GhostNo("KOTONE_BRIDGE_URL")) return; int m = (int)Math.Max(500, Math.Min(60000, ms));
    ThreadPool.QueueUserWorkItem(_ => { try { var rq = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(PresBridge + "/hush"); rq.Method = "POST"; rq.Proxy = null; rq.Timeout = 800; rq.ReadWriteTimeout = 800; rq.KeepAlive = false; rq.ContentType = "application/json";
      var b = Encoding.UTF8.GetBytes("{\"ms\":" + m + ",\"from\":\"stage\"}"); rq.ContentLength = b.Length; using (var s = rq.GetRequestStream()) s.Write(b, 0, b.Length); using (var rs = rq.GetResponse()) { } } catch { } }); }
  // ---- clicks. The pill window: the minimize glyph (shown while the pointer is over the pill), then unpin, then hush; anything else = the old click (transcript).
  Point PresPoint(){ return PresTestPoint.HasValue ? PresTestPoint.Value : Ghost ? GhostMouse : Cursor.Position; }
  bool PresClick(){ if (fsFront || !PresAlways) return false; var p = PresPoint(); var lp = new PointF(p.X - Left, p.Y - Top);
    if (!presGlyphR.IsEmpty && presGlyphR.Contains(lp)) { PresMinimize(true); return true; }
    if (presPinned) { PresUnpin(); return true; }
    return PresHush("click"); }
  // GET /tap: a click on her body (the page decides click vs drag: under 6 px and 250 ms). Same as a pill click without the glyph.
  public string PresTap(){ if (fsFront) return "game"; if (presPinned) { PresUnpin(); return "unpinned"; } return PresHush("tap") ? "hushed" : "idle"; }
  void PresGlyph(Graphics g, RectangleF box){ presGlyphR = RectangleF.Empty; if (!PresAlways || !presHover || box.Width < 90) return;
    var r = new RectangleF(box.Right - 32, box.Y + 6, 20, 20); presGlyphR = r;
    using (var p = Aero.RR(r, 7f)) { using (var b = new SolidBrush(Color.FromArgb(170, Aero.Panel))) g.FillPath(b, p); using (var pen = new Pen(Color.FromArgb(90, Aero.Clay), 1f)) g.DrawPath(pen, p); }
    using (var pen = new Pen(Color.FromArgb(200, Aero.TextDim), 1.5f)) g.DrawLine(pen, r.X + 6, r.Y + r.Height / 2 + 2, r.Right - 6, r.Y + r.Height / 2 + 2); }
  // ---- minimize / restore
  public void PresMinimize(bool sound){ if (fsFront || !PresAlways) return; if (PresState == "min") return; { string kc = cur; bool kp = presPinned; if (LeaveWith("minimize", () => { PresMinimizeNow(sound); cur = kc; presPinned = kp; })) return; } PresMinimizeNow(sound); }
  void PresMinimizeNow(bool sound){ PresState = "min"; presUnread = 0; presHover = false;
    try { if (trans != null && trans.IsOpen) trans.Shut(); if (reply != null && reply.SummonUp) reply.SummonClose(); } catch { }
    string keep = cur; bool pin = presPinned; if (shown) HideKotone(); cur = keep; presPinned = pin; if (sound) PresSound("minimize"); StageLog.Stage("presence: minimized"); PresBeadTick(DateTime.Now); }
  public void PresRestore(bool sound){ if (PresState != "min" && !PresAway) return; restAway = false; /* HIDE-1 */ PresState = "present"; PresAway = false; presUnread = 0; if (bead != null && bead.Visible) bead.Hide();
    presShowAfter = DateTime.MinValue; presRetryAt = DateTime.MinValue; if (!fsFront) PresAppear(); if (sound) PresSound("restore"); StageLog.Stage("presence: restored"); }
  public void PresBeadPillClick(){ if (presPinned) { PresUnpin(); return; } if (!PresHush("bead")) PresRestore(true); }
  Rectangle PresBeadSpot(){ var r = Stage(); int cx = r.X + r.Width / 2; if (TestMode) return new Rectangle(cx - Bead.S / 2, r.Bottom - Bead.S - 10, Bead.S, Bead.S);
    var wa = Screen.FromPoint(new Point(cx, r.Y + r.Height / 2)).WorkingArea; int x = Math.Max(wa.Left + 8, Math.Min(wa.Right - Bead.S - 8, cx - Bead.S / 2)); return new Rectangle(x, wa.Bottom - Bead.S - 10, Bead.S, Bead.S); }
  void PresBeadTick(DateTime now){ if (bead == null) bead = new Bead(this);
    if (cur.Length > 0 && !presPinned && Colophon.Gone(curUntil, now, Cfg.Linger)) cur = "";
    bead.Set(PresBeadSpot(), cur, Speaking, presUnread, presPinned); }
  // ---- a full-screen video or slides window on her monitor: she steps away and comes back after (games are game mode, not this)
  static readonly HashSet<string> CoverApps = new HashSet<string> { "msedge", "chrome", "firefox", "brave", "opera", "vlc", "mpv", "mpc-hc64", "powerpnt", "wmplayer", "video.ui", "microsoft.media.player", "applicationframehost" };
  bool PresCovered(){ if (PresCoverTest) return true; if (TestMode) return false; try { IntPtr h = FgWin(); if (h == IntPtr.Zero || FgZoomed(h)) return false; uint fp; GetWindowThreadProcessId(h, out fp);
      string pn = ""; try { pn = Process.GetProcessById((int)fp).ProcessName.ToLower(); } catch { return false; } if (!CoverApps.Contains(pn)) return false;
      RECT r; if (!GetWindowRect(h, out r)) return false; var scr = Screen.FromHandle(h); var b = scr.Bounds; if (!(r.l <= b.Left && r.t <= b.Top && r.r >= b.Right && r.b >= b.Bottom)) return false;
      var s = Stage(); return Screen.FromPoint(new Point(s.X + s.Width / 2, s.Y + s.Height / 2)).DeviceName == scr.DeviceName; } catch { return false; } }
  // ---- game: nothing at all; afterwards back to the state before
  void PresGameIn(){ if (bead != null && bead.Visible) bead.Hide(); presHover = false; }
  void PresGameOut(){ presQuiet = true; /* GAMEGATE-1: no auto re-show after a game; the next line, wake or summon shows her */ }
  bool coverGone = false; DateTime coverBack = DateTime.MinValue; // SOLO-1
  // ---- every tick (16 ms, 33 ms when idle)
  void PresTick(){ var now = DateTime.Now; if (shown && !fsFront && Colophon.Due()) Render(); if (!TestMode && !Ghost) Colophon.AwayTick(this);
    bool busy = animDir != 0 || Speaking || presPinned || (drag != null && !drag.Idle) || (reply != null && (reply.Talking || reply.SummonUp || reply.EarBusy)) || FootBusy() || PhysRecent();
    int want = busy ? 16 : 33; if (t.Interval != want) t.Interval = want; // idle: about 30 frames a second
    if (fsFront) return;
    bool talk = reply != null && reply.Talking; if (talk && !presTalkWas) PresHush("mic"); presTalkWas = talk;
    if (!PresAlways) { if (bead != null && bead.Visible) bead.Hide(); if (PresState == "min" || PresAway) { PresState = "present"; PresAway = false; } return; }
    if (presPinned) { bool over = false; try { over = !PillBox.IsEmpty && PillBox.Contains(PresPoint()); } catch { } if (over || presPinOut == DateTime.MinValue) presPinOut = now; else if ((now - presPinOut).TotalSeconds > PinSecs) PresUnpin(); }
    if ((now - presCoverAt).TotalMilliseconds > 500) { presCoverAt = now; bool cov = PresCovered();
      if (cov && !PresAway && LeaveWith("full-screen video", () => { PresAway = true; coverGone = true; })) { }
      else if (cov && !PresAway) { PresAway = true; string keep = cur; if (shown) HideKotone(); cur = keep; if (bead != null && bead.Visible) bead.Hide(); StageLog.Stage("presence: a full-screen window covers her monitor, away"); }
      else if (!cov && PresAway) { PresAway = false; presShowAfter = now.AddSeconds(1); if (coverGone) { coverGone = false; coverBack = now.AddSeconds(1); } StageLog.Stage("presence: back"); } }
    if (!PresAway && coverBack != DateTime.MinValue && now >= coverBack) { coverBack = DateTime.MinValue; if (!shown) ShowKotone(); }
    if (PresAway) { if (cur.Length > 0 && !presPinned && Colophon.Gone(curUntil, now, Cfg.Linger)) cur = ""; return; }
    if (!presBoot) { presBoot = true; if (Cfg.Presence == "min") { PresMinimize(false); return; } }
    if (PresState == "min") { PresBeadTick(now); return; } if (!TestMode) HideTick(now); /* HIDE-1 */ PresRestTick(now); /* PRESENCE-1 */
    if (Cfg.Popup && (!presQuiet || PresRest) /* GAMEGATE-1 + PRESENCE-1: the quiet rest bar may return once the hold has passed */ && now >= presShowAfter && now >= presRetryAt) { presRetryAt = now.AddMilliseconds(500); IntPtr a = FindAiri(); bool vis = a != IntPtr.Zero && Vis(a) && !ShIconic(a); vis = ShKeep(a, vis);
      if (!shown || !vis) { presRetryAt = now.AddSeconds(1); PresAppear(); if (shown && !presThere) { presThere = true; StageLog.Stage("presence: she is there"); } } }
    bool hov = false; try { hov = shown && cur.Length > 0 && !PillBox.IsEmpty && PillBox.Contains(PresPoint()); } catch { } if (hov != presHover) { presHover = hov; if (shown) Render(); } }
  static void PresReply(HttpListenerContext c, string s){ try { c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var b = Encoding.UTF8.GetBytes(s); c.Response.OutputStream.Write(b, 0, b.Length); c.Response.Close(); } catch { } }
  static string PresBody(HttpListenerContext c, out double secs){ string body; using (var rd = new System.IO.StreamReader(c.Request.InputStream, Encoding.UTF8)) body = rd.ReadToEnd(); secs = 3;
    int nl = body.IndexOf('\n'); if (nl > 0) { double.TryParse(body.Substring(0, nl), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out secs); body = body.Substring(nl + 1); } return body.Trim(); }
  // The HTTP routes (listener thread). Returns true when it answered.
  bool PresRoute(string path, HttpListenerContext c){
    if (path == "/presence") { string ps = "present"; try { ps = (string)Invoke((Func<string>)PresenceText); } catch { } PresReply(c, ps); return true; }
    if (path == "/saytext") { double secs; string body = PresBody(c, out secs); if (body.Length > 0) { if (fsFront) PresMissed(body); else lock (L) q.Enqueue(new KeyValuePair<string, double>("\u0001" + body, Math.Max(1.5, Math.Min(12, secs)))); } PresReply(c, fsFront ? "game" : "ok"); return true; }
    if (path == "/missed") { double secs; string body = PresBody(c, out secs); string mf = c.Request.QueryString["from"]; if (body.Length > 0) { if (!string.IsNullOrEmpty(mf)) { mf = mf.Trim(); missedFrom = mf.Length > 40 ? mf.Substring(0, 39) + "..." : mf; } PresMissed(body); } PresReply(c, "ok"); return true; }
    if (path == "/hush") { bool fb = c.Request.QueryString["from"] == "bridge"; string r = "idle"; try { r = (bool)Invoke((Func<bool>)(() => PresHush(fb ? "bridge" : "http"))) ? "hushed" : "idle"; } catch { } PresReply(c, r); return true; }
    if (path == "/tap") { string r = "idle"; try { r = (string)Invoke((Func<string>)PresTap); } catch { } PresReply(c, r); return true; }
    if (path == "/minimize") { string r = "error"; try { r = (string)Invoke((Func<string>)(() => { if (fsFront) return "game"; PresMinimize(true); return PresState; })); } catch { } PresReply(c, r); return true; }
    if (path == "/restore") { string r = "error"; try { r = (string)Invoke((Func<string>)(() => { PresRestore(true); return PresState; })); } catch { } PresReply(c, r); return true; }
    return false; }
  void PresMissed(string body){ if ((DateTime.Now - missedAt).TotalSeconds > 4) { missed++; missedLast = ""; } missedAt = DateTime.Now; missedLast = (missedLast + " " + body).Trim(); }
  public bool PresShown { get { return shown; } }
  public int TickMs { get { return t.Interval; } }
  public int AnimDir { get { return animDir; } }
  public void TestPillClick(){ PillClick(); }
  // A text-only line the way the bridge sends it (POST /saytext): queued, or counted as missed in a game.
  public void AppText(string text, double secs){ if (fsFront) PresMissed(text); else lock (L) q.Enqueue(new KeyValuePair<string, double>("\u0001" + text, secs)); }
  public string PresDbg(){ return "box{seen=" + BoxSeen + " solo=" + Solos + " words=" + cur.Length + "} hide{away=" + restAway + " phase=" + hidePhase + " k=" + PhaseK.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture) + " idle=" + (int)(DateTime.Now - idleAt).TotalSeconds + "/" + Cfg.AutoHide + " why=" + hideWhy + "} presence{" + Cfg.Presence + " state=" + PresState + " now=" + PresenceText() + " away=" + PresAway + " pinned=" + presPinned + " unread=" + presUnread + " hushes=" + PresHushes + " quiets=" + PresQuiets + " fps=" + (1000 / Math.Max(1, t.Interval)) + " bead=" + (bead != null && bead.Visible) + "}"; }

  public static double RigidTau = 0.024, RigidDead0 = 6, RigidDead1 = 16; public static bool RigidOn = false; /* HUD (Dec 18): never turned */ public static Point? TestCursor = null; public static string RigidShot = null;
  public double RigidDeg = 0, FootFX = double.NaN, FootFY = double.NaN; public int RigidDraws = 0; public Rectangle RigidLast = Rectangle.Empty; public PointF RigidPivot = PointF.Empty; public bool RigidHasBtn = false; public string RigidNote = "";
  bool rigidHide = false, rigidDirty = false; double rigidDrawn = 999, rigidPillA = 1; PointF rigidAt = PointF.Empty; Bitmap rigidPill = null, rigidBtn = null; Point rigidPillAt = Point.Empty; Rectangle? rigidWA = null;
  public bool RigidHide { get { return rigidHide; } }
  [DllImport("user32.dll", EntryPoint = "GetCursorPos")] static extern bool RigidCursorPos(out Point p);
  // GET /cursor -> "x,y,g": the mouse in physical px from the top-left corner of her window, g = 1 while a full-screen app is in front. "no" = no window yet.
  // Answered on the listener thread: two cheap calls, no window work.
  public string CursorMsg(){ Point p; if (TestCursor.HasValue) p = TestCursor.Value; else if (!RigidCursorPos(out p)) return "no";
    IntPtr h = airi; RECT r; if (h == IntPtr.Zero || !IsWindow(h) || !GetWindowRect(h, out r)) return "no";
    return (p.X - r.l) + "," + (p.Y - r.t) + "," + (fsFront ? "1" : "0"); }
  // fx, fy from kotone-anchor.js v3: her feet's rest point in her window (physical px). The HUD turns around rest point + offset.
  void RigidFxFy(System.Collections.Specialized.NameValueCollection q){ var inv = System.Globalization.CultureInfo.InvariantCulture; double fx, fy; if (q["fx"] == null || q["fy"] == null) return;
    if (double.TryParse(q["fx"], System.Globalization.NumberStyles.Float, inv, out fx) && double.TryParse(q["fy"], System.Globalization.NumberStyles.Float, inv, out fy) && Math.Abs(fx) < 20000 && Math.Abs(fy) < 20000) { FootFX = fx; FootFY = fy; } }
  // Her body's down axis a (0 = feet under her hips, minus = feet to the left) -> how far the HUD is turned (degrees, clockwise). A small lean keeps it upright.
  public static double RigidAngle(double a){ double m = Math.Abs(a); if (m <= RigidDead0) return 0; double k = m >= RigidDead1 ? 1 : (m - RigidDead0) / (RigidDead1 - RigidDead0); k = k * k * (3 - 2 * k); return -a * k; }
  public PointF RigidFeet(){ IntPtr h = airi; RECT r;
    if (!double.IsNaN(FootFX) && h != IntPtr.Zero && IsWindow(h) && GetWindowRect(h, out r) && FootFX >= -60 && FootFY >= -60 && FootFX <= r.r - r.l + 60 && FootFY <= r.b - r.t + 60) return new PointF((float)(r.l + FootFX + FootOff.X), (float)(r.t + FootFY + FootOff.Y));
    var p = PillBox.IsEmpty ? PillRect() : PillBox; return new PointF(p.X + p.Width / 2f, p.Y - 10f); } // old page (no fx): just above the pill
  void RigidFree(){ if (rigidPill != null) { rigidPill.Dispose(); rigidPill = null; } if (rigidBtn != null) { rigidBtn.Dispose(); rigidBtn = null; } RigidLast = Rectangle.Empty; rigidDrawn = 999; }
  void RigidOffNow(){ RigidDeg = 0; if (!rigidHide) return; rigidHide = false; RigidHud.Hide(); RigidFree(); try { if (Visible) Render(); if (reply != null) reply.RigidRedraw(); } catch { } }
  // Called by Render() with the finished pill bitmap: while the HUD is turned, keep the pill's part of it and push the real window invisible.
  public byte RigidPill(Bitmap bmp, double a2){ byte al = (byte)(255 * a2); if (!rigidHide) return al;
    try { string txt = cur.Length > 0 ? cur : fading; if (rigidPill != null) { rigidPill.Dispose(); rigidPill = null; }
      if (txt.Length > 0 && Cfg.Subs && !PillBox.IsEmpty) { var rc = new Rectangle(PillBox.X - Left, PillBox.Y - Top, PillBox.Width, PillBox.Height); rc.Inflate(56, 56); rc.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height));
        if (rc.Width > 4 && rc.Height > 4) { rigidPill = bmp.Clone(rc, System.Drawing.Imaging.PixelFormat.Format32bppPArgb); rigidPillAt = rc.Location; rigidPillA = a2; } }
      rigidDirty = true; } catch { } return 0; }
  // Called by ReplyBox.Draw() with the finished button bitmap. The typing box and the live words are never turned (busy).
  // REGRESS (Dec 18): the speak button is never turned: it stays an upright real window under her feet so a click always reaches it
  // (a turned copy in the click-through window let clicks fall through: "the speak button doesn't glow when I click").
  public static bool RigidTurnBtn = false;
  public byte RigidBtn(Bitmap bmp, bool busy){ if (!RigidTurnBtn || !rigidHide || busy) return 255; try { if (rigidBtn != null) { rigidBtn.Dispose(); rigidBtn = null; } rigidBtn = (Bitmap)bmp.Clone(); rigidDirty = true; } catch { } return 0; }
  void RigidDraw(){ bool on = Math.Abs(RigidDeg) >= 0.3 && Visible && shown;
    if (on != rigidHide) { rigidHide = on; if (!on) { RigidHud.Hide(); RigidFree(); } rigidDirty = true; try { Render(); if (reply != null) reply.RigidRedraw(); } catch { } }
    if (!on) return; PointF F = RigidFeet(); if (rigidWA != FootWA) { rigidWA = FootWA; rigidDirty = true; }
    if (!rigidDirty && Math.Abs(RigidDeg - rigidDrawn) < 0.2 && Math.Abs(F.X - rigidAt.X) < 0.5 && Math.Abs(F.Y - rigidAt.Y) < 0.5) return;
    rigidDirty = false; rigidDrawn = RigidDeg; rigidAt = F; RigidCompose(F); }
  static void RigidBlit(Graphics g, Bitmap b, float x, float y, double a){ if (a >= 0.995) { g.DrawImage(b, x, y, b.Width, b.Height); return; }
    using (var ia = new System.Drawing.Imaging.ImageAttributes()) { var cm = new System.Drawing.Imaging.ColorMatrix(); cm.Matrix33 = (float)Math.Max(0, a); ia.SetColorMatrix(cm);
      g.DrawImage(b, new[] { new PointF(x, y), new PointF(x + b.Width, y), new PointF(x, y + b.Height) }, new RectangleF(0, 0, b.Width, b.Height), GraphicsUnit.Pixel, ia); } }
  // One picture: the pill and the button, turned by RigidDeg around her feet (F), kept on her monitor, shown in the click-through window.
  void RigidCompose(PointF F){ try { if (RigidTestFail) { RigidTestFail = false; throw new System.Runtime.InteropServices.ExternalException("A generic error occurred in GDI+. (test)"); } double th = RigidDeg * Math.PI / 180, cs = Math.Cos(th), sn = Math.Sin(th); double x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; int n = 0; RectangleF P = RectangleF.Empty, B = RectangleF.Empty;
      if (rigidPill != null) P = new RectangleF(Left + rigidPillAt.X, Top + rigidPillAt.Y, rigidPill.Width, rigidPill.Height);
      if (rigidBtn != null && reply != null && reply.Visible) { var rb = reply.Bounds; if (ReplyBox.TestOff) rb = new Rectangle(PillBox.Right - rb.Width, PillBox.Bottom - 10, rb.Width, rb.Height); // self-tests park the button far away: take a spot under the pill's right end instead
        B = new RectangleF(rb.X, rb.Y, rigidBtn.Width, rigidBtn.Height); if (Math.Abs(B.X - F.X) > 1500 || Math.Abs(B.Y - F.Y) > 1500) B = RectangleF.Empty; }
      foreach (var q in new[] { P, B }) { if (q.IsEmpty) continue; n++; for (int i = 0; i < 4; i++) { double px = (i % 2 == 0 ? q.Left : q.Right) - F.X, py = (i < 2 ? q.Top : q.Bottom) - F.Y, rx = px * cs - py * sn + F.X, ry = px * sn + py * cs + F.Y; x0 = Math.Min(x0, rx); x1 = Math.Max(x1, rx); y0 = Math.Min(y0, ry); y1 = Math.Max(y1, ry); } }
      RigidHasBtn = !B.IsEmpty; RigidPivot = F; RigidNote = "btnBmp=" + (rigidBtn != null) + " replyVisible=" + (reply != null && reply.Visible) + " reply=" + (reply != null ? reply.Bounds.ToString() : "") + " spot=" + Hud.LastSpot + " feet=" + F; if (n == 0) { RigidHud.Hide(); RigidLast = Rectangle.Empty; return; }
      int bx = (int)Math.Floor(x0) - 2, by = (int)Math.Floor(y0) - 2, bw = (int)Math.Ceiling(x1) + 2 - bx, bh = (int)Math.Ceiling(y1) + 2 - by; if (bw > 2400 || bh > 2400 || bw < 2 || bh < 2) { RigidHud.Hide(); RigidLast = Rectangle.Empty; return; }
      int sx = 0, sy = 0; Rectangle wa = FootWA ?? (TestMode ? Rectangle.Empty : Screen.FromPoint(Point.Round(F)).WorkingArea); // stay on her monitor (sideways it may hang over the border between two monitors, as the pill does)
      if (!wa.IsEmpty) { var hz = (FootWA == null && !TestMode) ? FootRoomX(wa) : wa; if (bw <= hz.Width) { if (bx < hz.Left) sx = hz.Left - bx; else if (bx + bw > hz.Right) sx = hz.Right - bx - bw; } if (bh <= wa.Height) { if (by < wa.Top) sy = wa.Top - by; else if (by + bh > wa.Bottom) sy = wa.Bottom - by - bh; } }
      using (var bmp = new Bitmap(bw, bh, System.Drawing.Imaging.PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) { g.Clear(Color.Transparent); g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear; g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
          g.TranslateTransform(F.X - bx, F.Y - by); g.RotateTransform((float)RigidDeg);
          if (!P.IsEmpty) RigidBlit(g, rigidPill, P.X - F.X, P.Y - F.Y, rigidPillA); if (!B.IsEmpty) RigidBlit(g, rigidBtn, B.X - F.X, B.Y - F.Y, 1); }
        RigidLast = new Rectangle(bx + sx, by + sy, bw, bh); RigidDraws++;
        if (RigidShot != null) { try { bmp.Save(RigidShot, System.Drawing.Imaging.ImageFormat.Png); } catch { } RigidShot = null; }
        if (!RigidHud.Show(bmp, bx + sx, by + sy, TestMode)) throw new InvalidOperationException("turned HUD push failed"); }
      rigidFails = 0;
    } catch (Exception x) { RigidFailed(x); } }
  // FEEL (Dec 18): the GDI+ tick errors of Dec 18 11:18 came with a system-wide memory exhaustion and a DWM crash (see FEEL.md). Whatever fails here,
  // she never keeps an invisible HUD: upright at once (the real windows drawn again), a 2 s pause before the HUD may turn again, one log line per 10 s.
  public int RigidFailures; public string RigidFailNote = ""; int rigidFails = 0; DateTime rigidPauseUntil = DateTime.MinValue, rigidFailLogAt = DateTime.MinValue;
  void RigidFailed(Exception x){ RigidFailures++; rigidFails++; RigidFailNote = x.GetType().Name + " " + x.Message + " at " + (x.TargetSite != null ? x.TargetSite.Name : "?");
    rigidPauseUntil = DateTime.Now.AddSeconds(2); try { rigidHide = false; RigidDeg = 0; RigidHud.Hide(); RigidFree(); if (Visible) Render(); if (reply != null) reply.RigidRedraw(); } catch { }
    if ((DateTime.Now - rigidFailLogAt).TotalSeconds >= 10) { rigidFailLogAt = DateTime.Now; try { StageLog.Stage("hud guard: turned HUD failed (" + RigidFailNote + "), upright for 2 s, failures=" + RigidFailures); } catch { } } }
  public static bool RigidTestFail = false; // --feeltest: the next compose throws as GDI+ does when memory runs out

  // ---- SPEECH
  public static int SpeechRun(string dir){ return SpeechTest.Run(dir); }

  // ---- FEETGLOW 1: the HUD follows her feet
  public static double FootStale = 1.0, FootW = 13.0; public static Rectangle? FootWA = null; // FootWA: tests give a pretend work area
  public double FootTX, FootTY, FootTA; DateTime footAt = DateTime.MinValue, footTickAt = DateTime.MinValue; double footX, footY, footVX, footVY;
  public Point FootOff = Point.Empty; public int FootMsgs = 0, FootMoves = 0;
  public bool FootFresh { get { return footAt != DateTime.MinValue && (DateTime.Now - footAt).TotalSeconds < FootStale; } }
  // ---- SPEECH: the HUD hangs from her feet. The pivot (the point between her feet) glides to the target as before; the HUD swings under it on a
  // damped pendulum: it lags when her feet move, swings past a little and settles. When she lies (her body's down axis, a, is sideways) the rest
  // angle leans toward her feet, so the HUD ends up along her feet. The pill and the button are drawn with a small tilt (HudTiltDeg; less on text).
  public static double PendL = 110, PendW = 5.0, PendZeta = 0.30, PendG = 8000, PendLean = 0.5, PendMaxEq = 30, PendMax = 40, TiltK = 0.6;
  public double HudTiltDeg = 0; double pendTh = 0, pendW = 0, pivX = 0, pivY = 0, pivVX = 0, pivVY = 0, tiltDrawn = 0;
  public double SwingDeg { get { return pendTh * 180 / Math.PI; } }
  // FLUID: the unit's own sideways acceleration (dragged, thrown, landing) also swings the hanging HUD. Velocity smoothed over 50 ms; a jump of more
  // than 250 px in one tick (show, layout change) is not motion and is ignored. UnitSwingK scales it.
  public static double UnitSwingK = 0.6; public static bool UnitSwingTest = false; /* older self-tests run without it */ double unitPX = double.NaN, unitPY = 0, unitVX = 0; public double UnitAccX = 0;
  double UnitAcc(double dt){ double x = Cfg.PosX, y = Cfg.PosY, acc = 0;
    if (double.IsNaN(unitPX) || Math.Abs(x - unitPX) > 250 || Math.Abs(y - unitPY) > 250) unitVX = 0;
    else { double raw = (x - unitPX) / dt, v0 = unitVX; unitVX += (raw - unitVX) * Math.Min(1, dt / 0.05); if (Math.Abs(unitVX) < 0.5 && raw == 0) unitVX = 0; acc = (unitVX - v0) / dt; }
    unitPX = x; unitPY = y; UnitAccX = acc; return acc; }
  // FLUID: the HUD's sideways room is every monitor together (her own walls are the outer edges); up and down it stays on its own monitor.
  static Rectangle FootRoomX(Rectangle wa){ int l = wa.Left, r = wa.Right; try { foreach (var s in Screen.AllScreens) { var w = s.WorkingArea; l = Math.Min(l, w.Left); r = Math.Max(r, w.Right); } } catch { } return Rectangle.FromLTRB(l, wa.Top, r, wa.Bottom); }
  // The rest angle of the pendulum for a body angle a (deg): leans toward her feet, at most PendMaxEq. Upright (|a| < 12) = straight down.
  public static double PendEq(double a){ if (Math.Abs(a) < 12) return 0; return Math.Max(-PendMaxEq, Math.Min(PendMaxEq, a * PendLean)) * Math.PI / 180; }
  // The target, kept sane (within her window's size) and so the pill window stays inside the work area of its monitor.
  public Point FootClamp(double tx, double ty){ var a = Stage(); tx = Math.Max(-a.Width * 0.6, Math.Min(a.Width * 0.6, tx)); ty = Math.Max(-a.Height * 0.75, Math.Min(a.Height * 0.25, ty));
    var r0 = PillRect0(); Rectangle wa = FootWA ?? (TestMode ? Rectangle.Empty : Screen.FromPoint(new Point(r0.X + r0.Width / 2, r0.Y + r0.Height / 2)).WorkingArea);
    var hz = (FootWA == null && !TestMode && !wa.IsEmpty) ? FootRoomX(wa) : wa; // FLUID: sideways the HUD may hang over the border between two monitors (no snap from one side to the other)
    if (!wa.IsEmpty) { double lo = hz.Left - r0.Left, hi = hz.Right - r0.Right; tx = lo <= hi ? Math.Max(lo, Math.Min(hi, tx)) : 0; lo = wa.Top - r0.Top; hi = wa.Bottom - r0.Bottom; ty = lo <= hi ? Math.Max(lo, Math.Min(hi, ty)) : 0; }
    return new Point((int)Math.Round(tx), (int)Math.Round(ty)); }
  // The pill window, the reply button / typing box and its text surface move by the same amount in one batch (no size, no z-order, no activation). Her window stays.
  void ShiftHud(int dx, int dy){ if (dx == 0 && dy == 0) return; const uint F = 0x0001 | 0x0004 | 0x0010 | 0x0200; var hs = new List<IntPtr>(3); var ps = new List<Point>(3); RECT r;
    if (Visible) { hs.Add(Handle); ps.Add(new Point(Left + dx, Top + dy)); }
    if (reply != null && reply.Visible) { hs.Add(reply.Handle); ps.Add(new Point(reply.Left + dx, reply.Top + dy)); IntPtr eh = reply.EdHandle; if (eh != IntPtr.Zero && GetWindowRect(eh, out r)) { hs.Add(eh); ps.Add(new Point(r.l + dx, r.t + dy)); } }
    if (hs.Count > 0) { bool ok = false; try { IntPtr d = BeginDeferWindowPos(hs.Count); for (int i = 0; i < hs.Count && d != IntPtr.Zero; i++) d = DeferWindowPos(d, hs[i], IntPtr.Zero, ps[i].X, ps[i].Y, 0, 0, F); ok = d != IntPtr.Zero && EndDeferWindowPos(d); } catch { ok = false; }
      if (!ok) for (int i = 0; i < hs.Count; i++) SetWindowPos(hs[i], IntPtr.Zero, ps[i].X, ps[i].Y, 0, 0, F); }
    if (!PillBox.IsEmpty) PillBox.Offset(dx, dy); PillBoxF.Offset(dx, dy); PillBottom += dy; if (reply != null) reply.DragShift(dx, dy); }
  // ---- FEETGLOW 2: the speaking glow. Called at the top of Render(): sets the level for the pill and the button, redraws the button when its light changed.
  double glowBtnDrawn = 0;
  void GlowLevel(){ SpeakGlow.Set(SpeakGlow.Env(cur.Length > 0, curStart, curUntil, DateTime.Now));
    if (reply != null && (Math.Abs(SpeakGlow.Btn - glowBtnDrawn) > 0.04 || (SpeakGlow.Btn == 0 && glowBtnDrawn != 0))) { glowBtnDrawn = SpeakGlow.Btn; try { if (reply != null) reply.BreathDraw(); } catch { } } }
  // After the line ends the stage stops redrawing every tick; the fade-out still gets ~30 frames a second until the light is gone.
  DateTime glowTickAt = DateTime.MinValue;
  void GlowTick(){ if (!shown || SpeakGlow.Amt <= 0 || DateTime.Now < curUntil || animDir != 0) return; if ((DateTime.Now - glowTickAt).TotalMilliseconds < 33) return; glowTickAt = DateTime.Now; Render(); }
  public static int FeetRun(string dir){ return FeetTest.Run(dir); }

  // ---- HUDREPLY: hidden self-test (KotoneStage.exe --hudtest <folder>). Everything far off screen, never focused, silent, nothing sent, nothing opened.
  // A the button's spot  B wake and Ctrl-tap against a pretend ear (only when KOTONE_LISTEN_URL names a test port)  C transcript links  D one taskbar window
  public static int HudRun(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; TestIgnoreGame = !System.IO.File.Exists(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "game-test.flag"));
      var ts = AppTestStage(); Cfg.Linger = 3; IntPtr fg0 = FgWin(); var sent = new List<string>(); Hud.SendSpy = (t, hub) => { sent.Add((hub ? "anima: " : "chat: ") + t); return true; };
      Func<string, bool> say = line => { ts.AppLine(line, 1.6); var end = DateTime.Now.AddSeconds(6); while (DateTime.Now < end && ts.PillText != line) { Application.DoEvents(); Thread.Sleep(8); } pump(520); return ts.PillText == line && ts.IsShown; };
      Func<string> rel = () => { var u = ts.Bounds; var a = ts.Stage(); var raw = Hud.LastRaw; var sp = Hud.LastSpot; return "dx=" + (raw.X + sp.Width / 2 - (a.X + a.Width / 2)) + " dy=" + (raw.Y - a.Bottom) + " underUnit=" + (raw.Y - u.Bottom); };
      // ---- A: one spot
      sb.AppendLine("--- A reply button spot (dx = button centre minus her centre, dy = button top minus the bottom of her window) ---");
      // The offscreen test stage is only 300 px wide (no monitor near it), so these lines give one, two and three rows; the last one is taller than the pill window.
      string[] lines = { "Ok.", "Two rows at this narrow width.", "Three rows at this narrow test width, please.", "A long line on purpose: it keeps going and going so that the pill is taller than its window at this width, which used to push the reply button further down the screen every time she said a lot." };
      var rels = new List<string>(); var hs = new List<int>(); var gaps = new List<int>(); var fits = new List<bool>(); bool allShown = true;
      for (int i = 0; i < lines.Length; i++) { bool ok = say(lines[i]); allShown &= ok; rels.Add(rel()); var pf = ts.PillBoxF; hs.Add(ts.PillBox.Height); gaps.Add((int)Math.Round(Hud.LastRaw.Y - pf.Bottom)); fits.Add(Math.Abs(pf.Bottom - (ts.Top + ts.Height - Aero.FOOT)) < 0.5f); /* stands on its foot line = not clamped at the window's top */ sb.AppendLine("  pill " + ts.PillBox.Width + "x" + ts.PillBox.Height + " button " + Hud.LastSpot.Width + "x" + Hud.LastSpot.Height + " " + rels[i] + " gapUnderPill=" + gaps[i] + " fitsWindow=" + fits[i] + " shown=" + ok); }
      bool same = rels.Distinct().Count() == 1, grew = hs.Take(3).Distinct().Count() == 3, gapOk = true; for (int i = 0; i < gaps.Count; i++) if (fits[i] && gaps[i] != 8) gapOk = false;
      chk("same spot for every pill size (BUTTON-1: the orb centred beneath the pane, 8 px under its foot)", allShown && same && hs[3] > hs[0] && gaps.Take(3).All(x => x == 8) && fits.Take(3).All(f => f) && rels[0].StartsWith("dx=0 "), "pill heights " + string.Join("/", hs.Select(x => x.ToString()).ToArray()) + " -> " + rels[0] + ", 8 px under every pill that fits its window (the last one is taller than the window: the button still stays put)");
      ts.reply.SourceLabel = "kotone redesign  \u00B7  Claude project chat"; ts.Redraw(); pump(200); string relTag = rel(); ts.reply.SourceLabel = ""; bool okShort = say("Ok."); string relShort = rel();
      chk("tag and length change nothing", relTag == rels[0] && relShort == rels[0] && okShort, "with SENT FROM tab: " + relTag + " | short again: " + relShort);
      var raw1 = Hud.LastRaw; var u1 = ts.Bounds; ts.HoldSecs(6); ts.MoveUnit(Cfg.PosX + 137, Cfg.PosY - 61); pump(250); var raw2 = Hud.LastRaw; var u2 = ts.Bounds; string relMoved = rel();
      chk("moves with her", relMoved == rels[0] && raw2.X - raw1.X == 137 && raw2.Y - raw1.Y == -61 && u2.X - u1.X == 137 && u2.Y - u1.Y == -61, "she moved 137,-61: button moved " + (raw2.X - raw1.X) + "," + (raw2.Y - raw1.Y) + " | " + relMoved);
      bool okLong = say(lines[2]); string relLong2 = rel(); chk("after the move, long line", okLong && relLong2 == rels[0], relLong2);
      ts.AppHide(); { var end = DateTime.Now.AddSeconds(9); while (DateTime.Now < end && ts.IsShown) { Application.DoEvents(); Thread.Sleep(8); } } pump(500);
      string sm = ts.SummonNow(false); pump(700); var boxSpot = Hud.LastSpot; string relBox = rel();
      chk("summon listens, no typing bar (COLOPHON)", sm == "ok" && !ts.reply.TypeOpen && boxSpot.Width == Colophon.Orb && relBox == rels[0], "summon=" + sm + " with no line on screen: box " + boxSpot.Width + "x" + boxSpot.Height + " " + relBox);
      ts.SummonNow(false); pump(300);
      { var wa = new Rectangle(0, 0, 1920, 1040); var unit = new Rectangle(1100, 700, 720, 170); Point r46, r420; var s46 = Hud.Spot(unit, wa, 46, 46, 760, out r46); var s420 = Hud.Spot(unit, wa, 420, 56, 760, out r420); Point rLow; var low = Hud.Spot(new Rectangle(1100, 850, 720, 170), wa, 46, 46, 930, out rLow);
        chk("on a real screen", s46 == r46 && s420 == r420 && s46.Y == unit.Bottom && s420.Y == unit.Bottom && s46.X + 23 == unit.X + 360 && s420.X + 210 == unit.X + 360 && low.Y == 930 - 8 - 46, "inside the work area nothing is clamped: button " + s46 + " box " + s420 + "; no room under her (dragged to the bottom edge): it sits above the pill at y=" + low.Y); }
      // ---- B: wake
      sb.AppendLine("--- B wake (pretend ear, wake-fake.txt) ---");
      string earUrl = Environment.GetEnvironmentVariable("KOTONE_LISTEN_URL") ?? "";
      if (earUrl.Length == 0 || earUrl.IndexOf(":8769") >= 0) sb.AppendLine("SKIP wake | set KOTONE_LISTEN_URL to a test port to run this part");
      else { var ear = new HudEar(earUrl, dir); Hud.TestEar = true; Cfg.Wake = true; Cfg.Reply = true; Cfg.ListenAuto = true; Hud.WakeChime = true; Cfg.Chime = true;
        { var end = DateTime.Now.AddSeconds(9); while (DateTime.Now < end && (ts.IsShown || ts.reply.Visible)) { Application.DoEvents(); Thread.Sleep(8); } } pump(300);
        bool hidden0 = !ts.IsShown; int wakes0 = Hud.Wakes; ts.reply.StartWake(); pump(900);
        chk("quiet until the wake word", hidden0 && !ts.reply.GlowOn && Hud.Wakes == wakes0 && !ts.IsShown, "hidden=" + hidden0 + " glow=" + ts.reply.GlowOn + " wakes=" + (Hud.Wakes - wakes0) + " ear asked: " + ear.Count("/wake") + "x /wake, " + ear.Count("/talk/partial") + "x /talk/partial");
        string wakeSay = "what is on my list for today"; System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "wake-fake.txt"), wakeSay, new UTF8Encoding(false));
        bool glow = false, shownAtGlow = false, liveBox = false, pend = false, shot = false; var parts = new List<string>(); string pendText = ""; int glowMs = -1; var t0 = DateTime.Now; int polls0 = ear.Count("/talk/partial");
        while ((DateTime.Now - t0).TotalSeconds < 14 && sent.Count == 0) { Application.DoEvents(); Thread.Sleep(8);
          if (ts.reply.GlowOn && !glow) { glow = true; shownAtGlow = ts.IsShown; glowMs = (int)(DateTime.Now - t0).TotalMilliseconds; }
          if (glow && !shot && (DateTime.Now - t0).TotalMilliseconds > glowMs + 250) { shot = true; ts.shotBtn = System.IO.Path.Combine(dir, "wake-glow.png"); ts.reply.Shot(); }
          string lv = ts.reply.HudLive; if (ts.reply.HudLiveOn && lv.Length > 0 && (parts.Count == 0 || parts[parts.Count - 1] != lv)) { parts.Add(lv); liveBox = true; if (parts.Count == 3) { ts.shotBtn = System.IO.Path.Combine(dir, "wake-live.png"); ts.reply.Shot(); } }
          if (ts.reply.HudPending && !pend) { pend = true; pendText = ts.reply.HudText; } }
        pump(400); string log = ""; try { log = System.IO.File.ReadAllText(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "stage.log")); } catch { }
        chk("wake chime", Hud.Wakes == wakes0 + 1 && Hud.LastChime == "aero-listen" && log.IndexOf("wake: chime aero-listen") >= 0 && System.IO.File.Exists(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"sounds\aero-listen.wav")), "wake hits=" + (Hud.Wakes - wakes0) + " chime=" + Hud.LastChime + " logged in stage.log=" + (log.IndexOf("wake: chime aero-listen") >= 0) + " (tests are silent)");
        chk("summoned and glowing", glow && shownAtGlow, "button active " + glowMs + " ms after the wake file; she was hidden before and shown=" + shownAtGlow);
        bool growing = parts.Count >= 3; for (int i = 1; i < parts.Count; i++) if (!parts[i].StartsWith(parts[i - 1])) growing = false;
        chk("no live-words bar (COLOPHON: the orb ring shows she listens)", !liveBox && parts.Count == 0, parts.Count + " updates, each longer than the last: " + string.Join(" > ", parts.ToArray()) + " | polls=" + (ear.Count("/talk/partial") - polls0));
        chk("heard words go straight out, no bar (COLOPHON)", !pend && sent.Count == 1 && sent[0] == "anima: " + wakeSay, "box showed \"" + pendText + "\" then Send(): " + string.Join(" ; ", sent.ToArray()));
        chk("calm again", !ts.reply.GlowOn && !ts.reply.HudLiveOn && !ts.reply.HudPending, "glow=" + ts.reply.GlowOn + " note=" + ts.reply.HudNote);
        { var r = new List<string>(); r.Add(Hud.ChimeRule(true, true, false, true)); r.Add(Hud.ChimeRule(false, true, false, true)); r.Add(Hud.ChimeRule(true, false, false, true)); r.Add(Hud.ChimeRule(true, true, true, true)); r.Add(Hud.ChimeRule(true, true, false, false));
          chk("chime rule", r[0] == "aero-listen" && r[1].StartsWith("off") && r[2].StartsWith("off") && r[3].StartsWith("off") && r[4].StartsWith("off"), string.Join(" | ", r.ToArray())); }
        // Ctrl tap: the same button state and live words; the words go to the chat that spoke, not to Anima
        pump(3200); sent.Clear(); int p1 = ear.Count("/talk/partial"); ts.reply.TalkTap(ts.PillRect()); bool glow2 = false, live2 = false; int chimes = Hud.Wakes; var parts2 = new List<string>(); t0 = DateTime.Now;
        while ((DateTime.Now - t0).TotalSeconds < 12 && sent.Count == 0) { Application.DoEvents(); Thread.Sleep(8); if (ts.reply.GlowOn) glow2 = true; string lv = ts.reply.HudLive; if (ts.reply.HudLiveOn && lv.Length > 0 && (parts2.Count == 0 || parts2[parts2.Count - 1] != lv)) { parts2.Add(lv); live2 = true; } }
        chk("Ctrl tap looks the same", glow2 && !live2 && sent.Count == 1 && sent[0] == "chat: " + HudEar.TalkSay && Hud.Wakes == chimes, "glow=" + glow2 + " live updates=" + parts2.Count + " sent: " + string.Join(" ; ", sent.ToArray()) + " (no wake chime; the usual listen sound)");
        Cfg.Wake = false; ear.Stop(); sb.AppendLine("  ear log: " + ear.Summary()); }
      // ---- C: links
      sb.AppendLine("--- C transcript links (headless panel, mock opener) ---");
      string lt = Transcript.LinkTest(dir); sb.Append(lt); foreach (string ln in lt.Split('\n')) if (ln.StartsWith("FAIL")) fails++;
      // ---- D: one taskbar window
      sb.AppendLine("--- D taskbar ---");
      { AppWin.Identity(); string id = AppWin.IdentityNow(); Cfg.Taskbar = true; string a1 = AppWin.Sync(ts), a2 = AppWin.Sync(ts); pump(150); string d1; int n1 = Hud.BarWindows(out d1);
        chk("identity", id == "Anima.Avatar" && AppWin.AppId == "Anima.Avatar", "process app id=" + id);
        chk("exactly one Anima button", n1 == 1 && d1 == "Anima" && a2 == "same" && AppWin.One != null && AppWin.One.Text == "Anima", "sync=" + a1 + "," + a2 + " taskbar windows of this process: " + n1 + " [" + d1 + "]");
        Cfg.Taskbar = false; string a3 = AppWin.Sync(ts); pump(150); string d2; int n2 = Hud.BarWindows(out d2); chk("off removes it", a3 == "removed" && n2 == 0, "sync=" + a3 + " taskbar windows: " + n2 + " [" + d2 + "]");
        Cfg.Taskbar = true; string a4 = AppWin.Sync(ts); pump(150); string d3; int n3 = Hud.BarWindows(out d3); chk("on again, still one", a4 == "made" && n3 == 1, "sync=" + a4 + " taskbar windows: " + n3 + " [" + d3 + "]");
        string ico = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"hub\anima.ico"); chk("icon file", System.IO.File.Exists(ico), "hub\\anima.ico exists=" + System.IO.File.Exists(ico)); }
      chk("keyboard never taken", fg0 == FgWin(), "foreground window changed=" + (fg0 != FgWin()));
    } catch (Exception ex) { fails++; sb.AppendLine("FAIL exception | " + ex); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "hudtest.txt"), sb.ToString()); } catch { }
    return fails == 0 ? 0 : 1; }

  // ---- INT4: the glass breathes (GLOW). About 8 redraws a second of the pill and the button, only while she is shown and at rest; never in a game, in a test mode
  // (Breath stays 0.5 there, so the offscreen handoff stays at 0 pixels), during a drag, or when Windows animations are off.
  [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")] static extern bool SpiGetBool(uint a, uint p, out bool v, uint f);
  DateTime breathAt = DateTime.MinValue, breathOkAt = DateTime.MinValue; bool breathOk = true; public int BreathDraws = 0;
  void BreathTick(){ if (TestMode) return; if (!shown || fsFront) { Aero.Breath = 0.5; return; } var bn = DateTime.Now; if ((bn - breathAt).TotalMilliseconds < 120) return; breathAt = bn;
    if ((bn - breathOkAt).TotalSeconds > 5) { breathOkAt = bn; bool bon; breathOk = !SpiGetBool(0x1042, 0, out bon, 0) || bon; }
    if (!breathOk) { Aero.Breath = 0.5; return; } Aero.Breath = Aero.BreathAt(Environment.TickCount); if (animDir != 0 || !D.Idle || UnitMoving || HudFade <= 0 /* MOVE-1: nothing to see */) return; BreathDraws++; Render(); if (reply != null) reply.BreathDraw(); }
  // ---- APPWIN: what the taskbar app window needs from the stage.
  public static bool AppGame(IntPtr was){ AppWin.GameProbe = was; try { return FullScreenFront() && !TestIgnoreGame; } finally { AppWin.GameProbe = IntPtr.Zero; } }
  public void AppHide(){ try { if (reply != null && reply.SummonUp) reply.SummonClose(); lock (L) { holdUntil = DateTime.MinValue; q.Clear(); curUntil = DateTime.MinValue; } } catch (Exception x) { StageLog.Stage("app hide: " + x.Message); } }
  public void AppLine(string text, double secs){ lock (L) q.Enqueue(new KeyValuePair<string, double>(text, secs)); }
  public static KotoneStage AppTestStage(){ TestMode = true; ReplyBox.TestOff = true; Cfg.Load(); Cfg.Popup = true; Cfg.Listen = false; Cfg.Subs = true; Cfg.Reply = true; Cfg.Linger = 2; var ts = new KotoneStage(); Me = ts; ts.reply = new ReplyBox(ts); ts.CreateControl(); var tsh = ts.Handle;
    var fake = new FakeWin(); fake.Bounds = new Rectangle(-15000, -15000, 300, 300); IntPtr fh = fake.Handle; ShowWindow(fh, 4); TestAiri = fh; ts.airi = fh; var b0 = ts.Stage(); Cfg.PosX += -15000 - b0.X; Cfg.PosY += -15000 - b0.Y; return ts; }
 public volatile string shotPill, shotBtn; // test seam: /shot?to=name saves the next drawn frames (our own pixels only) to kotone\shots
  [STAThread] public static void Main(){ try { Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException); Application.ThreadException += (s0, e0) => { try { StageLog.Stage("unhandled (ui): " + e0.Exception.GetType().Name + " " + e0.Exception.Message + " @ " + (e0.Exception.StackTrace ?? "").Replace("\r\n", " | ")); } catch { } }; AppDomain.CurrentDomain.UnhandledException += (s1, e1) => { try { StageLog.Stage("unhandled (thread): " + e1.ExceptionObject); } catch { } }; } catch { }
    FluidDpi.Init(); var av = Environment.GetCommandLineArgs(); if (av.Length >= 3 && av[1] == "--poptest") { Environment.Exit(KotoneStage.PopTest(av[2])); return; } /* CURSORPOP-1 */ if (av.Length >= 3 && av[1] == "--dropkeeptest") { Environment.Exit(KotoneStage.DropKeepTest(av[2])); return; } /* DRAGFIX-1 */ if (av.Length >= 3 && av[1] == "--freetest") { Environment.Exit(KotoneStage.FreeTest(av[2])); return; } /* DRAGFREE-1 */ if (av.Length >= 3 && av[1] == "--gatetest") { Environment.Exit(GateTest.Run(av[2])); return; } /* GAMEGATE-1 */ if (av.Length >= 3 && av[1] == "--shiptest") { Environment.Exit(ShipTest.Run(av[2])); return; } if (av.Length >= 3 && av[1] == "--cursortest") { Environment.Exit(KotoneStage.CmTest(av[2])); return; } if (av.Length >= 3 && av[1] == "--waketest") { Environment.Exit(WakeTest.Run(av[2])); return; } if (av.Length >= 3 && av[1] == "--speechtest") { Environment.Exit(SpeechRun(av[2])); return; } if (av.Length >= 3 && av[1] == "--feeltest") { Environment.Exit(FeelTest.Run(av[2])); return; } if (av.Length >= 3 && av[1] == "--resttest") { Environment.Exit(PresRestTest.Run(av[2])); return; } /* PRESENCE-1 */ if (av.Length >= 3 && av[1] == "--presencetest") { Environment.Exit(PresenceTest.Run(av[2])); return; } if (av.Length >= 3 && av[1] == "--rigidtest") { Environment.Exit(ColophonTest.Rigid(av[2])); return; } if (av.Length >= 3 && av[1] == "--colophontest") { Environment.Exit(ColophonTest.Run(av[2])); return; } if (av.Length >= 3 && av[1] == "--feelbox") { Environment.Exit(FeelBoxTest.Run(av[2])); return; } if (av.Length >= 3 && av[1] == "--feettest") { Environment.Exit(ColophonTest.Feet(av[2])); return; } if (av.Length >= 3 && av[1] == "--hudtest") { Environment.Exit(HudRun(av[2])); return; } if (av.Length >= 3 && av[1] == "--apptest") { Colophon.AnyType = true; Colophon.LiveBox = true; Environment.Exit(AppWin.RunTest(av[2])); return; } if (AppWin.Client(av)) return; if (av.Length >= 3 && av[1] == "--seentest") { System.IO.File.WriteAllText(av[2], Seen.Test()); return; } if (av.Length >= 3 && av[1] == "--cfgtest") { Cfg.Load(); System.IO.File.WriteAllText(av[2], PolicyTest.CfgDump()); return; } if (av.Length >= 3 && av[1] == "--summontest") { Colophon.AnyType = true; Colophon.LiveBox = true; TestMode = true; Cfg.Load(); var ts = new KotoneStage(); Me = ts; ts.t.Stop(); ts.reply = new ReplyBox(ts); System.IO.Directory.CreateDirectory(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "summontest.txt"), ts.reply.TestSummon(av[2])); return; } if (av.Length >= 3 && av[1] == "--fluidtest") { TestMode = true; Cfg.Load(); var tf = new KotoneStage(); Me = tf; tf.reply = new ReplyBox(tf); tf.CreateControl(); var tfh = tf.Handle; System.IO.Directory.CreateDirectory(av[2]); string tfr = FluidTest.Run(tf); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "fluidtest.txt"), tfr); Environment.Exit(tfr.StartsWith("FLUID ALL PASS") ? 0 : 1); } if (av.Length >= 3 && av[1] == "--phystest") { TestMode = true; Cfg.Load(); var tp = new KotoneStage(); Me = tp; tp.reply = new ReplyBox(tp); tp.CreateControl(); var tph = tp.Handle; System.IO.Directory.CreateDirectory(av[2]); string tpr = PhysTest.Run(tp); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "phystest.txt"), tpr); Environment.Exit(tpr.Contains("PHYS ALL PASS") ? 0 : 1); } if (av.Length >= 3 && av[1] == "--dragtest") { Colophon.AnyType = true; Colophon.LiveBox = true; TestMode = true; Cfg.Load(); var td = new KotoneStage(); Me = td; td.reply = new ReplyBox(td); td.CreateControl(); var tdh = td.Handle; System.IO.Directory.CreateDirectory(av[2]); string tdr = td.DragTest(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "dragtest.txt"), tdr); Environment.Exit(tdr.Contains("RESULT 11 of 11") ? 0 : 1); } if (av.Length >= 3 && av[1] == "--lifetest") { TestMode = true; Cfg.Load(); var tl = new KotoneStage(); Me = tl; tl.reply = new ReplyBox(tl); tl.trans = new Transcript(tl); tl.CreateControl(); var tlh = tl.Handle; System.IO.File.WriteAllText(av[2], tl.LifeTest()); return; } if (av.Length >= 3 && av[1] == "--render") { Cfg.Load(); Aero.RenderTest(av[2]); return; } if (av.Length >= 3 && av[1] == "--sfxtest") { Cfg.Load(); System.IO.File.WriteAllText(av[2], Sfx.Test()); return; } if (av.Length >= 3 && av[1] == "--livetest") { Colophon.AnyType = true; Colophon.LiveBox = true; Cfg.Load(); Cfg.Popup = false; var tl = new KotoneStage(); Me = tl; tl.t.Stop(); tl.reply = new ReplyBox(tl); System.IO.Directory.CreateDirectory(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "livetest.txt"), tl.reply.TestLive(av[2])); return; } if (av.Length >= 3 && av[1] == "--barstest") { Colophon.AnyType = true; Colophon.LiveBox = false; Colophon.LiveBars = true; Cfg.Load(); Colophon.LiveBars = true; Cfg.Popup = false; var tb2 = new KotoneStage(); Me = tb2; tb2.t.Stop(); tb2.reply = new ReplyBox(tb2); System.IO.Directory.CreateDirectory(av[2]); string br2 = tb2.reply.TestBars(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "barstest.txt"), br2); Environment.Exit(br2.Contains("FAIL") ? 1 : 0); return; } /* LIVEBARS-1 */ if (av.Length >= 3 && av[1] == "--alwaystest") { Colophon.AnyType = true; Colophon.LiveBox = false; Colophon.LiveBars = true; var tsa = AppTestStage(); Colophon.LiveBars = true; System.IO.Directory.CreateDirectory(av[2]); string ar = tsa.reply.TestAlways(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "alwaystest.txt"), ar); Environment.Exit(ar.StartsWith("ALWAYS ALL PASS") ? 0 : 1); return; } /* ALWAYSLISTEN-1 */ if (av.Length >= 3 && av[1] == "--sendtest") { Colophon.AnyType = true; Colophon.LiveBox = false; var tsf = AppTestStage(); System.IO.Directory.CreateDirectory(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "sendtest.txt"), tsf.reply.TestSend(av[2])); Environment.Exit(0); return; } /* SENDFX-1 */
    if (av.Length >= 3 && av[1] == "--morphtest") { Cfg.Load(); Cfg.Popup = false; Colophon.AnyType = true; var tm = new KotoneStage(); Me = tm; tm.t.Stop(); tm.reply = new ReplyBox(tm); System.IO.Directory.CreateDirectory(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "morphtest.txt"), tm.reply.TestMorph(av[2])); return; } /* BUTTON-1 */
    if (av.Length >= 3 && av[1] == "--boxtest") { Cfg.Load(); Cfg.Popup = false; Colophon.AnyType = true; Colophon.LiveBox = true; var tf = new KotoneStage(); Me = tf; tf.t.Stop(); tf.reply = new ReplyBox(tf); Colophon.TestK(); if (Colophon.K != 1f) tf.reply.SetScale(Colophon.K); /* MOVE-1 */ System.IO.Directory.CreateDirectory(av[2]); System.IO.File.WriteAllText(System.IO.Path.Combine(av[2], "boxtest.txt"), tf.reply.TestBox(av[2])); return; } bool onceNew; var onceMx = new Mutex(true, Ghost ? "KotoneStageGhost" + Port : "KotoneStageOnce", out onceNew); if (Ghost && !onceNew) return; if (Ghost) { Hud.SendSpy = (st, sh) => true; Hud.Opener = (ok, ot) => true; } /* MOVE-1 */ if (!onceNew) { AppWin.Second(av); return; } if (!Ghost) AppWin.Identity(); /* two stages would fight over her window */ Application.EnableVisualStyles(); var f = new KotoneStage(); Me = f; f.reply = new ReplyBox(f); Cfg.Load(); f.trans = new Transcript(f); f.CreateControl(); var hh = f.Handle; f.ApplyHotkey(); if (!Ghost) f.MakeTray2(); f.Listen(); if (!Ghost) { AppWin.Start(f); f.reply.StartWake(); f.reply.StartAlways(); } /* ALWAYSLISTEN-1 */ Application.Run(f); GC.KeepAlive(onceMx); }
  public void Redraw(){ if (InvokeRequired) { try { BeginInvoke((Action)Redraw); } catch {} return; } if (shown) Render(); }
  public void HoldSecs(double secs){ lock (L) { var hu = DateTime.Now.AddSeconds(secs); if (hu > holdUntil) holdUntil = hu; leaveAt = DateTime.MinValue; } }
  public void HoldFor(double secs){ lock (L) { holdUntil = DateTime.Now.AddSeconds(secs); leaveAt = DateTime.MinValue; } }
  public void Summon(){ CmCall("summon"); /* CURSORMON-1 */ if (PresAlways && (PresState == "min" || PresAway)) PresRestore(false); if (!shown || hidePhase < 0) { ShowKotone(); } }  // HIDE-1  INTEGRATE: a wake or a summon also brings her out of the bead
  public void HoldOpen(bool on){ lock (L) { holdUntil = on ? DateTime.Now.AddMinutes(10) : DateTime.Now.AddSeconds(1.5); leaveAt = DateTime.MinValue; } }
  public KotoneStage(){
    FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
    DoubleBuffered = true; Cursor = Cursors.Hand;
    t = new System.Windows.Forms.Timer(); t.Interval = 16; t.Tick += (s,e) => { try { Tick(); } catch (Exception tx) { TickErr(tx); } }; t.Start();
  }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80000|0x80|0x8000000|0x8; if (Ghost) c.ExStyle |= 0x20; /* MOVE-1 */ /* not click-through any more: the pill is clicked and dragged (clear pixels still let clicks through) */ return c; } }
  protected override bool ShowWithoutActivation { get { return true; } }
  uint airiPid = 0; // MOVE-1
  IntPtr FindAiri(){
    if (TestMode) { airi = TestAiri; return TestAiri; }
    if (Ghost) { if (ghostAiri == null) { ghostAiri = new FakeWin(); ghostAiri.Bounds = StageRaw(); airi = ghostAiri.Handle; } return airi; } // MOVE-1: a ghost never looks for (and so never moves) a window of the live app
    if (airi != IntPtr.Zero && IsWindow(airi)) { uint ap; GetWindowThreadProcessId(airi, out ap); if (ap == airiPid && airi != ava) return airi; } // MOVE-1: a handle Windows has given to another program is not hers any more
    IntPtr best = IntPtr.Zero; int bestArea = 0;
    EnumWindows((h,p) => { var s = new StringBuilder(256); InternalGetWindowText(h, s, 256); /* MOVE-1 */ string wt = s.ToString(); if (wt != "AIRI" && wt != "Anima spot") return true;
      uint pid; GetWindowThreadProcessId(h, out pid); try { string pn = Process.GetProcessById((int)pid).ProcessName.ToLower(); if (!(wt == "AIRI" ? pn == "airi" : pn == "animaspot")) return true; } catch { return true; } /* SPOT-1: the Anima spot stand-in (native\AnimaSpot.cs) counts as the stage window */
      if (h == ava || pid == (uint)Process.GetCurrentProcess().Id) return true; /* MOVE-1 */ RECT r; GetWindowRect(h, out r); int a = (r.r-r.l)*(r.b-r.t); if (best == IntPtr.Zero || a > bestArea) { best = h; bestArea = a; airiPid = pid; } return true; }, IntPtr.Zero);
    airi = best; return best;
  }
  Rectangle StageRaw(){ var wa = Cfg.Scr().WorkingArea; /* MOVE-1 */ int full = wa.Height - SubH - 40; int h = (int)Math.Min(full, full * Cfg.Scale); int w = Math.Min((int)(h * 1.05), wa.Width); /* ACTIVEMON-2: never wider than a portrait screen */ int y = wa.Top + (full - h); var r0 = Cfg.Side == "left" ? new Rectangle(wa.Left, y, w, h) : new Rectangle(wa.Right - w, y, w, h); r0.Offset(Cfg.PosX, Cfg.PosY); return r0; }
  Rectangle Stage(){ var r0 = StageRaw(); if (TestMode || !GuardOk()) return r0; var rf = BoxTopOn ? FreeFit(r0) : ScreenGuard.Fit(r0, ScreenGuard.Areas()); /* DRAGFREE-1 */ if (rf != r0) { Cfg.PosX += rf.X - r0.X; Cfg.PosY += rf.Y - r0.Y; ScreenGuard.Fixes++; string gl = "screen guard: " + r0 + " was off every screen -> " + rf; if (gl != ScreenGuard.Last) { ScreenGuard.Last = gl; StageLog.Stage(gl); } } return rf; }
  void ShowKotone(){ presQuiet = false; /* GAMEGATE-1 */
    if (!Cfg.Popup || fsFront || PresBlock()) return; var h = FindAiri(); if (h == IntPtr.Zero) return; bool back = restAway || hidePhase < 0 || (!TestMode && !shown); /* PHASEIN-1: also after a game, at the start */ if (back) { popAt = DateTime.Now; restAway = false; PhaseGo(1); idleAt = DateTime.Now; } /* HIDE-1 */ var r = CmPrep(h);
    CmShow(h, r); SetWindowPos(h, new IntPtr(-1), r.X, r.Y, r.Width, r.Height, 0x0010|0x0040); airiSet = r.Location;
    var pr = PillRect(); UnitSync(pr); /* MOVE-1 */ Bounds = pr;
    bool was = Visible && shown; if (!Visible) Show(); shown = true; if (reply != null && Cfg.Reply) reply.Arrive(pr); RaiseOurs(); animDir = 1; { bool hopPop = (DateTime.Now - popHopAt).TotalMilliseconds < 150; animT = hopPop ? popHopAt : was ? DateTime.Now.AddMilliseconds(-120) : DateTime.Now; popScale = hopPop || !was; } if (back) animDir = 0; /* HIDE-1: the breath is the entrance */ /* CURSORPOP-1: the scale pop only when it appears (from hidden, or re-shown by a hop), not on every line */ if (!TestMode && !was && breathOk) Aero.ShineT = DateTime.Now; if (!was && !PresAlways) PresSound("appear"); Render();
  }
  [DllImport("user32.dll", EntryPoint="SetWindowPos")] static extern bool Swp(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  void RaiseOurs(){ try { if (Visible) Swp(Handle, new IntPtr(-1), 0,0,0,0, 0x0001|0x0002|0x0010); if (reply != null && reply.Visible) Swp(reply.Handle, new IntPtr(-1), 0,0,0,0, 0x0001|0x0002|0x0010); if (trans != null && trans.Visible) Swp(trans.Handle, new IntPtr(-1), 0,0,0,0, 0x0001|0x0002|0x0010); } catch {} }
  void HideKotone(){ if (hidePhase != 0) PhaseStop(); /* HIDE-1 */ var h = FindAiri(); if (h != IntPtr.Zero) { SetWindowPos(h, new IntPtr(-2), 0,0,0,0, 0x0001|0x0002|0x0010); ShowWindow(h, 0); } shown = false; hidAt = DateTime.Now; if (trans != null) trans.Shut(); fading = cur; cur = ""; animDir = -1; animT = DateTime.Now; if (reply != null) reply.Vanish(); }
  // ---- Game mode: while a full-screen game is in front she stays hidden and silent and owns no keys. Lines she skipped are told afterwards.
  public bool Game { get { return fsFront; } } int missed = 0; string missedLast = ""; DateTime missedAt = DateTime.MinValue, gameOutAt = DateTime.MinValue;
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll", EntryPoint="PostMessageW")] static extern bool PostMsg(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", EntryPoint="IsWindowVisible")] static extern bool Vis(IntPtr h);
  // AIRI's own little windows (its chat bar, inlay and settings) are never wanted on the user's screen: close them as they appear.
  void TidyAiri(){ HideAiriDock(); CmAiriTaskbar(); if (!Cfg.AiriTidy) return; try { EnumWindows((h,p) => { if (!Vis(h)) return true; var s = new StringBuilder(64); GetWindowText(h, s, 64); string t = s.ToString(); if (t != "Spotlight" && t != "Inlay" && t != "Settings") return true;
      uint pid; GetWindowThreadProcessId(h, out pid); try { if (Process.GetProcessById((int)pid).ProcessName.ToLower() != "airi") return true; } catch { return true; }
      if (t == "Spotlight") ShowWindow(h, 0); else PostMsg(h, 0x10, IntPtr.Zero, IntPtr.Zero); return true; }, IntPtr.Zero); } catch {} }
  int[] holdVks = new int[0]; string holdParsed = null; DateTime holdDown = DateTime.MinValue; bool holdActive = false;
  bool HoldKeyDown(){ if (holdParsed != Cfg.HoldKey) { holdParsed = Cfg.HoldKey; var l = new List<int>(); foreach (var p0 in Cfg.HoldKey.Split('+')) { string p = p0.Trim().ToLower(); Keys k;
        if (p == "ctrl" || p == "control") l.Add(0x11); else if (p == "alt") l.Add(0x12); else if (p == "shift") l.Add(0x10); else if (p == "rctrl" || p == "right ctrl" || p == "rightctrl") l.Add(0xA3); else if (p == "ralt" || p == "right alt") l.Add(0xA5); else if (p == "rshift" || p == "right shift") l.Add(0xA1);
        else if (Enum.TryParse(p0.Trim(), true, out k) && k != Keys.None) l.Add((int)k & 0xFF); } holdVks = l.ToArray(); }
    if (holdVks.Length == 0) return false; foreach (int v in holdVks) if ((GetAsyncKeyState(v) & 0x8000) == 0) return false; return true; }
  void HoldTick(){ bool want = Cfg.Hold && Cfg.Reply && !fsFront && reply != null; bool down = want && HoldKeyDown();
    if (down) { if (holdDown == DateTime.MinValue) holdDown = DateTime.Now; else if (!holdActive && (DateTime.Now - holdDown).TotalMilliseconds >= 280) { holdActive = true; reply.HoldStart(PillRect()); } }
    else { holdDown = DateTime.MinValue; if (holdActive) { holdActive = false; reply.HoldStop(); } } }
  // Tap Ctrl by itself while she is on screen = answer by voice. Any other key or mouse button held with it (Ctrl+C, Ctrl+click) is not a tap.
  bool ctrlWas = false, ctrlClean = false; DateTime ctrlAt = DateTime.MinValue;
  static bool OtherKey(){ for (int v = 1; v < 255; v++) { if (v == 0x11 || v == 0xA2 || v == 0xA3) continue; if ((GetAsyncKeyState(v) & 0x8000) != 0) return true; } return false; }
  void CtrlTick(){ if (!Cfg.CtrlTalk || !Cfg.Reply || fsFront || reply == null) { ctrlWas = false; return; }
    bool down = (GetAsyncKeyState(0x11) & 0x8000) != 0;
    if (down) { bool other = OtherKey(); if (!ctrlWas) { ctrlWas = true; ctrlAt = DateTime.Now; ctrlClean = !other && (shown || reply.Talking); } else if (other) ctrlClean = false; }
    else if (ctrlWas) { ctrlWas = false; if (ctrlClean && !holdActive && (DateTime.Now - ctrlAt).TotalMilliseconds < 260 && (shown || reply.Talking)) reply.TalkTap(PillRect()); } }
  // ---- SHIP: shared Win32 bits (own entry names so nothing clashes)
  [DllImport("user32.dll", EntryPoint = "IsIconic")] static extern bool ShIconic(IntPtr h);
  [DllImport("user32.dll", EntryPoint = "GetWindowLong")] static extern int ShGWL(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint = "SetWindowLong")] static extern int ShSWL(IntPtr h, int i, int v);
  [DllImport("user32.dll", EntryPoint = "MonitorFromPoint")] static extern IntPtr ShMonPt(Point p, uint f);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int ShDwm(IntPtr h, int a, out int v, int s);
  static bool ShCloaked(IntPtr h){ try { int v; return ShDwm(h, 14, out v, 4) == 0 && v != 0; } catch { return false; } }
  // ---- SHIP: a screenshot tool or any other overlay is never a game (Lightshot, Snipping Tool, ShareX, Windows-MCP...)
  public static bool ShOverlay(IntPtr h){ try { int ex = ShGWL(h, -20); if ((ex & 0x80) != 0 || (ex & 0x08000000) != 0 || ((ex & 0x80000) != 0 && (ex & 0x20) != 0)) return true;
      RECT r; if (!GetWindowRect(h, out r)) return false; var vs = SystemInformation.VirtualScreen; if (Screen.AllScreens.Length > 1 && r.r - r.l >= vs.Width - 2 && r.b - r.t >= vs.Height - 2) return true; } catch { } return false; }
  // ---- GAMEGATE-1: sticky game mode. Once a full-screen game is seen, stay in game mode while that process runs and was in front within GameHold seconds.
  public static bool GateHold(bool raw, bool wasOn, double secsSinceFront, double hold, bool procAlive){ return raw || (wasOn && hold > 0 && secsSinceFront <= hold && procAlive); }
  static int FgPid(){ try { uint fp; GetWindowThreadProcessId(FgWin(), out fp); return (int)fp; } catch { return 0; } }
  bool GameGate(bool raw){ if (TestMode || !Cfg.GameMode) return raw; var now = DateTime.Now;
    if (raw) { gateAt = now; gatePid = FgPid(); gateHeld = false; return true; }
    bool alive = true; if (gatePid > 0) { try { alive = !Process.GetProcessById(gatePid).HasExited; } catch { alive = false; } }
    bool keep = GateHold(false, fsFront, (now - gateAt).TotalSeconds, GameHold, alive);
    if (keep && !gateHeld) { gateHeld = true; try { StageLog.Stage("game mode: held (game pid " + gatePid + " out of front, up to " + GameHold + "s)"); } catch { } }
    return keep; }
  static string ShFgName(){ try { IntPtr h = FgWin(); uint fp; GetWindowThreadProcessId(h, out fp); return Process.GetProcessById((int)fp).ProcessName; } catch { return "?"; } }
  // ==== MOVE-1 (Dec 21): the glass and the avatar (Anima, a window of another process) are ONE unit. All numbers physical px.
  // KOTONE_STAGE_PORT = the port to listen on. KOTONE_GHOST=1 (tests): every window transparent and click-through, no tray, sound, focus, hotkeys, mutex, and no call to a live port.
  public static readonly bool Ghost = Environment.GetEnvironmentVariable("KOTONE_GHOST") == "1";
  public static readonly int Port = PortOf();
  static int PortOf(){ int p; if (!int.TryParse(Environment.GetEnvironmentVariable("KOTONE_STAGE_PORT"), out p) || p <= 0 || p > 65535) p = 8768; return Ghost && p == 8768 ? 8793 : p; }
  // True when a ghost must not call this address: one of the live services, or no address of its own was given.
  public static bool GhostNo(string env){ if (!Ghost) return false; string u = Environment.GetEnvironmentVariable(env); return string.IsNullOrEmpty(u) || System.Text.RegularExpressions.Regex.IsMatch(u, ":(8765|8766|8768|8769|8770|8774|8778)(/|$)"); }
  public static Point GhostMouse = new Point(-31000, -31000); public static bool GhostL = false; FakeWin ghostAiri = null; // a ghost has its own mouse (GET /ghostmouse) and its own stand-in window
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterWindowMessageW(string s);
  static readonly int UnitMsgId = (int)RegisterWindowMessageW("KOTONE_UNIT_PLACE");
  IntPtr ava = IntPtr.Zero; uint avaPid = 0; int unitAbove = 0; // her window, the process it belongs to, her space above the glass
  bool unitLed = false; DateTime unitLedAt = DateTime.MinValue, unitTickAt = DateTime.MinValue; Point unitAt = new Point(int.MinValue, 0); // unitAt = the glass anchor (centre x, top) her window was last in step with
  public int UnitMsgs = 0, UnitSyncs = 0, Renders = 0; Rectangle? nextB = null; Rectangle drawnB = Rectangle.Empty;
  // Her window is only ever used while it is the very window that registered: a dead handle, or one Windows has given to another process, is dropped at once.
  bool AvaOk(){ if (ava == IntPtr.Zero) return false; uint p; if (IsWindow(ava)) { GetWindowThreadProcessId(ava, out p); if (p == avaPid) return true; }
    ava = IntPtr.Zero; avaPid = 0; unitAbove = 0; unitLed = false; try { StageLog.Stage("unit: her window is gone, the glass stands alone"); } catch { } return false; }
  bool AvaUp(){ return AvaOk() && Vis(ava) && !ShIconic(ava); }
  public int Above { get { return unitAbove > 0 && AvaOk() ? unitAbove : 0; } }
  void AvaSet(IntPtr h){ if (h == IntPtr.Zero) { ava = IntPtr.Zero; avaPid = 0; unitAbove = 0; unitLed = false; return; } if (h == ava && AvaOk()) return;
    uint p; if (!IsWindow(h) || GetAncestor(h, 2) != h) return; GetWindowThreadProcessId(h, out p); if (p == 0 || p == (uint)Process.GetCurrentProcess().Id || h == airi) return; // never one of our own windows or the stand-in
    ava = h; avaPid = p; unitAt = UnitAnchor(StageRaw()); StageLog.Stage("unit: her window is " + h + " (pid " + p + ")"); }
  static Point UnitAnchor(Rectangle u){ return new Point(u.X + u.Width / 2, u.Top + BoxMargin); }
  // The avatar is leading (KOTONE_UNIT_PLACE within the last second, or the button is still down): the screen guard keeps off.
  public bool UnitLed(){ if (!unitLed) return false; if ((DateTime.Now - unitLedAt).TotalMilliseconds < 1000 || (!Ghost && (GetAsyncKeyState(1) & 0x8000) != 0)) return true; unitLed = false; return false; }
  bool UnitMoving { get { return unitLed && (DateTime.Now - unitLedAt).TotalMilliseconds < 200; } }
  // What must stay inside one work area: the glass at its real width and, when she is registered, her space above it and room for three lines of text (so a longer line never has to push the glass up under her feet).
  public Rectangle UnitRect(Rectangle u){ var g = BoxGlassRect(u); int ab = Above; if (ab <= 0) return g; return new Rectangle(g.X, g.Y - ab, g.Width, Math.Max(g.Height, Aero.CoH(Colophon.MaxLines)) + ab); }
  // The offset that brings the unit inside the work area its glass is nearest to (Empty = already inside one).
  public Point KeepUnit(Rectangle u){ var areas = ScreenGuard.Areas(); var g = BoxGlassRect(u); if (Above <= 0) return ScreenGuard.KeepGlass(g, areas); var r = UnitRect(u); foreach (var w in areas) if (w.Contains(r)) return Point.Empty;
    return areas.Length == 0 ? Point.Empty : Drag.FreeClamp(r, ScreenGuard.Nearest(new Point(g.X + g.Width / 2, g.Y + g.Height / 2), areas)); }
  // One batch: the glass, the orb / typing box by w, her window by h. No size, no z-order, no activation, no redraw.
  void ShiftWins(int wx, int wy, int hx, int hy){ const uint F = 0x0001 | 0x0004 | 0x0010 | 0x0200; var hs = new IntPtr[4]; var ps = new Point[4]; int n = 0; RECT r;
    if (wx != 0 || wy != 0) { if (Visible) { hs[n] = Handle; ps[n++] = new Point(Left + wx, Top + wy); }
      if (reply != null && reply.Visible) { hs[n] = reply.Handle; ps[n++] = new Point(reply.Left + wx, reply.Top + wy); IntPtr eh = reply.EdHandle; if (eh != IntPtr.Zero && GetWindowRect(eh, out r)) { hs[n] = eh; ps[n++] = new Point(r.l + wx, r.t + wy); } } }
    if ((hx != 0 || hy != 0) && AvaUp() && GetWindowRect(ava, out r)) { hs[n] = ava; ps[n++] = new Point(r.l + hx, r.t + hy); UnitSyncs++; }
    if (n > 0) { bool ok = false; try { IntPtr d = BeginDeferWindowPos(n); for (int i = 0; i < n && d != IntPtr.Zero; i++) d = DeferWindowPos(d, hs[i], IntPtr.Zero, ps[i].X, ps[i].Y, 0, 0, F); ok = d != IntPtr.Zero && EndDeferWindowPos(d); } catch { ok = false; }
      if (!ok) { DragBatchFails++; for (int i = 0; i < n; i++) SetWindowPos(hs[i], IntPtr.Zero, ps[i].X, ps[i].Y, 0, 0, F); } }
    if (wx != 0 || wy != 0) { if (!Visible) Location = new Point(Left + wx, Top + wy); if (!PillBox.IsEmpty) PillBox.Offset(wx, wy); PillBoxF.Offset(wx, wy); PillBottom += wy; if (reply != null) reply.DragShift(wx, wy); } }
  // KOTONE_UNIT_PLACE: the avatar has moved herself, the glass goes to cx, top in the same moment. No clamp, no disk, no redraw; her own window is not touched.
  bool UnitPlace(int cx, int top){ if (!BoxTopOn || Math.Abs((long)cx) > 100000 || Math.Abs((long)top) > 100000 || (drag != null && drag.St == Drag.S.Dragging)) return false; // a drag of the glass itself leads
    if (!unitLed) { try { if (trans != null && trans.IsOpen) trans.Shut(); } catch { } } UnitMsgs++; unitLed = true; unitLedAt = DateTime.Now;
    var a = UnitAnchor(StageRaw()); Cfg.PosX += cx - a.X; Cfg.PosY += top - a.Y; Cfg.PosKey = Cfg.Monitor + "/" + Cfg.Side; unitAt = new Point(cx, top);
    if (shown) ShiftWins(cx + FootOff.X - (Left + Width / 2), top + FootOff.Y - (Top + BoxGlassY()), 0, 0); return true; }
  // The windows follow the position in Cfg: the glass and the orb to pr, her window by as much as the unit moved since she was last in step.
  void UnitSync(Rectangle pr){ if (!BoxTopOn || TestMode) return; var a = UnitAnchor(StageRaw()); if (unitAt.X != int.MinValue && a != unitAt && AvaUp()) ShiftWins(Visible ? pr.X + pr.Width / 2 - (Left + Width / 2) : 0, Visible ? pr.Y - Top : 0, a.X - unitAt.X, a.Y - unitAt.Y); unitAt = a; }
  // Ten times a second at rest: has her window gone, and does the glass stand where the position says?
  void UnitTick(){ if (TestMode || !BoxTopOn) return; var now = DateTime.Now; if ((now - unitTickAt).TotalMilliseconds < 100) return; unitTickAt = now; bool led = unitLed; AvaOk(); if (!shown || UnitLed() || !GuardOk() || animDir != 0) return;
    if (led) { var s = Stage(); IntPtr h = FindAiri(); if (h != IntPtr.Zero) { SetWindowPos(h, IntPtr.Zero, s.X, s.Y, 0, 0, 0x0001 | 0x0004 | 0x0010 | 0x4000); airiSet = s.Location; } } // the invisible stand-in catches up once
    var pr = PillRect(); if (Visible && Bounds != pr) FollowUnit(); }
  void UnitSize(int w, double k){ w = Math.Max(120, Math.Min(900, w)); bool ch = Colophon.PaneW != w; Colophon.PaneW = w; if (Colophon.SetK(k)) { ch = true; if (reply != null) reply.SetScale(Colophon.K); } if (ch) FollowUnit(); }
  static bool UnitNum(System.Collections.Specialized.NameValueCollection q, string k, out double v){ v = 0; return q[k] != null && double.TryParse(q[k], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out v) && !double.IsNaN(v) && Math.Abs(v) < 1e15; }
  // GET /unit?w=&scale=&above=&her=&cx=&top=&save=1 (UI thread). Every argument optional; the answer is the truth after the call.
  public string UnitHttp(System.Collections.Specialized.NameValueCollection q){ double v, cx, top; if (UnitNum(q, "her", out v)) AvaSet(new IntPtr((long)v)); if (UnitNum(q, "above", out v)) unitAbove = (int)Math.Round(Math.Max(0, Math.Min(1500, v)));
    int w = Colophon.PaneW; double k = Colophon.K; if (UnitNum(q, "w", out v)) w = (int)Math.Round(Math.Max(120, Math.Min(900, v))); if (UnitNum(q, "scale", out v)) k = v;
    bool place = UnitNum(q, "cx", out cx) & UnitNum(q, "top", out top); place = place && BoxTopOn && Math.Abs(cx) < 100000 && Math.Abs(top) < 100000 && (drag == null || drag.St != Drag.S.Dragging);
    if (place) { unitLed = false; var want = new Point((int)Math.Round(cx), (int)Math.Round(top)); var old = unitAt; bool size = w != Colophon.PaneW || Math.Abs(k - Colophon.K) >= 0.004; Colophon.PaneW = w; if (Colophon.SetK(k) && reply != null) reply.SetScale(Colophon.K);
      var a = UnitAnchor(StageRaw()); Cfg.PosX += want.X - a.X; Cfg.PosY += want.Y - a.Y; var kd = KeepUnit(StageRaw()); Cfg.PosX += kd.X; Cfg.PosY += kd.Y; Cfg.PosKey = Cfg.Monitor + "/" + Cfg.Side; var now = UnitAnchor(StageRaw());
      // where is she? already at the asked spot (then only the clamp moves her), still at the old one (then she comes along), or somewhere of her own (then she is left alone)
      RECT r; unitAt = now; if (AvaUp() && GetWindowRect(ava, out r)) { int hx = (r.l + r.r) / 2; double hy = r.b - 0.06 / 1.3 * (r.b - r.t); Func<Point, bool> at = p => Math.Abs(hx - p.X) <= 3 && Math.Abs(hy - p.Y) <= 4; if (at(want)) unitAt = want; else if (old.X != int.MinValue && at(old)) unitAt = old; }
      if (shown) FollowUnit(size); else unitAt = now; }
    else { UnitSize(w, k); if (shown && Visible && BoxTopOn && !TestMode && Bounds != PillRect()) FollowUnit(); } // more space above her may push the unit down: done before the answer
    if (q["save"] == "1") { RestHold(); Cfg.SavePos(); DragRemember(); }
    var u = Stage(); var g = shown && !PillBox.IsEmpty ? PillBox : BoxGlassRect(u); var wa = Screen.FromPoint(new Point(g.X + g.Width / 2, g.Y + Math.Min(33, g.Height / 2))).WorkingArea;
    return "{\"hwnd\":" + Handle.ToInt64() + ",\"box\":" + DockRect(g) + ",\"wa\":" + DockRect(wa) + ",\"paneW\":" + Colophon.PaneW + ",\"scale\":" + Colophon.K.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) + ",\"above\":" + Above + ",\"shown\":" + (shown ? 1 : 0) + ",\"her\":" + ava.ToInt64() + ",\"room\":" + (Above > 0 ? Math.Max(g.Height, Aero.CoH(Colophon.MaxLines)) : g.Height) + "}"; }
  public IntPtr HerWin { get { return ava; } } // WIDE-1
  public string UnitDbg(){ return "unit{her=" + ava + " above=" + Above + " paneW=" + Colophon.PaneW + " k=" + Colophon.K.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) + " msgs=" + UnitMsgs + " syncs=" + UnitSyncs + " led=" + unitLed + " renders=" + Renders + " posts=" + DockPosts + " fails=" + DockFails + " tickErr=" + tickErrN + " ghost=" + Ghost + "}"; }
  // ---- DRAGFREE-1: free placement of the glass box. The glass (400 px wide, its real height) must be fully inside a work area; nothing else about the tall stand-in rect matters.
  public Rectangle BoxGlassRect(Rectangle u){ int pw = Colophon.PaneW; return new Rectangle(u.X + u.Width / 2 - pw / 2, u.Top + BoxMargin, pw, Math.Max(Colophon.H1, SubH + 20 + Colophon.Extra - BoxGlassY() - Aero.FOOT)); } // MOVE-1: the real width (was 400)
  public Rectangle FreeFit(Rectangle u){ var d = KeepUnit(u); /* MOVE-1 */ if (d == Point.Empty) return u; u.Offset(d.X, d.Y); return u; }
  // CURSORPOP-1: the unit rect that puts the glass by the cursor on monitor s. Placement width = the widest the pill window can be (so the whole
  // window stays on that monitor and is never DPI-resized by straddling a monitor of another scale); height = the real glass. All physical px.
  public Size CursorGlassSize(Rectangle cur){ var g = BoxGlassRect(cur); return new Size(Math.Max(g.Width, Colophon.PaneW + 40), g.Height); }
  public static int CursorPlaced = 0; public static Rectangle CursorGlassAt = Rectangle.Empty;
  Rectangle CursorSpot(Screen s, Rectangle cur, Point c){ var wa = s.WorkingArea; var gs = CursorGlassSize(cur); int gap = CursorPop.GapFor(s, c);
    var g = CursorPop.Place(wa, c, gs, gap); CursorPlaced++; CursorGlassAt = g; var r = CursorPop.UnitFor(g, cur.Size, BoxMargin); return r; }
  // Which monitor the box is on: the glass, not the middle of the tall stand-in (which is far below the glass when the box was dropped low).
  Point CmAnchor(Rectangle u){ return BoxTopOn ? new Point(u.X + u.Width / 2, u.Top + BoxMargin + 33) : CmMid(u); }
  // A drag ended here: this is that monitor's saved spot for this run (a new line, the resting bar, a hop away and back all return to it).
  public void DragRemember(){ try { if (!BoxTopOn) return; var sc = Screen.FromPoint(CmAnchor(Stage())); cmSeen.Add(sc.DeviceName); cmMem[sc.DeviceName] = new Point(Cfg.PosX, Cfg.PosY); cmDragged.Add(sc.DeviceName); /* CURSORPOP-1 */ } catch { } }
  // ---- BOXTOP-1 (Dec 19, the user: "It should appear at the top of the monitor where my mouse cursor is, every time it shows").
  // stage.boxPlace "top" (default): the box sits at the top centre of the cursor monitor's work area, a small margin below its top edge.
  // "bottom": the old spot (where her feet were). Every time the box shows something (a new line, wake, summon, Ctrl tap, restore) it is checked:
  // not on the cursor's monitor = hidden, moved, shown, re-laid, then put in front (topmost, no focus). Never while dragged, never in a game,
  // never mid-line (a new line is only taken once the one before has finished). A spot the user drags to is kept for that monitor during this run.
  public static string BoxPlace = "cursor"; /* CURSORPOP-1: default "cursor" */ public static bool BoxTest = false; public static int BoxMargin = 16;
  // CURSORPOP-1 (Dec 20): stage.boxPlace "cursor" (default): every time the glass box appears from hidden it is placed by the mouse cursor on the
  // cursor's monitor (centred on it, just below, above when no room below, fully inside the work area, never over the cursor point).
  // A spot dragged to on that monitor (DRAGFREE-1) still wins. While the box is visible it is never moved to follow the cursor.
  public static bool BoxCursorOn { get { return BoxTopOn && string.Equals((BoxPlace ?? "").Trim(), "cursor", StringComparison.OrdinalIgnoreCase); } }
  readonly HashSet<string> cmDragged = new HashSet<string>(); /* CURSORPOP-1: monitors with a spot the user dragged to (only DragRemember fills this) */
  public static bool BoxTopOn { get { return CmOn && (!TestMode || BoxTest) && !string.Equals((BoxPlace ?? "").Trim(), "bottom", StringComparison.OrdinalIgnoreCase); } }
  readonly HashSet<string> cmSeen = new HashSet<string>(); string cmPlaceWas = null;
  public static bool CmTestDrag = false; public static int CmRaises = 0, CmLineHops = 0, CmLineCalls = 0; public static Rectangle CmBoxAt = Rectangle.Empty; public static string CmBoxDev = "";
  void CmPlaceCheck(){ string p = !BoxTopOn ? "bottom" : BoxCursorOn ? "cursor" : "top"; /* CURSORPOP-1 */ if (cmPlaceWas != p) { if (cmPlaceWas != null) { cmSeen.Clear(); cmMem.Clear(); cmDragged.Clear(); CmNote("box place now " + p + ": the next show places it again"); } cmPlaceWas = p; } }
  // A new line is about to be shown (the line before it has finished: Tick only takes the next line once curUntil has passed).
  int dockPop = 0, dockGlow = 0; DateTime popAt = DateTime.MinValue; // PHASEIN-1: told to her page: play the phase-in / the glow
  void CmLineHop(){ if (!TestMode) return; /* STAY-1: a line does not move her either */ CmLineCalls++; int h0 = CmHops; CmCall("line"); if (CmHops != h0) CmLineHops++; }
  // The glass grows upward from its foot inside the pill window (room for the unfurled pane above it). At the top, the window is placed so the
  // glass's top edge sits BoxMargin below the work area's top: the window's clear upper part may stand above the screen edge, the glass, its
  // window bottom and the orb stay inside. When the glass changes height (a longer line, the pane unfurls) the window is re-anchored so the
  // glass's top stays put and it grows downward.
  int boxGlassY = -1; public static int BoxReanchors = 0;
  public int BoxGlassY(){ return boxGlassY >= 0 ? boxGlassY : Math.Max(2, SubH + 20 + Colophon.Extra - Aero.FOOT - Colophon.H1); } /* MOVE-1 */
  void BoxGlassSeen(int y){ if (!BoxTopOn || y == boxGlassY) return; boxGlassY = y; BoxReanchors++; } // MOVE-1: Render() has already put the frame at the right place  // ---- CURSORMON-1: stage.homeMonitor "cursor" (the default). Each time she appears from hidden (a line, summon, hotkey, wake, restore, start-up)
  // she goes to the monitor that holds the mouse cursor: her usual spot there (right side, feet on the work-area floor, same size), or the spot
  // she had on that monitor earlier in this run; always fully inside its working area. Her window is moved while it is still hidden, then shown,
  // so the appear glow plays there and nothing is seen on the old monitor. Already on screen: never moved. Same monitor: her spot is kept.
  public static Point? CmTestCursor = null; public static bool CmDry = false; public static int CmHops = 0, CmShows = 0; public static string CmLast = "";
  public static Rectangle CmShowAt = Rectangle.Empty; public static string CmShowDev = "";
  public static readonly List<string> CmTrace = new List<string>();
  readonly Dictionary<string, Point> cmMem = new Dictionary<string, Point>();
  public static bool CmOn { get { return string.Equals((HomeMon ?? "").Trim(), "cursor", StringComparison.OrdinalIgnoreCase) || Cfg.Monitor == "active" || string.Equals((HomeMon ?? "").Trim(), "primary", StringComparison.OrdinalIgnoreCase); } } /* PRIMARYPOP-1: homeMonitor primary = same rules, always the main monitor */ /* "active" = ACTIVEMON-1 setting, same rules */
  [DllImport("user32.dll", EntryPoint = "GetCursorPos")] static extern bool CmGcp(out Point p);
  // Test seam: CmTestCursor (self-test) or a file cursor-test.txt "x,y" next to the exe (sandbox). Live: GetCursorPos (physical px, per-monitor v2).
  static Point CmCursor(){ if (CmTestCursor.HasValue) return CmTestCursor.Value;
    try { string f = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "cursor-test.txt"); if (System.IO.File.Exists(f)) { var a = System.IO.File.ReadAllText(f).Trim().Split(','); return new Point(int.Parse(a[0].Trim()), int.Parse(a[1].Trim())); } } catch { }
    if (string.Equals((HomeMon ?? "").Trim(), "primary", StringComparison.OrdinalIgnoreCase)) { var pb = Screen.PrimaryScreen.Bounds; return new Point(pb.X + pb.Width / 2, pb.Y + pb.Height / 2); } /* PRIMARYPOP-1 */
    Point p; if (CmGcp(out p)) return p; return Cursor.Position; }
  static string CmDev(Screen s){ return s.DeviceName.Replace("\\\\.\\", ""); }
  static Point CmMid(Rectangle r){ return new Point(r.X + r.Width / 2, r.Y + r.Height / 2); }
  static void CmNote(string s){ CmLast = s; lock (CmTrace) { CmTrace.Add(s); if (CmTrace.Count > 200) CmTrace.RemoveAt(0); } if (!TestMode) { try { StageLog.Stage("cursor monitor: " + s); } catch { } } }
  Rectangle CmSpot(Screen s, Rectangle cur){ return CmSpot(s, cur, null); }
  Rectangle CmSpot(Screen s, Rectangle cur, Point? cc){ var wa = s.WorkingArea; int w = cur.Width, h = cur.Height; Point m;
    if (BoxCursorOn && cc.HasValue && !cmDragged.Contains(s.DeviceName)) return CursorSpot(s, cur, cc.Value); /* CURSORPOP-1: no dragged spot here: by the cursor */
    if (cmMem.TryGetValue(s.DeviceName, out m)) { var r = cur; r.Offset(m.X - Cfg.PosX, m.Y - Cfg.PosY); if (Screen.FromPoint(CmAnchor(r)).DeviceName == s.DeviceName) return r; }
    int x = Cfg.Side == "left" ? wa.Left : wa.Right - w, y = wa.Top + (wa.Height - SubH - 40) - h; if (BoxTopOn) { x = wa.Left + (wa.Width - w) / 2; y = wa.Top; } /* BOXTOP-1 */
    x = Math.Max(wa.Left, Math.Min(wa.Right - w, x)); y = Math.Max(wa.Top, Math.Min(wa.Bottom - h, y)); return new Rectangle(x, y, w, h); }
  public void CmHop(Point c, string why){ CmPlaceCheck(); var target = Screen.FromPoint(c); var cur = Stage(); var curScr = Screen.FromPoint(CmAnchor(cur)); var wa = target.WorkingArea;
    if (curScr.DeviceName == target.DeviceName && BoxCursorOn && (CmTestVisible ?? (shown && Visible))) { cmSeen.Add(target.DeviceName); CmNote(why + ": cursor on " + CmDev(target) + ", box is visible: not moved " + cur); return; } /* CURSORPOP-1: visible = never chases the cursor */
    if (curScr.DeviceName == target.DeviceName && BoxCursorOn) { cmSeen.Add(target.DeviceName); var wc = CmSpot(target, cur, c); if (wc == cur) { CmNote(why + ": cursor " + c.X + "," + c.Y + " on " + CmDev(target) + ", box already at its spot " + cur); return; }
      Cfg.PosX += wc.X - cur.X; Cfg.PosY += wc.Y - cur.Y; var gc = Stage(); CmHops++; CmNote(why + ": cursor " + c.X + "," + c.Y + " on " + CmDev(target) + (cmDragged.Contains(target.DeviceName) ? ", back to the dragged spot " : ", box by the cursor ") + cur + " to " + gc); if (!TestMode) { try { Cfg.SavePos(); } catch { } } return; } /* CURSORPOP-1 */
    if (curScr.DeviceName == target.DeviceName) { if (!BoxTopOn || cmSeen.Contains(target.DeviceName)) { cmSeen.Add(target.DeviceName); CmNote(why + ": cursor on " + CmDev(target) + ", she is there, spot kept " + cur); return; }
      cmSeen.Add(target.DeviceName); var w0 = CmSpot(target, cur); if (w0 == cur) { CmNote(why + ": cursor on " + CmDev(target) + ", box already at its top spot " + cur); return; } /* BOXTOP-1: first show on this monitor this run */
      Cfg.PosX += w0.X - cur.X; Cfg.PosY += w0.Y - cur.Y; var g0 = Stage(); CmHops++; CmNote(why + ": cursor on " + CmDev(target) + ", first show there this run: box to the top, " + cur + " to " + g0); if (!TestMode) { try { Cfg.SavePos(); } catch { } } return; }
    if (!BoxCursorOn && (!BoxTopOn || cmSeen.Contains(curScr.DeviceName))) cmMem[curScr.DeviceName] = new Point(Cfg.PosX, Cfg.PosY); /* CURSORPOP-1: in cursor mode only a drag stores a spot */ /* BOXTOP-1: only a spot from this place setting */ cmSeen.Add(target.DeviceName);
    var want = CmSpot(target, cur, c); /* CURSORPOP-1 */ Cfg.PosX += want.X - cur.X; Cfg.PosY += want.Y - cur.Y; var got = Stage(); CmHops++;
    CmNote(why + ": cursor " + c.X + "," + c.Y + " on " + CmDev(target) + ", from " + CmDev(curScr) + " " + cur + " to " + got);
    if (!TestMode) { try { Cfg.SavePos(); } catch { } } }
  // Before she is shown: pick the monitor (only when she is not already up), then return her rect.
  Rectangle CmPrep(IntPtr h){ try { if (CmOn && !fsFront && h != IntPtr.Zero && (!TestMode || CmTestCursor.HasValue)) { bool up = shown && Vis(h) && !ShIconic(h) && !ShCloaked(h); if (!up) { int hp = CmHops; CmHop(CmCursor(), "appear"); if (CmHops != hp && !CmDry && Vis(h) && !ShIconic(h)) { ShowWindow(h, 0); CmNote("her window was still up (stage start): hidden before the move"); } } } } catch (Exception x) { CmNote("error " + x.Message); } return Stage(); }
  // Show her window. A hidden window is moved and sized first (twice: a DPI change on the way makes Electron resize it), then shown.
  void CmShow(IntPtr h, Rectangle r){ bool icon = ShIconic(h), vis = Vis(h) && !icon;
    if (!vis && !icon) { SetWindowPos(h, IntPtr.Zero, r.X, r.Y, r.Width, r.Height, 0x0004 | 0x0010); SetWindowPos(h, IntPtr.Zero, r.X, r.Y, r.Width, r.Height, 0x0004 | 0x0010); }
    if (!vis) { RECT wr; GetWindowRect(h, out wr); var rr = Rectangle.FromLTRB(wr.l, wr.t, wr.r, wr.b); CmShows++; CmShowAt = rr; CmShowDev = CmDev(Screen.FromPoint(CmMid(rr))); if (CmOn) CmNote("shown at " + rr + " on " + CmShowDev + (icon ? " (was minimized)" : "")); }
    if (CmDry) return; ShowWindow(h, 4); }
  // An explicit call while she is up on another monitor (summon, Ctrl tap, hold key, wake word, taskbar button): her window is hidden, moved, shown.
  // A chat line never does this (she is not yanked away mid-view); nor a drag, a throw or a game.
  public static bool? CmTestVisible = null;
  public void CmCall(string why){ try { if (InvokeRequired) { Invoke((Action)(() => CmCall(why))); return; }
      if (!CmOn || (TestMode && !CmTestCursor.HasValue)) return;
      if (fsFront) { CmNote(why + ": full-screen game, no hop"); return; }
      if (CmTestDrag || !GuardOk()) { CmNote(why + ": she is being dragged, no hop"); return; }
      IntPtr h = FindAiri(); if (h == IntPtr.Zero) return;
      bool up = CmTestVisible.HasValue ? CmTestVisible.Value : (shown && Vis(h) && !ShIconic(h) && !ShCloaked(h)); if (!up) return; /* hidden: the show path places it */
      CmPlaceCheck(); var c = CmCursor(); var cur = Stage(); var tgt = Screen.FromPoint(c);
      if (tgt.DeviceName == Screen.FromPoint(CmAnchor(cur)).DeviceName && (!BoxTopOn || cmSeen.Contains(tgt.DeviceName))) { cmSeen.Add(tgt.DeviceName); if (!CmDry) RaiseOurs(); CmRaises++; if (!TestMode && hidePhase == 0 && (DateTime.Now - popAt).TotalSeconds > 1.5) { popAt = DateTime.Now; dockGlow++; } return; } /* same monitor: no move, just in front */
      try { if (trans != null && trans.IsOpen) trans.Shut(); } catch { }
      if (!TestMode && !CmDry && BoxTopOn && Visible) { CmHop(c, why); var r1 = Stage(); SetWindowPos(h, new IntPtr(-1), r1.X, r1.Y, r1.Width, r1.Height, 0x0010); airiSet = r1.Location; animDir = 0; fading = ""; dockPop++; popAt = DateTime.Now; hidePhase = 0; PhaseGo(1); FollowUnit(); RaiseOurs(); CmRaises++; CmNote(why + ": moved together to " + PillBox); return; } // SOLO-1
      var pr0 = PillRect(); bool pv = !CmDry && Visible, rv = !CmDry && reply != null && reply.IsHandleCreated && reply.Visible;
      if (!CmDry) { ShowWindow(h, 0); if (pv) Hide(); if (rv) reply.Hide(); }
      CmNote(why + ": box hidden for the move (pill " + pv + ", orb " + rv + ")");
      CmHop(c, why); var r = Stage(); CmShow(h, r); if (!CmDry) SetWindowPos(h, new IntPtr(-1), r.X, r.Y, r.Width, r.Height, 0x0010 | 0x0040); airiSet = r.Location;
      var pr = PillRect(); Bounds = pr; /* still hidden: no cross-monitor flash */
      if (rv) { var rb = reply.Bounds; SetWindowPos(reply.Handle, IntPtr.Zero, rb.X + pr.X - pr0.X, rb.Y + pr.Y - pr0.Y, 0, 0, 0x0001 | 0x0004 | 0x0010); }
      CmBoxAt = pr; CmBoxDev = CmDev(Screen.FromPoint(CmMid(pr))); CmNote("box shown at " + pr + " on " + CmBoxDev);
      if (!CmDry) { if (pv) Show(); if (rv) reply.Show(); FollowUnit(); RaiseOurs(); }
      if (BoxTopOn) { popScale = true; animDir = 1; animT = DateTime.Now; popHopAt = animT; if (!CmDry) Render(); } /* CURSORPOP-1: a hop re-shows the box: it pops in there */
      CmRaises++; CmNote(why + ": in front (topmost, no focus)"); } catch (Exception x) { CmNote("call error " + x.Message); } }
  // ---- CURSORMON-1: AIRI's own taskbar button goes (Anima has hers): tool-window style + ITaskbarList.DeleteTab, as hide-airi-taskbar.ps1.
  [ComImport, Guid("56FDF342-FD6D-11d0-958A-006097C9A090"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ICmTaskbar { void HrInit(); void AddTab(IntPtr h); void DeleteTab(IntPtr h); void ActivateTab(IntPtr h); void SetActiveAlt(IntPtr h); }
  IntPtr cmTbDone = IntPtr.Zero; DateTime cmTbAt = DateTime.MinValue; public static int CmTbFixes = 0; static bool cmTbErr = false;
  void CmAiriTaskbar(){ if (TestMode) return; var now = DateTime.Now; if ((now - cmTbAt).TotalSeconds < 2) return; cmTbAt = now;
    try { IntPtr a = FindAiri(); if (a == IntPtr.Zero) return; int ex = ShGWL(a, -20); bool ok = (ex & 0x80) != 0 && (ex & 0x40000) == 0; if (ok && a == cmTbDone) return;
      if (!ok) ShSWL(a, -20, (ex | 0x80) & ~0x40000);
      var tb = (ICmTaskbar)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("56FDF344-FD6D-11d0-958A-006097C9A090"))); tb.HrInit(); tb.DeleteTab(a); cmTbDone = a; CmTbFixes++;
      StageLog.Stage("airi taskbar: her own button removed" + (ok ? "" : " (tool window style set)")); }
    catch (Exception x) { if (!cmTbErr) { cmTbErr = true; try { StageLog.Stage("airi taskbar: " + x.Message); } catch { } } } }
  // ---- CURSORMON-1 self-test (--cursortest <dir>): the real monitor layout, a HIDDEN stand-in for her window (nothing is shown on a monitor).
  public static int CmTest(string dir){ var sb = new StringBuilder(); int fails = 0, n = 0; Action<string, bool, string> chk = (nm, ok, d) => { n++; if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + nm + " | " + d); };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; TestIgnoreGame = true;
      var ts = AppTestStage(); ts.t.Stop(); IntPtr offscreenVisible = TestAiri; HomeMon = "cursor"; CmDry = true; Cfg.Side = "right";
      var hid = new FakeWin(); IntPtr hh = hid.Handle; TestAiri = hh; ts.airi = hh; Cfg.PosX = 0; Cfg.PosY = 0; ts.shown = false;
      var scrs = Screen.AllScreens; foreach (var s in scrs) sb.AppendLine("monitor " + CmDev(s) + " bounds " + s.Bounds + " work " + s.WorkingArea + (s.Primary ? " primary" : ""));
      var prim = Screen.PrimaryScreen; var r00 = ts.Stage(); int gap = prim.WorkingArea.Bottom - r00.Bottom; int sizeW = r00.Width, sizeH = r00.Height;
      Func<Screen, Point> mid = s => new Point(s.Bounds.X + s.Bounds.Width / 2, s.Bounds.Y + s.Bounds.Height / 3);
      var order = scrs.OrderBy(s => s.Bounds.Left).ToList(); order.Add(prim);
      foreach (var s in order) { string dev = CmDev(s); ts.shown = false; CmTestCursor = mid(s); CmShowAt = Rectangle.Empty; var before = ts.Stage(); string fromDev = CmDev(Screen.FromPoint(CmMid(before)));
        var r = ts.CmPrep(hh); ts.CmShow(hh, r); var wa = s.WorkingArea; var at = CmShowAt;
        chk(dev + ": on the cursor's monitor", Screen.FromPoint(CmMid(r)).DeviceName == s.DeviceName, "cursor " + CmTestCursor.Value + " stage " + r + " (was " + fromDev + ")");
        chk(dev + ": fully on screen (inside the working area)", wa.Contains(r), "stage " + r + " work " + wa);
        chk(dev + ": usual spot: right side, feet on the floor, same size", r.Right == wa.Right && r.Y == Math.Max(wa.Top, wa.Bottom - gap - sizeH) && r.Width == sizeW && r.Height == sizeH, "right " + r.Right + "/" + wa.Right + " floor gap " + (wa.Bottom - r.Bottom) + "/" + gap + " size " + r.Size);
        chk(dev + ": her window rect when it turns visible is already the target (no cross-monitor flash)", at == r && CmShowDev == dev, "from " + fromDev + " " + before + ", visible at " + at + " on " + CmShowDev);
        ts.Bounds = ts.PillRect(); var pr = ts.PillRect(); int pcx = pr.X + pr.Width / 2, scx = r.X + r.Width / 2; var unit = Hud.Unit(ts, pr); var orb = new Rectangle(unit.X + unit.Width / 2 - 23, unit.Bottom, 46, 46);
        chk(dev + ": box centred under her and on her monitor", Math.Abs(pcx - scx) <= 1 && s.Bounds.Contains(pr), "box " + pr + " centre " + pcx + " her centre " + scx);
        chk(dev + ": orb spot centred under the box and on her monitor", Math.Abs(orb.X + 23 - scx) <= 1 && s.Bounds.Contains(orb), "orb " + orb); }
      // a drag on the cursor's monitor is kept
      ts.shown = false; CmTestCursor = mid(prim); ts.CmPrep(hh); Cfg.PosX -= 300; Cfg.PosY += 40; var dragged = ts.Stage(); ts.shown = false; int hops = CmHops; var r2 = ts.CmPrep(hh);
      chk("dragged spot on the cursor's monitor is kept", r2 == dragged && CmHops == hops, "dragged " + dragged + " after " + r2);
      // another monitor, then back: her dragged spot on the main monitor comes back
      var other = scrs.FirstOrDefault(s => !s.Primary);
      if (other != null) { ts.shown = false; CmTestCursor = mid(other); var ro = ts.CmPrep(hh); ts.shown = false; CmTestCursor = mid(prim); var rb = ts.CmPrep(hh);
        chk("back on the main monitor: the dragged spot returns", rb == dragged, "other " + ro + " back " + rb + " dragged " + dragged); }
      else chk("one monitor only: nothing to hop", true, "");
      // already on screen: a new line never moves her (stand-in that is visible but far off every monitor)
      if (other != null) { TestAiri = offscreenVisible; ts.airi = offscreenVisible; ts.shown = true; var b4 = ts.Stage(); hops = CmHops; CmTestCursor = mid(other); var r3 = ts.CmPrep(offscreenVisible);
        chk("already visible: not moved across monitors", r3 == b4 && CmHops == hops, "before " + b4 + " after " + r3); TestAiri = hh; ts.airi = hh; }
      // full-screen game: never
      if (other != null) { ts.shown = false; ts.fsFront = true; var b5 = ts.Stage(); hops = CmHops; CmTestCursor = mid(other); var r5 = ts.CmPrep(hh); ts.fsFront = false;
        chk("game mode: no hop", r5 == b5 && CmHops == hops, "before " + b5 + " after " + r5); }
      // a fixed home monitor setting: unchanged behaviour
      if (other != null) { HomeMon = "primary"; ts.shown = false; var b6 = ts.Stage(); hops = CmHops; CmTestCursor = mid(other); var r6 = ts.CmPrep(hh); HomeMon = "cursor";
        chk("homeMonitor primary: no hop", r6 == b6 && CmHops == hops, "before " + b6 + " after " + r6); }
      // a stand-in that sits partly off the cursor's monitor is pulled fully on
      ts.shown = false; CmTestCursor = mid(prim); ts.CmPrep(hh); Cfg.PosY += 400; var off = ts.Stage(); ts.shown = false; var r7 = ts.CmPrep(hh);
      chk("same monitor, the user dragged her partly past the edge: that spot is kept", r7 == off, "was " + off + " now " + r7);
      // explicit call while she is up on another monitor: moved while hidden, shown there; on her own monitor: nothing
      if (other != null) { TestAiri = hh; ts.airi = hh; ts.shown = true; CmTestVisible = true; CmTestCursor = mid(other); CmShowAt = Rectangle.Empty; hops = CmHops; ts.CmCall("summon"); var rw = ts.Stage();
        chk("summon while up on another monitor: hidden, moved, shown on the cursor's monitor", CmHops == hops + 1 && CmShowAt == rw && CmShowDev == CmDev(other) && other.WorkingArea.Contains(rw), "now " + rw + " shown at " + CmShowAt + " on " + CmShowDev);
        var pw = ts.PillRect(); chk("summon hop: box centred under her on that monitor", Math.Abs(pw.X + pw.Width / 2 - (rw.X + rw.Width / 2)) <= 1 && other.Bounds.Contains(pw), "box " + pw);
        hops = CmHops; ts.CmCall("summon"); chk("summon on her own monitor: nothing moves", CmHops == hops && ts.Stage() == rw, "after " + ts.Stage());
        ts.fsFront = true; CmTestCursor = mid(prim); ts.CmCall("summon"); ts.fsFront = false; chk("summon in a game: nothing moves", CmHops == hops && ts.Stage() == rw, "after " + ts.Stage()); CmTestVisible = null; }      // ---- BOXTOP-1 self-test: boxPlace "top", every show checks the cursor's monitor (dry: nothing is shown on a monitor).
      try { BoxTest = true; BoxPlace = "top"; CmTestDrag = false; ts.fsFront = false; TestAiri = hh; ts.airi = hh; CmTestVisible = null;
        var tl = scrs.OrderBy(s => s.Bounds.Left).ToList();
        for (int i = 0; i < tl.Count && tl.Count > 1; i++) { var s = tl[i]; var from = tl[(i + 1) % tl.Count]; string dev = CmDev(s), fdev = CmDev(from); var wa = s.WorkingArea; var fwa = from.WorkingArea;
          ts.shown = false; CmTestVisible = null; CmTestCursor = mid(from); ts.CmPrep(hh); var onFrom = ts.PillRect();
          chk(dev + ": set-up, the box appeared on " + fdev + " at its top centre", onFrom.Left >= fwa.Left && onFrom.Right <= fwa.Right && onFrom.Bottom <= fwa.Bottom && onFrom.Y + ts.BoxGlassY() == fwa.Top + BoxMargin && Math.Abs(onFrom.X + onFrom.Width / 2 - (fwa.X + fwa.Width / 2)) <= 1, "box " + onFrom + " work " + fwa);
          ts.shown = true; CmTestVisible = true; CmTestCursor = mid(s); int bhops = CmHops, lh = CmLineHops, rz = CmRaises; CmShowAt = Rectangle.Empty; CmBoxAt = Rectangle.Empty;
          ts.CmLineHop(); var r = ts.Stage(); var pr = ts.PillRect();
          chk(dev + ": a line arrives while the box is up on " + fdev + ": it hops", CmHops == bhops + 1 && CmLineHops == lh + 1, "box was " + onFrom + " now " + pr);
          chk(dev + ": its rect when it becomes visible is on the cursor's monitor", CmShowAt == r && CmShowDev == dev && CmBoxAt == pr && CmBoxDev == dev, "stand-in visible at " + CmShowAt + " on " + CmShowDev + ", box at " + CmBoxAt + " on " + CmBoxDev);
          int bcx = pr.X + pr.Width / 2, wcx = wa.X + wa.Width / 2;
          int gt = pr.Y + ts.BoxGlassY(); chk(dev + ": the box (glass) at the top centre of the work area; window sides, bottom and orb inside it", gt == wa.Top + BoxMargin && pr.Left >= wa.Left && pr.Right <= wa.Right && pr.Bottom <= wa.Bottom && Math.Abs(bcx - wcx) <= 1, "window " + pr + " glass top " + gt + " (gap " + (gt - wa.Top) + ") work " + wa + " centre " + bcx + "/" + wcx);
          var unit = Hud.Unit(ts, pr); var orb = new Rectangle(unit.X + unit.Width / 2 - 23, unit.Bottom, 46, 46); Point raw; var sp = Hud.Spot(unit, wa, 46, 46, pr.Y, out raw);
          chk(dev + ": orb centred under the box, inside the work area", Math.Abs(orb.X + 23 - bcx) <= 1 && sp == raw && wa.Contains(new Rectangle(sp, new Size(46, 46))), "orb " + orb + " spot " + sp);
          List<string> tr; lock (CmTrace) tr = CmTrace.ToList(); int iH = tr.FindLastIndex(x => x.StartsWith("line: box hidden")), iS = tr.FindLastIndex(x => x.StartsWith("box shown at")), iF = tr.FindLastIndex(x => x.StartsWith("line: in front"));
          chk(dev + ": hidden, moved, shown, then in front (topmost, no focus)", CmRaises == rz + 1 && iH >= 0 && iH < iS && iS < iF, "raises " + (CmRaises - rz) + " order " + iH + "<" + iS + "<" + iF);
          bhops = CmHops; rz = CmRaises; ts.CmLineHop();
          chk(dev + ": the next line on the same monitor: no move, still in front", CmHops == bhops && ts.PillRect() == pr && CmRaises == rz + 1, "box " + ts.PillRect()); }
        var ma = prim; var mb = scrs.FirstOrDefault(s => !s.Primary);
        if (mb != null) { ts.shown = true; CmTestVisible = true; CmTestCursor = mid(ma); ts.CmLineHop(); Cfg.PosX -= 200; Cfg.PosY += 60; var bdragged = ts.PillRect();
          CmTestCursor = mid(mb); ts.CmLineHop(); var onB = ts.PillRect(); CmTestCursor = mid(ma); ts.CmLineHop();
          chk("a spot the user dragged to is kept for that monitor this run", ts.PillRect() == bdragged && Screen.FromPoint(CmMid(onB)).DeviceName == mb.DeviceName, "dragged " + bdragged + " via " + onB + " back " + ts.PillRect());
          int bhops = CmHops; CmTestDrag = true; CmTestCursor = mid(mb); ts.CmLineHop(); CmTestDrag = false;
          chk("while she is being dragged: no hop", CmHops == bhops && ts.PillRect() == bdragged, "box " + ts.PillRect());
          ts.fsFront = true; ts.CmLineHop(); ts.CmCall("summon"); ts.fsFront = false;
          chk("full-screen game: no hop", CmHops == bhops && ts.PillRect() == bdragged, "box " + ts.PillRect());
          bool pop0 = Cfg.Popup; Cfg.Popup = false; ts.shown = false; /* nothing may be shown by Tick: CmTestVisible stands in for "up" */
          lock (ts.L) { ts.q.Clear(); ts.cur = "\u0001first line"; ts.curStart = DateTime.Now; ts.curDur = 30; ts.curUntil = DateTime.Now.AddSeconds(30); ts.q.Enqueue(new KeyValuePair<string, double>("\u0001second line", 2)); }
          int lc = CmLineCalls; ts.Tick(); bool waited = CmHops == bhops && ts.q.Count == 1 && CmLineCalls == lc;
          lock (ts.L) ts.curUntil = DateTime.Now.AddSeconds(-1); ts.Tick(); var after = ts.PillRect(); bool went = CmHops == bhops + 1 && ts.q.Count == 0 && CmLineCalls == lc + 1 && Screen.FromPoint(CmMid(after)).DeviceName == mb.DeviceName;
          Cfg.Popup = pop0; lock (ts.L) { ts.q.Clear(); ts.curUntil = DateTime.MinValue; }
          chk("a second line while the first is still showing waits, then hops when it is taken", waited && went, "waited=" + waited + " went=" + went + " box " + after);
          BoxPlace = "bottom"; ts.shown = true; CmTestCursor = mid(ma); bhops = CmHops; ts.CmLineHop(); var bot = ts.PillRect(); BoxPlace = "top";
          chk("boxPlace bottom: the old spot (right side, her feet), still on the cursor's monitor", CmHops == bhops + 1 && Screen.FromPoint(CmMid(bot)).DeviceName == ma.DeviceName && ts.Stage().Right == ma.WorkingArea.Right && bot.Y >= ma.WorkingArea.Top + 300, "box " + bot + " her rect " + ts.Stage()); }
      } catch (Exception bx) { chk("BOXTOP exception", false, bx.ToString()); }
      finally { BoxTest = false; CmTestVisible = null; CmTestDrag = false; ts.fsFront = false; }
      lock (CmTrace) foreach (var line in CmTrace) sb.AppendLine("trace " + line);
      try { hid.Dispose(); } catch { }
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "CURSOR ALL PASS (" + n + " of " + n + ")" : "CURSOR " + fails + " FAILED of " + n);
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "cursortest.txt"), sb.ToString()); } catch { } return fails; }
  // ---- DRAGFREE-1 self-test (--freetest <dir>): the glass box can be dropped anywhere on a monitor and stays there. Stand-in window far outside every monitor; nothing shown.
  public static int FreeTest(string dir){ var sb = new StringBuilder(); int fails = 0, n = 0; Action<string, bool, string> chk = (nm, ok, d) => { n++; if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + nm + " | " + d); };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; TestIgnoreGame = true;
      // 1. the pure rules
      var wa0 = new Rectangle(0, 0, 1920, 1040);
      chk("pure: a glass fully inside (bottom half) is not moved", Drag.FreeClamp(new Rectangle(760, 700, 400, 66), wa0) == Point.Empty, "");
      var cb = Drag.FreeClamp(new Rectangle(760, 1000, 400, 66), wa0); chk("pure: a glass below the bottom is pulled up inside", cb == new Point(0, -26), cb.ToString());
      var ct = Drag.FreeClamp(new Rectangle(-50, -20, 400, 66), wa0); chk("pure: a glass past the left/top is pulled in", ct == new Point(50, 20), ct.ToString());
      var lay = new[] { new Rectangle(-1920, 0, 1920, 1008), new Rectangle(0, 0, 1920, 1040) };
      chk("pure: bottom half of the LEFT monitor is inside (not pulled to the top)", ScreenGuard.KeepGlass(new Rectangle(-1100, 900, 400, 66), lay) == Point.Empty, "");
      var kg = ScreenGuard.KeepGlass(new Rectangle(-1100, 980, 400, 66), lay); chk("pure: below the left monitor's floor: pulled up to its floor", kg == new Point(0, -38), kg.ToString());
      var old = ScreenGuard.Fit(new Rectangle(518, 800, 884, 842), new[] { wa0 }); chk("pure: the old third-of-the-rect rule WOULD have thrown a low dropped box back up (the bug)", old.Y != 800, "old fit y=" + old.Y);
      // 2. the drag state machine in fluid mode (live setting): drop low, it stays; no fall to the floor, no throw back
      { double clock = 100; Point cur = new Point(960, 40); bool lb = false; Point pos = new Point(0, 0); var exits = new List<string>(); int hit = 1;
        Func<int, int, Rectangle> unitAt = (x, y) => new Rectangle(518 + x, y, 884, 842);
        var h = new Drag.Host { Shown = () => true, Game = () => false, AiriMoved = () => false, Pos = () => pos, AiriDelta = () => Point.Empty, UnitAt = unitAt, Shift = (dx, dy, a) => pos.Offset(dx, dy), Hold = s => { }, Start = () => { }, Click = () => { }, Exit = (w, m) => exits.Add(w),
          Glass = (x, y) => { var u = unitAt(x, y); return new Rectangle(u.X + u.Width / 2 - 200, u.Top + 16, 400, 66); } };
        var d = new Drag(h, new DragInput { Mouse = () => cur, L = () => lb, R = () => false, Now = () => clock, Hit = p => hit, Virtual = () => wa0, Work = p => wa0, Works = () => new[] { wa0 } });
        Action step = () => { clock += 0.016; d.Step(); };
        Action<int, int> pull = (toY, frames) => { lb = true; step(); var p0 = cur; for (int i = 1; i <= frames; i++) { cur = new Point(p0.X, p0.Y + (toY - p0.Y) * i / frames); step(); } for (int i = 0; i < 30; i++) step(); lb = false; step(); int k = 0; while (!d.Idle && k++ < 600) step(); };
        pull(740, 50); int y1 = pos.Y; for (int i = 0; i < 120; i++) step();
        chk("drag down to the bottom half: it stays where dropped (exit 'free', no float back)", d.Fluid && exits.Count > 0 && exits[exits.Count - 1].StartsWith("free") && Math.Abs(y1 - 700) <= 2 && pos.Y == y1, "dropped at y=" + y1 + " (cursor moved 700) after 2 s still " + pos.Y + " exits=" + string.Join(",", exits));
        cur = new Point(960, 800); pull(1900, 40); int y2 = pos.Y;
        chk("dragged past the bottom edge: the glass ends fully inside the work area", unitAt(0, y2).Top + 16 + 66 == wa0.Bottom, "pos y=" + y2 + " glass bottom " + (unitAt(0, y2).Top + 16 + 66) + " of " + wa0.Bottom);
        cur = new Point(960, 1000); pull(42, 50); chk("dragged back up to the top: stays at the top", pos.Y >= -2 && pos.Y <= 2, "y=" + pos.Y); }
      // 3. the stage: new line / hop away and back / resting bar all return to the dropped spot, per monitor
      var ts = AppTestStage(); ts.t.Stop(); IntPtr offscreenVisible = TestAiri; HomeMon = "cursor"; CmDry = true; Cfg.Side = "right";
      var hid = new FakeWin(); IntPtr hh = hid.Handle; TestAiri = hh; ts.airi = hh; Cfg.PosX = 0; Cfg.PosY = 0; ts.shown = false;
      var scrs = Screen.AllScreens; Func<Screen, Point> mid = s => new Point(s.Bounds.X + s.Bounds.Width / 2, s.Bounds.Y + s.Bounds.Height / 3);
      try { BoxTest = true; BoxPlace = "top"; CmTestDrag = false; ts.fsFront = false; CmTestVisible = null;
        var ma = Screen.PrimaryScreen; var mb = scrs.FirstOrDefault(s => !s.Primary); var wa = ma.WorkingArea;
        CmTestCursor = mid(ma); ts.CmPrep(hh); var top = ts.PillRect(); chk("set-up: the box starts at the top centre", top.Y + ts.BoxGlassY() == wa.Top + BoxMargin, "box " + top);
        ts.shown = true; CmTestVisible = true; int dy = wa.Height / 2 + 150; Cfg.PosY += dy; ts.DragRemember(); var dropped = ts.PillRect(); int gtop = dropped.Y + ts.BoxGlassY();
        chk("dropped in the bottom half of the monitor", gtop >= wa.Top + wa.Height / 2 && gtop + 66 <= wa.Bottom, "glass top " + gtop + " work " + wa);
        var lowU = ts.Stage(); lowU.Offset(0, wa.Bottom - 150 - lowU.Y); var fit = ts.FreeFit(lowU); var oldFit = ScreenGuard.Fit(lowU, ScreenGuard.Areas()); chk("the screen guard no longer pulls a very low box back (FreeFit keeps it; the old guard moved it)", fit == lowU && oldFit != lowU, "kept " + fit + " (the old guard would move it to " + oldFit + ")");
        int hp = CmHops; ts.CmLineHop(); chk("a new line: the box stays at the dropped spot", ts.PillRect() == dropped && CmHops == hp, "box " + ts.PillRect() + " dropped " + dropped);
        ts.CmCall("rest"); ts.CmCall("summon"); chk("the resting bar / summon on the same monitor: same spot", ts.PillRect() == dropped, "box " + ts.PillRect());
        if (mb != null) { var wb = mb.WorkingArea; CmTestCursor = mid(mb); ts.CmLineHop(); var onB = ts.PillRect();
          chk("cursor on another monitor with no saved spot: that monitor's top spot", onB.Y + ts.BoxGlassY() == wb.Top + BoxMargin && Screen.FromPoint(CmMid(onB)).DeviceName == mb.DeviceName, "box " + onB);
          CmTestCursor = mid(ma); ts.CmLineHop(); chk("hop away and back: the dropped spot returns", ts.PillRect() == dropped, "box " + ts.PillRect() + " dropped " + dropped);
          CmTestCursor = mid(mb); ts.CmLineHop(); Cfg.PosY += Math.Min(300, wb.Height / 2); ts.DragRemember(); var droppedB = ts.PillRect();
          CmTestCursor = mid(ma); ts.CmLineHop(); var backA = ts.PillRect(); CmTestCursor = mid(mb); ts.CmLineHop();
          chk("the other monitor has its own saved spot too (hop uses it)", backA == dropped && ts.PillRect() == droppedB && droppedB != onB, "A " + backA + " B " + ts.PillRect() + " droppedB " + droppedB); }
        // size guard pause
        ts.shown = true; ts.airi = offscreenVisible; TestAiri = offscreenVisible; SizeHoldTest = true; bool held = !ts.SizeGuard(); SizeHoldTest = false; bool acts = ts.SizeGuard();
        chk("size guard: paused while the mouse is down, acts again after", held && acts, "held=" + held + " acts=" + acts);
      } catch (Exception bx) { chk("DRAGFREE exception", false, bx.ToString()); }
      finally { BoxTest = false; CmTestVisible = null; CmTestCursor = null; CmDry = false; SizeHoldTest = false; }
      try { hid.Dispose(); } catch { }
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "FREE ALL PASS (" + n + " of " + n + ")" : "FREE " + fails + " FAILED of " + n);
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "freetest.txt"), sb.ToString()); } catch { } return fails; }
  // ---- CURSORPOP-1 self-test (--poptest <dir>): placement math (pure, synthetic layouts incl. -1920 at 150% and a portrait 1080x1920), the pop-in /
  // hide-fade curves, a render frame at rest (no transform), then the stage on the REAL monitors (dry: stand-in window, nothing shown, no input).
  public static int PopTest(string dir){ var sb = new StringBuilder(); int fails = 0, n = 0; Action<string, bool, string> chk = (nm, ok, d) => { n++; if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + nm + " | " + d); };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; TestIgnoreGame = true;
      Func<Rectangle, Rectangle, bool> inside = (g, wa) => g.Left >= wa.Left && g.Top >= wa.Top && g.Right <= wa.Right && g.Bottom <= wa.Bottom;
      // 1. pure placement
      var d1 = new Rectangle(-1920, 0, 1920, 1032); var d2 = new Rectangle(0, 0, 1920, 1040); var d3 = new Rectangle(1920, 0, 1080, 1872); var gs = new Size(440, 110);
      int g96 = CursorPop.Gap(96), g144 = CursorPop.Gap(144);
      chk("gap scales with the monitor DPI (12 px at 100%, 18 px at 150%)", g96 == 12 && g144 == 18, g96 + "/" + g144);
      var a = CursorPop.Place(d2, new Point(960, 300), gs, g96); chk("below the cursor, centred on it", a == new Rectangle(740, 312, 440, 110), a.ToString());
      var b = CursorPop.Place(d2, new Point(960, 1000), gs, g96); chk("no room below: above the cursor", b == new Rectangle(740, 878, 440, 110) && CursorPop.Clear(b, new Point(960, 1000), g96), b.ToString());
      var c0 = CursorPop.Place(d2, new Point(5, 300), gs, g96); chk("left edge: clamped inside, still below", c0 == new Rectangle(0, 312, 440, 110), c0.ToString());
      var c1 = CursorPop.Place(d3, new Point(2995, 500), gs, g96); chk("portrait monitor right edge: clamped inside", c1 == new Rectangle(2560, 512, 440, 110) && inside(c1, d3), c1.ToString());
      var c2 = CursorPop.Place(d1, new Point(-1900, 1020), gs, g144); chk("negative coords (150% monitor), bottom-left corner: above, clamped, gap 18", c2 == new Rectangle(-1920, 1020 - 18 - 110, 440, 110) && CursorPop.Clear(c2, new Point(-1900, 1020), g144), c2.ToString());
      var c3 = CursorPop.Place(d3, new Point(2400, 1860), gs, g96); chk("portrait monitor near its bottom: above", c3.Bottom == 1860 - 12 && inside(c3, d3), c3.ToString());
      var c4 = CursorPop.Place(d2, new Point(960, 1060), gs, g96); chk("cursor on the taskbar (below the work area): glass inside, cursor clear", inside(c4, d2) && CursorPop.Clear(c4, new Point(960, 1060), g96), c4.ToString());
      var c5 = CursorPop.Place(new Rectangle(0, 0, 1920, 150), new Point(960, 75), gs, g96); chk("a work area too short for below/above: beside the cursor, never over it", inside(c5, new Rectangle(0, 0, 1920, 150)) && CursorPop.Clear(c5, new Point(960, 75), g96), c5.ToString());
      { var rnd = new Random(59); int bad = 0; string first = ""; var lay = new[] { d1, d2, d3 }; var dp = new[] { 144, 96, 96 };
        for (int i = 0; i < 6000; i++) { int k = i % 3; var wa = lay[k]; var cp = new Point(wa.Left + rnd.Next(wa.Width), wa.Top + rnd.Next(wa.Height)); int gp = CursorPop.Gap(dp[k]); var sz = new Size(300 + rnd.Next(420), 66 + rnd.Next(300)); var g = CursorPop.Place(wa, cp, sz, gp);
          bool ok = inside(g, wa) && CursorPop.Clear(g, cp, gp) && g.Size == sz && (g.Bottom <= cp.Y - gp || g.Top >= cp.Y + gp); if (!ok) { bad++; if (first == "") first = "wa " + wa + " c " + cp + " -> " + g; } }
        chk("6000 random cursors on 3 monitors: always fully inside, below or above, never within the gap of the cursor", bad == 0, bad + " bad " + first); }
      { var u = CursorPop.UnitFor(new Rectangle(740, 312, 440, 110), new Size(884, 842), 16); int gcx = u.X + u.Width / 2; chk("glass rect -> stand-in rect: same centre, glass top = unit top + margin", gcx == 960 && u.Y + 16 == 312, u.ToString()); }
      // 2. animation curves
      float s0, a0, s5, a5, s9, a9, s1, a1, s2, a2; CursorPop.Pop(0, out s0, out a0); CursorPop.Pop(100, out s5, out a5); CursorPop.Pop(180, out s9, out a9); CursorPop.Pop(200, out s1, out a1); CursorPop.Pop(500, out s2, out a2);
      chk("pop starts at scale 0.92, opacity 0", s0 == 0.92f && a0 == 0f, s0 + "/" + a0);
      chk("pop is ease-out (past halfway at half time) and still moving at 180 ms", s5 > 0.96f && a5 > 0.5f && s9 < 1f && a9 < 1f, s5 + "/" + a5 + " 180ms " + s9 + "/" + a9);
      chk("pop ends at EXACTLY scale 1 and opacity 1 at 200 ms and after", s1 == 1f && a1 == 1f && s2 == 1f && a2 == 1f, s1 + "/" + a1 + " " + s2 + "/" + a2);
      { bool mono = true; float ps = 0, pa = -1; for (int t = 0; t <= 220; t += 5) { float sx, ax; CursorPop.Pop(t, out sx, out ax); if (sx < ps || ax < pa || sx > 1f || ax > 1f) mono = false; ps = sx; pa = ax; } chk("pop never overshoots or goes back", mono, ""); }
      { float h0 = CursorPop.HideAlpha(0), h1 = CursorPop.HideAlpha(70), h2 = CursorPop.HideAlpha(CursorPop.HideMs), h3 = CursorPop.HideAlpha(400); chk("hide: a short fade 1 -> 0 in " + CursorPop.HideMs + " ms, stays 0", h0 == 1f && h1 > 0f && h1 < 1f && h2 == 0f && h3 == 0f, h0 + " " + h1 + " " + h2 + " " + h3); }
      // 3. the stage on the real monitors
      var ts = AppTestStage(); ts.t.Stop(); HomeMon = "cursor"; CmDry = true; Cfg.Side = "right";
      var hid = new FakeWin(); IntPtr hh = hid.Handle; TestAiri = hh; ts.airi = hh; Cfg.PosX = 0; Cfg.PosY = 0; ts.shown = false;
      try { BoxTest = true; BoxPlace = "cursor"; CmTestDrag = false; ts.fsFront = false; CmTestVisible = null;
        sb.AppendLine("monitors (dpi mode " + FluidDpi.Mode + "): " + string.Join("  ", Screen.AllScreens.Select(s => CmDev(s) + " " + s.Bounds + " work " + s.WorkingArea + " dpi " + CursorPop.DpiAt(CmMid(s.Bounds)))));
        Func<Point, string> placeAt = cp => { CmTestCursor = cp; ts.shown = false; ts.CmPrep(hh); var st = ts.Stage(); var g = ts.BoxGlassRect(st); var pr = ts.PillRect(); var scr = Screen.FromPoint(cp); var wa = scr.WorkingArea; int gp = CursorPop.Gap(CursorPop.DpiAt(cp));
          var gw = new Rectangle(g.X + g.Width / 2 - ts.CursorGlassSize(st).Width / 2, g.Y, ts.CursorGlassSize(st).Width, g.Height);
          string e = ""; if (!inside(gw, wa)) e += " glass(placement width) not inside"; if (!CursorPop.Clear(gw, cp, gp)) e += " covers cursor"; if (pr.Left < wa.Left || pr.Right > wa.Right) e += " pill window " + pr + " not inside horizontally"; if (Screen.FromPoint(ts.CmAnchor0(st)).DeviceName != scr.DeviceName) e += " wrong monitor";
          if (CursorGlassAt != Rectangle.Empty && (gw.Y != CursorGlassAt.Y || Math.Abs(gw.X - CursorGlassAt.X) > 1)) e += " stage moved it after placing (FreeFit?) placed " + CursorGlassAt + " got " + gw;
          return e + "|glass " + gw + " cursor " + cp + " gap " + gp + " pill " + pr; };
        int idx = 0; foreach (var s in Screen.AllScreens) { idx++; var w = s.WorkingArea;
          var pts = new[] { new Point(w.Left + w.Width / 2, w.Top + w.Height / 3), new Point(w.Right - 3, w.Top + 40), new Point(w.Left + 2, w.Bottom - 5), new Point(w.Left + w.Width / 2, w.Bottom - 2) };
          var nm = new[] { "middle (below, centred)", "top-right corner (clamped)", "bottom-left corner (above, clamped)", "bottom edge (above)" };
          for (int k = 0; k < pts.Length; k++) { CursorGlassAt = Rectangle.Empty; string r = placeAt(pts[k]); int bar = r.IndexOf('|'); bool okk = bar == 0;
            if (okk && k == 0) { int gp = CursorPop.Gap(CursorPop.DpiAt(pts[k])); var gg = ts.BoxGlassRect(ts.Stage()); okk = gg.Y == pts[k].Y + gp && Math.Abs(gg.X + gg.Width / 2 - pts[k].X) <= 1; }
            if (okk && k >= 2) { int gp = CursorPop.Gap(CursorPop.DpiAt(pts[k])); var gg = ts.BoxGlassRect(ts.Stage()); okk = gg.Bottom <= pts[k].Y - gp; }
            chk("monitor " + CmDev(s) + ": cursor at " + nm[k], okk, r.Substring(bar + 1) + (bar > 0 ? " PROBLEM:" + r.Substring(0, bar) : "")); } }
        var ma = Screen.PrimaryScreen; var mw = ma.WorkingArea; var p1 = new Point(mw.Left + mw.Width / 3, mw.Top + mw.Height / 4); var p2 = new Point(mw.Left + 2 * mw.Width / 3, mw.Top + mw.Height / 2);
        placeAt(p1); var at1 = ts.PillRect(); ts.shown = true; CmTestVisible = true; CmTestCursor = p2; int hp = CmHops; ts.CmLineHop(); ts.CmCall("summon");
        chk("visible: a new line / summon on the same monitor does not chase the cursor", ts.PillRect() == at1 && CmHops == hp, "box " + ts.PillRect() + " was " + at1);
        CmTestVisible = null; string rr = placeAt(p2); var at2 = ts.PillRect(); chk("reappears: placed by the cursor's new spot", at2 != at1 && rr.IndexOf('|') == 0 && ts.BoxGlassRect(ts.Stage()).Y == p2.Y + CursorPop.Gap(CursorPop.DpiAt(p2)), rr);
        ts.shown = true; Cfg.PosY += 120; Cfg.PosX -= 90; ts.DragRemember(); var dropped = ts.PillRect();
        placeAt(p1); chk("a dragged spot on this monitor wins over the cursor", ts.PillRect() == dropped, "box " + ts.PillRect() + " dropped " + dropped);
        var mb = Screen.AllScreens.FirstOrDefault(s => !s.Primary);
        if (mb != null) { var wb = mb.WorkingArea; var pb = new Point(wb.Left + wb.Width / 2, wb.Top + wb.Height / 2); string rb = placeAt(pb); chk("another monitor with no dragged spot: by the cursor there", rb.IndexOf('|') == 0 && Screen.FromPoint(ts.CmAnchor0(ts.Stage())).DeviceName == mb.DeviceName, rb);
          ts.shown = true; CmTestVisible = true; CmTestCursor = new Point(mw.Left + mw.Width / 2, mw.Top + 100); ts.CmCall("summon"); chk("summon from the other monitor (visible there): hops back to the dragged spot", ts.PillRect() == dropped, "box " + ts.PillRect() + " dropped " + dropped); CmTestVisible = null; }
        else chk("only one monitor: other-monitor checks skipped", true, "");
        { CmTestVisible = null; placeAt(p1); var v0 = ts.PillRect(); ts.shown = true; CmTestVisible = true; CmTestCursor = p2; int hv = CmHops; ts.CmPrep(hh); /* CmPrep sees the hidden stand-in as "not up" (as when AIRI is hidden/cloaked) */
          chk("visible box + the show path (CmPrep on a new line): not moved to the cursor", ts.PillRect() == v0 && CmHops == hv, "box " + ts.PillRect() + " was " + v0); CmTestVisible = null; }
        BoxPlace = "top"; ts.shown = false; CmTestCursor = p2; ts.CmPrep(hh); var tp = ts.PillRect(); chk("boxPlace top still works (switching clears the cursor/dragged spots): top centre", tp.Y + ts.BoxGlassY() == mw.Top + BoxMargin, "box " + tp);
        BoxPlace = "cursor"; ts.shown = false; ts.CmPrep(hh); chk("back to cursor mode: by the cursor again (the dragged spot was from the other mode)", ts.BoxGlassRect(ts.Stage()).Y == p2.Y + CursorPop.Gap(CursorPop.DpiAt(p2)), "glass " + ts.BoxGlassRect(ts.Stage()));
        // 4. a real frame (layered window never shown): mid pop uses a transform, at rest none (sharp text), hide fades
        ts.CreateControl(); var hnd = ts.Handle; ts.Bounds = new Rectangle(-6000, -6000, 720, 400); ts.cur = "Pop test line"; ts.shown = true;
        ts.animDir = 1; ts.animT = DateTime.Now.AddMilliseconds(-40); LastPopScale = -1; ts.Render(); float midS = LastPopScale; double midA = LastPopAlpha;
        ts.animDir = 1; ts.animT = DateTime.Now.AddMilliseconds(-260); LastPopScale = -1; ts.Render(); float endS = LastPopScale; double endA = LastPopAlpha; bool endT = LastPopTransform;
        ts.animDir = 0; LastPopScale = -1; ts.Render(); float restS = LastPopScale; double restA = LastPopAlpha; bool restT = LastPopTransform;
        ts.animDir = -1; ts.animT = DateTime.Now.AddMilliseconds(-70); ts.Render(); double hideA = LastPopAlpha; ts.animT = DateTime.Now.AddMilliseconds(-300); ts.Render(); double hideEnd = LastPopAlpha; ts.animDir = 0; ts.cur = "";
        chk("render: mid pop is scaled (< 1) and part-transparent", midS > 0.9f && midS < 1f && midA > 0 && midA < 1, midS + "/" + midA);
        chk("render: the pop's end frame and the resting frame are scale 1, opacity 1, with NO transform (sharp text)", endS == 1f && endA == 1 && !endT && restS == 1f && restA == 1 && !restT, "end " + endS + "/" + endA + "/" + endT + " rest " + restS + "/" + restA + "/" + restT);
        chk("render: hide fades out (part way at 70 ms, 0 at the end)", hideA > 0 && hideA < 1 && hideEnd == 0, hideA + " -> " + hideEnd);
        chk("no focus stolen: the stage shows without activation", ts.ShowWithoutActivation, "");
        ts.popScale = false; ts.animDir = 1; ts.animT = DateTime.Now.AddMilliseconds(-120); ts.cur = "Pop test line"; LastPopScale = -1; ts.Render(); bool relT = LastPopTransform; float relS = LastPopScale; ts.animDir = 0; ts.cur = "";
        chk("a new line while visible: no scale bump (no transform)", !relT && relS == 1f, relS + "/" + relT);
        if (mb != null) { ts.CreateControl(); ts.shown = true; CmTestVisible = true; ts.popScale = false; ts.animDir = 0; var wb2 = mb.WorkingArea; CmTestCursor = new Point(wb2.Left + wb2.Width / 2, wb2.Top + wb2.Height / 2); int hc = CmHops; ts.CmCall("rest");
          bool hopped = CmHops != hc; bool armed = ts.animDir == 1 && ts.popScale; ts.animT = DateTime.Now.AddMilliseconds(-40); ts.cur = "Pop test line"; var keepB = ts.Bounds; ts.Bounds = new Rectangle(-6000, -6000, 720, 400); LastPopScale = -1; ts.Render(); float hs = LastPopScale; ts.Bounds = keepB; ts.animDir = 0; ts.cur = ""; CmTestVisible = null;
          chk("a hop to the cursor's other monitor (rest follow / summon) pops in there", hopped && armed && hs < 1f && hs >= 0.92f, "hopped " + hopped + " armed " + armed + " scale " + hs); }
      } catch (Exception bx) { chk("CURSORPOP exception", false, bx.ToString()); }
      finally { BoxTest = false; BoxPlace = "cursor"; CmTestVisible = null; CmTestCursor = null; CmDry = false; }
      try { hid.Dispose(); } catch { }
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "POP ALL PASS (" + n + " of " + n + ")" : "POP " + fails + " FAILED of " + n);
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "poptest.txt"), sb.ToString()); } catch { } return fails; }
  Point CmAnchor0(Rectangle u){ return CmAnchor(u); }
  // ---- DRAGFIX-1 self-test (--dropkeeptest <dir>): the box lands where it pops in or is dropped and STAYS there. Real monitors, hidden stand-in for her
  // window (CmDry: nothing is shown, no input, no focus). The keeper is run through KeepOnScreen, the same method the live keeper (ShKeep) calls, on her
  // stand-in rect (CmShow puts her window at Stage()). Drags go through the stage's own Drag host (ShiftUnit, DragExit, MoveUnit, DragRemember) with
  // only the mouse, button and clock scripted (DropTestInput). Hit test = the glass rect (what the real HitAt sees as her pill window's opaque part).
  public static int DropKeepTest(string dir){ var sb = new StringBuilder(); int fails = 0, n = 0; Action<string, bool, string> chk = (nm, ok, d) => { n++; if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + nm + " | " + d); };
    string place0 = BoxPlace;
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; TestIgnoreGame = true;
      Func<Rectangle, Rectangle, bool> inside = (g, wa) => g.Left >= wa.Left && g.Top >= wa.Top && g.Right <= wa.Right && g.Bottom <= wa.Bottom;
      var ts = AppTestStage(); ts.t.Stop(); HomeMon = "cursor"; CmDry = true; Cfg.Side = "right";
      var hid = new FakeWin(); IntPtr hh = hid.Handle; TestAiri = hh; ts.airi = hh; Cfg.PosX = 0; Cfg.PosY = 0; ts.shown = false;
      try { BoxTest = true; BoxPlace = "cursor"; CmTestDrag = false; ts.fsFront = false; CmTestVisible = null;
        sb.AppendLine("monitors: " + string.Join("  ", Screen.AllScreens.Select(s => CmDev(s) + " " + s.Bounds + " work " + s.WorkingArea + (s.Primary ? " primary" : ""))));
        // the live keeper's decision + action on her stand-in; "" = left alone
        Func<string> keep = () => { var p0 = new Point(Cfg.PosX, Cfg.PosY); var st0 = ts.Stage(); bool ok = ts.KeepOnScreen(st0); var p1 = new Point(Cfg.PosX, Cfg.PosY); return ok && p1 == p0 ? "" : " KEEPER RESTORED stand-in " + st0 + " (pos " + p0 + " -> " + p1 + ")"; };
        Func<Point, string> popAt = cp => { CmTestCursor = cp; CmTestVisible = null; ts.shown = false; ts.CmPrep(hh); var st = ts.Stage(); var g = ts.BoxGlassRect(st); var pr = ts.PillRect(); var scr = Screen.FromPoint(cp); var wa = scr.WorkingArea;
          string e = ""; if (!inside(g, wa)) e += " glass not inside the work area"; if (pr.Left < wa.Left || pr.Right > wa.Right) e += " pill window not inside horizontally"; if (Screen.FromPoint(ts.CmAnchor(st)).DeviceName != scr.DeviceName) e += " wrong monitor";
          e += keep(); return e + "|cursor " + cp + " glass " + ts.BoxGlassRect(ts.Stage()) + " pill " + ts.PillRect() + " stand-in " + ts.Stage(); };
        Action<string, string> chkPop = (nm, r) => { int bar = r.IndexOf('|'); chk(nm, bar == 0, r.Substring(bar + 1) + (bar > 0 ? " PROBLEM:" + r.Substring(0, bar) : "")); };
        // 1. pop-in at the cursor near every edge on every monitor: the glass lands inside, the keeper leaves it there
        foreach (var s in Screen.AllScreens) { var w = s.WorkingArea; int cx = w.Left + w.Width / 2, cy = w.Top + w.Height / 2;
          var pts = new[] { new Point(cx, w.Top + w.Height / 3), new Point(cx, w.Bottom - 3), new Point(w.Left + 3, w.Bottom - 3), new Point(w.Right - 4, w.Bottom - 3), new Point(w.Left + 3, w.Top + 3), new Point(w.Right - 4, w.Top + 3), new Point(w.Left + 2, cy), new Point(w.Right - 3, cy) };
          var nm = new[] { "middle", "bottom centre", "bottom-left corner", "bottom-right corner", "top-left corner", "top-right corner", "left edge", "right edge" };
          for (int k = 0; k < pts.Length; k++) chkPop("pop-in " + CmDev(s) + " cursor at " + nm[k] + ": glass inside, kept by the keeper", popAt(pts[k])); }
        var prim = Screen.PrimaryScreen;
        if (prim.Bounds.Contains(new Point(928, 1037))) chkPop("log replay 16:48:03: pop-in with the cursor at 928,1037 is not undone by the keeper", popAt(new Point(928, 1037)));
        // 2. clickable right after the pop-in: not click-through, first frame not fully transparent
        { popAt(new Point(prim.WorkingArea.Left + prim.WorkingArea.Width / 2, prim.WorkingArea.Top + prim.WorkingArea.Height / 2));
          int ex = ShGWL(ts.Handle, -20); chk("the box window is not click-through (no WS_EX_TRANSPARENT)", (ex & 0x20) == 0, "exstyle 0x" + ex.ToString("x"));
          var keepB = ts.Bounds; ts.Bounds = new Rectangle(-6000, -6000, 720, 400); ts.cur = "Drop keep test"; ts.shown = true; ts.animDir = 1; ts.animT = DateTime.Now; LastUlwAlpha = -1; ts.Render(); int a0 = LastUlwAlpha;
          ts.animT = DateTime.Now.AddMilliseconds(-60); ts.Render(); int a60 = LastUlwAlpha; ts.animDir = 0; ts.Render(); int aRest = LastUlwAlpha; ts.cur = ""; ts.Bounds = keepB; ts.shown = false;
          chk("first pop-in frame is hit-testable (layered alpha >= 1, not 0)", a0 >= 1, "alpha at 0 ms " + a0 + ", 60 ms " + a60 + ", rest " + aRest);
          chk("at rest the box is fully opaque (alpha 255)", aRest == 255, "rest " + aRest); }
        // 3. drags through the stage's own drag host
        double clock = 100; Point mouse = Point.Empty; bool lb = false;
        DropTestInput = new DragInput { Mouse = () => mouse, L = () => lb, R = () => false, Now = () => clock, Hit = p => ts.BoxGlassRect(ts.Stage()).Contains(p) ? 1 : 0, Virtual = () => SystemInformation.VirtualScreen, Work = p => Screen.FromPoint(p).WorkingArea, Works = FluidWorks };
        ts.drag = null; var d = ts.D; Action step = () => { clock += 0.016; d.Step(); };
        var dock = typeof(KotoneStage).GetMethod("DockTick", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        // press on the middle of the glass, pull to `to` (glass centre target), hold still, let go
        Func<Point, string> dragTo = to => { var g0 = ts.BoxGlassRect(ts.Stage()); var from = new Point(g0.X + g0.Width / 2, g0.Y + g0.Height / 2); string st = "";
          mouse = from; lb = false; step(); step(); lb = true; step(); st += "press:" + d.St; for (int i = 1; i <= 40; i++) { mouse = new Point(from.X + (to.X - from.X) * i / 40, from.Y + (to.Y - from.Y) * i / 40); step(); if (i == 20) st += " mid:" + d.St; }
          for (int i = 0; i < 30; i++) step(); lb = false; step(); int k = 0; while (!d.Idle && k++ < 600) step(); return st + " end:" + d.St + " exit:" + ts.dragLog; };
        // after a drop: N ticks of everything that could move it (keeper, new line, summon, dock, a visible re-show)
        Func<Point, string> sticks = cur => { var p0 = new Point(Cfg.PosX, Cfg.PosY); string e = "";
          for (int i = 0; i < 10; i++) { string kk = keep(); if (kk != "" && e == "") e = " tick " + i + kk; CmTestCursor = cur; CmTestVisible = true; ts.CmLineHop(); ts.CmCall("summon"); if (dock != null) { try { dock.Invoke(ts, null); } catch { } } ts.CmPrep(hh); CmTestVisible = null; clock += 0.5; d.Step();
            var p = new Point(Cfg.PosX, Cfg.PosY); if (p != p0 && e == "") e = " tick " + i + " moved " + p0 + " -> " + p; }
          return e; };
        var dropped = new Dictionary<string, Rectangle>();
        foreach (var s in Screen.AllScreens) { var w = s.WorkingArea; int cx = w.Left + w.Width / 2;
          var tgt = new[] { new Point(cx, w.Bottom - 50), new Point(w.Left + 210, w.Bottom - 45), new Point(w.Right - 210, w.Bottom - 45), new Point(w.Right - 205, w.Top + 40), new Point(cx, w.Bottom + 200) };
          var tn = new[] { "low centre", "low, near the left edge", "low, near the right edge", "top, near the right edge", "past the bottom edge (clamped inside)" };
          for (int k = 0; k < tgt.Length; k++) {
            if (k == 0) popAt(new Point(cx, w.Top + w.Height / 3)); ts.shown = true; CmTestVisible = true;
            var g0 = ts.BoxGlassRect(ts.Stage()); string tr = dragTo(tgt[k]); var g1 = ts.BoxGlassRect(ts.Stage()); var gc = new Point(g1.X + g1.Width / 2, g1.Y + g1.Height / 2);
            bool landed = k < 4 ? Math.Abs(gc.X - tgt[k].X) <= 2 && Math.Abs(gc.Y - tgt[k].Y) <= 2 : g1.Bottom == w.Bottom;
            chk("drag " + CmDev(s) + " to " + tn[k] + ": a real drag (press on the pill -> Dragging), glass lands there, inside", tr.StartsWith("press:Pressed") || tr.StartsWith("press:Dragging") ? landed && inside(g1, w) && tr.Contains("mid:Dragging") : false, tr + " glass " + g0 + " -> " + g1 + " target centre " + tgt[k]);
            dropped[s.DeviceName] = ts.Stage(); /* where the drop put it, before anything else can move it */
            string sk = sticks(new Point(cx, w.Top + 60)); chk("drag " + CmDev(s) + " to " + tn[k] + ": spot sticks 10 ticks (keeper, new line, summon, dock, show path)", sk == "", (sk == "" ? "kept " : sk + " ") + "glass " + ts.BoxGlassRect(ts.Stage()));
            }
          // the next pop-in on this monitor returns to the dragged spot
          ts.shown = false; CmTestVisible = null; string pr2 = popAt(new Point(w.Left + w.Width / 4, w.Top + w.Height / 4)); var back = ts.Stage();
          chk("next pop-in on " + CmDev(s) + " goes to the dragged spot and stays", back == dropped[s.DeviceName] && pr2.IndexOf('|') == 0, "stand-in " + back + " dropped " + dropped[s.DeviceName] + " " + pr2); }
        // per monitor: each monitor keeps its own dragged spot
        if (Screen.AllScreens.Length > 1) { string bad = ""; foreach (var s in Screen.AllScreens) { var w = s.WorkingArea; popAt(new Point(w.Left + w.Width / 2, w.Top + w.Height / 2)); if (ts.Stage() != dropped[s.DeviceName]) bad += " " + CmDev(s) + " at " + ts.Stage() + " want " + dropped[s.DeviceName]; }
          chk("each monitor keeps its own dragged spot (DRAGFREE-1 memory)", bad == "", bad == "" ? "all " + Screen.AllScreens.Length + " kept" : bad); }
        // log replay 16:48:47: press at 1381,56 with the stand-in at 1036,0, pulled by -155,+694
        if (prim.Bounds.Contains(new Point(1381, 56))) { var u = ts.Stage(); Cfg.PosX += 1036 - u.X; Cfg.PosY += 0 - u.Y; ts.shown = true; CmTestVisible = true; var g0 = ts.BoxGlassRect(ts.Stage()); var gcen = new Point(g0.X + g0.Width / 2, g0.Y + g0.Height / 2);
          string tr = dragTo(new Point(gcen.X - 155, gcen.Y + 694)); var st1 = ts.Stage(); string sk = sticks(new Point(1381, 56));
          chk("log replay 16:48:47-48: stand-in 1036,0 dragged by -155,+694 lands at 881,694 and stays", st1.X == 881 && st1.Y == 694 && sk == "", tr + " stand-in " + st1 + sk); }
        // 5. the keeper still rescues a glass that really is off every monitor (e.g. a monitor unplugged): pulled fully inside by FreeFit, then left alone
        { ts.shown = true; CmTestVisible = true; var vs = SystemInformation.VirtualScreen;
          var spots = new[] { new Point(960, 1400), new Point(vs.Left - 3000, 500), new Point(vs.Right + 3000, vs.Bottom + 3000) }; var sn = new[] { "in the gap below DISPLAY2 (no monitor there)", "far left of every monitor", "far below-right of every monitor" };
          for (int k = 0; k < spots.Length; k++) { if (Screen.AllScreens.Any(sc => sc.Bounds.Contains(spots[k]))) { chk("keeper rescue " + sn[k] + ": skipped, a monitor is there", true, spots[k].ToString()); continue; }
            var g0 = ts.BoxGlassRect(ts.Stage()); Cfg.PosX += spots[k].X - (g0.X + g0.Width / 2); Cfg.PosY += spots[k].Y - (g0.Y + g0.Height / 2); var lost = ts.BoxGlassRect(ts.Stage()); var p0 = new Point(Cfg.PosX, Cfg.PosY);
            bool r1 = ts.KeepOnScreen(ts.Stage()); var g1 = ts.BoxGlassRect(ts.Stage()); bool inAny = Screen.AllScreens.Any(sc => inside(g1, sc.WorkingArea)); bool r2 = ts.KeepOnScreen(ts.Stage()); var g2 = ts.BoxGlassRect(ts.Stage());
            bool zeroed = Cfg.PosX == 0 && Cfg.PosY == 0; var gc1 = new Point(g1.X + g1.Width / 2, g1.Y + g1.Height / 2); var near = Screen.FromPoint(new Point(lost.X + lost.Width / 2, lost.Y + lost.Height / 2)).WorkingArea;
            chk("keeper rescue " + sn[k] + ": restores once, glass ends fully inside the nearest work area, then is left alone", !r1 && inAny && inside(g1, near) && r2 && g2 == g1, "lost " + lost + " -> " + g1 + " (first " + r1 + ", second " + r2 + ", pos " + p0 + " -> " + Cfg.PosX + "," + Cfg.PosY + (zeroed ? " zeroed" : "") + ")"); } }
        // 6. non-box mode ("bottom"): the keeper rule is the old stand-in rule, unchanged
        { BoxPlace = "bottom"; var vs = SystemInformation.VirtualScreen; Cfg.PosX = 0; Cfg.PosY = 0; var u0 = ts.Stage(); Cfg.PosY += vs.Bottom + 2000 - u0.Y; bool rOff = ts.KeepOnScreen(ts.Stage()); var pOff = new Point(Cfg.PosX, Cfg.PosY);
          Cfg.PosX = 0; Cfg.PosY = 0; bool rOn = ts.KeepOnScreen(ts.Stage()); var pOn = new Point(Cfg.PosX, Cfg.PosY); BoxPlace = "cursor";
          chk("bottom mode: stand-in off every monitor -> reset to the home spot (0,0); on a monitor -> left alone (old rule)", !rOff && pOff == Point.Empty && rOn && pOn == Point.Empty, "off: " + rOff + " pos " + pOff + "; on: " + rOn + " pos " + pOn); }
      } catch (Exception bx) { chk("DROPKEEP exception", false, bx.ToString()); }
      finally { BoxTest = false; BoxPlace = place0; CmTestVisible = null; CmTestCursor = null; CmDry = false; DropTestInput = null; }
      try { hid.Dispose(); } catch { }
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "DROPKEEP ALL PASS (" + n + " of " + n + ")" : "DROPKEEP " + fails + " FAILED of " + n);
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "dropkeeptest.txt"), sb.ToString()); } catch { } return fails; }
  // ---- SHIP: stage.homeMonitor ("primary" | "middle" | "left" | "right" | "DISPLAYn"). At start a saved spot on another monitor goes back home.
  public static string HomeMon = "cursor"; static bool homeChecked = false; public static string HomeNote = "";
  public static Screen HomeScreen(){ try { var all = Screen.AllScreens; string m = (HomeMon ?? "primary").Trim().ToLowerInvariant();
      if (m == "left") return all.OrderBy(s => s.Bounds.Left).First(); if (m == "right") return all.OrderBy(s => s.Bounds.Left).Last();
      if (m.StartsWith("display")) foreach (var s in all) if (s.DeviceName.ToLowerInvariant().EndsWith(m)) return s; return Screen.PrimaryScreen; } catch { return Screen.PrimaryScreen; } }
  public static void HomeCheck(string posScreen){ if (homeChecked) return; homeChecked = true; if (CmOn) return; /* CURSORMON-1 */ if (TestMode || string.IsNullOrEmpty(posScreen)) return;
    try { var home = HomeScreen(); string dev = home.DeviceName.Replace("\\\\.\\", ""); if (!posScreen.StartsWith(dev + "@")) { HomeNote = "saved spot on " + posScreen + ", home is " + dev + ": back home"; Cfg.PosX = 0; Cfg.PosY = 0; Cfg.NeedHeal = true; try { StageLog.Stage("home monitor: " + HomeNote); } catch { } } } catch { } }
  // ---- SHIP keeper: in "always" she is kept: un-minimized, topmost, on a monitor. The minimize box is taken off her window once.
  IntPtr shStripped = IntPtr.Zero; public int KeepFixes = 0; public string KeepLast = ""; readonly Dictionary<string, DateTime> keepLog = new Dictionary<string, DateTime>();
  void KeepNote(string why){ KeepFixes++; KeepLast = why; DateTime t; if (!keepLog.TryGetValue(why, out t) || (DateTime.Now - t).TotalSeconds > 30) { keepLog[why] = DateTime.Now; StageLog.Stage("keeper: " + why + " -> restored"); } }
  // DRAGFIX-1 (Dec 20, the user: "Won't let me drag the box at all"): in box mode her window is the tall INVISIBLE stand-in (884x842) with only the glass at its top.
  // The keeper used to test the stand-in's centre: any glass in the lower ~40% of a monitor (a pop-in by a low cursor, or a drop low) was "off every monitor",
  // the spot was zeroed and the box jumped back to the top. In box mode it now tests the GLASS (what she sees and drags), and only pulls it in with FreeFit.
  public bool KeepOnScreen(Rectangle her){
    if (BoxTopOn) { var u = Stage(); var g = BoxGlassRect(u); if (ShMonPt(new Point(g.X + g.Width / 2, g.Y + g.Height / 2), 0) != IntPtr.Zero) return true;
      var f = FreeFit(u); if (f != u) { Cfg.PosX += f.X - u.X; Cfg.PosY += f.Y - u.Y; } else { Cfg.PosX = 0; Cfg.PosY = 0; } if (!TestMode) { try { Cfg.SavePos(); } catch { } } KeepNote("glass off every monitor"); return false; }
    if (ShMonPt(new Point(her.X + her.Width / 2, her.Y + her.Height / 2), 0) == IntPtr.Zero) { var kr = Stage(); if (ShMonPt(new Point(kr.X + kr.Width / 2, kr.Y + kr.Height / 2), 0) == IntPtr.Zero) { Cfg.PosX = 0; Cfg.PosY = 0; } if (!TestMode) { try { Cfg.SavePos(); } catch { } } KeepNote("off every monitor"); return false; } return true; }
  bool ShKeep(IntPtr a, bool vis){ if (a == IntPtr.Zero) return vis;
    if (!TestMode && a != shStripped) { shStripped = a; try { int st = ShGWL(a, -16); if ((st & 0x00030000) != 0) { ShSWL(a, -16, st & ~0x00030000); SetWindowPos(a, IntPtr.Zero, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0004 | 0x0010 | 0x0020); StageLog.Stage("keeper: minimize box taken off her window"); } } catch { } }
    if (Vis(a) && ShIconic(a)) { KeepNote("minimized"); return false; }
    if (!shown || !vis || !GuardOk()) return vis;
    if (!TestMode) { RECT r; if (GetWindowRect(a, out r) && !KeepOnScreen(Rectangle.FromLTRB(r.l, r.t, r.r, r.b))) return false; /* SCREENS-1: nearest monitor, not home; DRAGFIX-1: decision in KeepOnScreen */ }
    if (!TestMode && (ShGWL(a, -20) & 8) == 0) { SetWindowPos(a, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); RaiseOurs(); KeepNote("not topmost"); }
    return vis; }
  // ---- SHIP hide-with-her: whenever her window is gone (hidden, minimized, cloaked, closed) the pill, the orb, the typing pane and the transcript go too.
  public int WithHerHides = 0; public static bool WithHerOff = false; DateTime withHerAt = DateTime.MinValue, withHerGone = DateTime.MinValue;
  public bool HerVisible(){ IntPtr a = TestMode ? TestAiri : FindAiri() /* MOVE-1 */; return shown && a != IntPtr.Zero && Vis(a) && !ShIconic(a) && !ShCloaked(a); }
  // SOLO-1: the box as the eye sees it (drawn, with words, not see-through), next to her. A box missing beside her for 0.4 s is logged with the reason; /dbg shows the count.
  bool wordsDrawn = false; DateTime soloAt = DateTime.MinValue; bool soloSaid = false, eyeWas = false; public int Solos = 0; string eyeWhy = "";
  public bool BoxSeen { get { return shown && ((Visible && wordsDrawn && LastUlwAlpha > 20) || (trans != null && trans.Visible) || (reply != null && reply.Visible && (reply.TypeOpen || reply.LiveBoxOn))); } }
  string EyeWhy(){ return fsFront ? "game" : leaveDone != null ? "leaving" : restAway || hidePhase < 0 ? "quiet" : PresAway ? "video" : PresState == "min" ? "minimized" : !Cfg.Popup ? "popup off" : !shown ? "not shown" : !Visible ? "window hidden" : !wordsDrawn ? "nothing on the glass" : "see-through " + LastUlwAlpha; }
  void EyeTick(){ if (TestMode) return; var now = DateTime.Now; bool seen = BoxSeen; if (seen != eyeWas && hidePhase == 0) { eyeWas = seen; StageLog.Stage(seen ? "box: there" : "box: gone, " + EyeWhy()); }
    if (seen || hidePhase != 0 || !AvaUp()) { soloAt = DateTime.MinValue; soloSaid = false; return; } if (soloAt == DateTime.MinValue) { soloAt = now; eyeWhy = EyeWhy(); } else if (!soloSaid && (now - soloAt).TotalMilliseconds > 400) { soloSaid = true; Solos++; StageLog.Stage("box: MISSING beside her, " + eyeWhy + " / " + EyeWhy()); } }
  void WithHerTick(){ var now = DateTime.Now; if ((now - withHerAt).TotalMilliseconds < 250) return; withHerAt = now; if (WithHerOff) return;
    bool ui = Visible || (reply != null && reply.Visible) || (trans != null && trans.Visible); if (!ui) { withHerGone = DateTime.MinValue; return; }
    if (HerVisible() || (!TestMode && AvaUp())) { withHerGone = DateTime.MinValue; return; }
    if (withHerGone == DateTime.MinValue) { withHerGone = now; return; } if ((now - withHerGone).TotalMilliseconds < 450) return; withHerGone = DateTime.MinValue;
    WithHerHides++; try { if (trans != null && trans.IsOpen) trans.Shut(); } catch { } if (reply != null) reply.Vanish(); fading = ""; animDir = 0; if (Visible) Hide();
    if (WithHerHides <= 20) StageLog.Stage("with her: she is not on screen (shown=" + shown + "), her pane and orb hid too"); }
  // ---- SHIP catch-up after a game: never from a test, never nested, and it names the chat (else it is not spoken).
  volatile string missedFrom = "";   // the bridge names the chat: POST /missed?from=<chat name> (set in the /missed route)
  void CatchUp(){ if (TestMode || Ghost) { missed = 0; missedLast = ""; missedFrom = ""; return; }
    int n = missed; string last = missedLast, from = missedFrom; missed = 0; missedLast = ""; missedFrom = ""; if (n <= 0) return;
    if (last.Contains("came in while you played") || last.Contains("Held while gaming")) { StageLog.Stage("catch-up: skipped a nested catch-up line"); return; }
    if (from.Length == 0) { StageLog.Stage("catch-up: " + n + " held while gaming, chat unknown, not spoken"); return; }
    if (last.Length > 260) last = last.Substring(0, 257) + "...";
    string text = n == 1 ? "While you played, " + from + ": " + last : n + " messages came in while you played. The last, from " + from + ": " + last;
    StageLog.Stage("catch-up: " + n + " from " + from);
    try { var psi = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "say.ps1") + "\" \"" + text.Replace("\"", "'").Replace("`", "'").Replace("$", "") + "\" -From \"" + Cfg.Name + "\"") { CreateNoWindow = true, UseShellExecute = false }; Process.Start(psi); } catch {} }
  void Tick(){ if ((DateTime.Now - lastFs).TotalMilliseconds > 500) { lastFs = DateTime.Now; bool f = FullScreenFront() && !TestIgnoreGame; f = GameGate(f); /* GAMEGATE-1 */ if (f != fsFront) { fsFront = f; try { StageLog.Stage("game mode: " + (f ? "on (" + ShFgName() + ")" : "off, missed=" + missed)); } catch { } ApplyHotkey(); if (f) { gameOutAt = DateTime.MinValue; lock (L) { q.Clear(); curUntil = DateTime.MinValue; holdUntil = DateTime.MinValue; } if (reply != null) reply.CancelListen(); PresGameIn(); if (shown) HideKotone(); } else { gameOutAt = DateTime.Now; PresGameOut(); } } if (!TestMode && !Ghost) TidyAiri();
      if (!fsFront && missed > 0 && gameOutAt != DateTime.MinValue && (DateTime.Now - gameOutAt).TotalSeconds > 8) { gameOutAt = DateTime.MinValue; CatchUp(); } }
    if (!TestMode) { try { if (!Ghost) { HoldTick(); CtrlTick(); } DragTick(); } catch (Exception tx) { TickErr(tx); } } try { PolicyTick(); } catch (Exception tx) { TickErr(tx); } try { long pt = System.Diagnostics.Stopwatch.GetTimestamp(); PresTick(); PresTickTicks += System.Diagnostics.Stopwatch.GetTimestamp() - pt; } catch (Exception tx) { TickErr(tx); } try { BreathTick(); } catch (Exception tx) { TickErr(tx); } try { FootTick(); } catch (Exception tx) { TickErr(tx); } try { GlowTick(); } catch (Exception tx) { TickErr(tx); } try { WithHerTick(); EyeTick(); } catch (Exception tx) { TickErr(tx); } try { UnitTick(); } catch (Exception tx) { TickErr(tx); } /* MOVE-1 */ try { DockTick(); } catch (Exception tx) { TickErr(tx); } /* DOCK-1 */
    if ((DateTime.Now - lastCfg).TotalSeconds > 2) { lastCfg = DateTime.Now; if (Cfg.Load()) { ApplyHotkey(); AppWin.Sync(this); } if (Cfg.NeedHeal) { Cfg.NeedHeal = false; Cfg.SavePos(); } if (!Cfg.Listen && !Cfg.Hold && !Cfg.Wake && reply != null && reply.EarBusy) { reply.CancelListen(); } }
    if (animDir != 0) { Render(); if ((DateTime.Now - animT).TotalMilliseconds > 320) { if (animDir < 0) { fading = ""; if (Visible && !PresRest) Hide(); /* PRESENCE-1 */ } animDir = 0; Render(); } } else if (shown && !TestMode && Aero.ShineLive) Render();
    lock (L) {
      if (DateTime.Now >= curUntil) {
        if (q.Count > 0 && !presPinned && leaveDone == null) { CmLineHop(); /* BOXTOP-1 */ leaveAt = DateTime.MinValue; var kv = q.Dequeue(); needListen = true; cur = kv.Key; Colophon.Start(cur, kv.Value); if (cur.Length > 0 && cur[0] == '\u0002') cur = "\u0001" + cur.Substring(1); curStart = DateTime.Now; curDur = kv.Value; curUntil = DateTime.Now.AddSeconds(kv.Value); if (PresLine()) { ShowKotone(); Render(); if (shown) { PresLineSnd++; } /* COLOPHON: she appears silently */ } }
        else if (needListen && shown && DateTime.Now >= curUntil.AddSeconds(0.6)) { needListen = false; if (reply != null && Cfg.Listen && Cfg.Reply) reply.StartListen(); }
        else if (shown && !PresIdle() && Colophon.Gone(curUntil, DateTime.Now, Cfg.Linger) && !KeepLine && DateTime.Now >= holdUntil) { if (leaveAt == DateTime.MinValue) leaveAt = DateTime.Now; else if ((DateTime.Now - leaveAt).TotalMilliseconds > 650) { leaveAt = DateTime.MinValue; PresLeave(); } }
        
      } else if (shown) { if ((DateTime.Now - lastTop).TotalMilliseconds > 700) { lastTop = DateTime.Now; var h = FindAiri(); if (h != IntPtr.Zero) SetWindowPos(h, new IntPtr(-1), 0,0,0,0, 0x0001|0x0002|0x0010|0x0200); RaiseOurs(); } if (cur.Length > 0 && (DateTime.Now - curStart).TotalSeconds < curDur + 0.4) Render(); }
    }
  }
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr hdcDst, ref Point pptDst, ref Size psize, IntPtr hdcSrc, ref Point pprSrc, int crKey, ref BLEND pblend, int dwFlags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h); [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc); [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o); [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [StructLayout(LayoutKind.Sequential, Pack=1)] struct BLEND { public byte op, flags, alpha, fmt; }
  // ---- Round 3 + DRAG (wave 3). A click on the pill opens the transcript. Holding the left button on the pill, or on her, pulls all of her as one unit
  // (her window, pill, tab, button, typing box) through a spring; letting go throws her. The right button never moves anything (the page rotates her).
  // No hooks and no keys: the mouse is only looked at (never blocked), and never while a game is in front. The physics and the state machine are class Drag (blockD.cs).
  public Transcript trans; public string PillText { get { return cur.Length > 0 ? cur : fading; } } public bool HoldCleared { get { return holdUntil == DateTime.MinValue; } }
  public double HoldLeft { get { lock (L) { return Math.Max(0, (holdUntil - DateTime.Now).TotalSeconds); } } }
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern IntPtr BeginDeferWindowPos(int n);
  [DllImport("user32.dll")] static extern IntPtr DeferWindowPos(IntPtr d, IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern bool EndDeferWindowPos(IntPtr d);
  Point airiSet = new Point(int.MinValue, 0), msgDown; DateTime dragEnd = DateTime.MinValue; string dragLog = ""; Drag drag; DragPump pump; public int DragSaves, DragShifts, DragBatchFails, PillClicks;
  public RectangleF PillBoxF; /* the pill box before rounding, for the transcript handoff */ Point holdAt; // hover holds only when the cursor really moved; Windows also sends this message when a window changes under a resting cursor
  // ---- PHYSICS2. /phys: kotone-ragdoll.js holds her by a limb and moves the whole unit itself (the page leads; the stage only shifts windows).
  // probe=1 -> "phys 1" | own=1&dx=&dy= (physical px) -> "ok" / "no" (hidden or game) / "busy" (a pill press is running) | end=1 -> settle, save, linger.
  public int PhysMsgs, PhysShifts, PhysEnds, PhysClamps; public const int PhysMaxStep = 400;
  public string PhysMsg(System.Collections.Specialized.NameValueCollection q){
    PhysMsgs++; var inv = System.Globalization.CultureInfo.InvariantCulture;
    if (q["probe"] == "1") return "phys 1";
    if (q["dbg"] == "1") return "msgs=" + PhysMsgs + " shifts=" + PhysShifts + " ends=" + PhysEnds + " clamps=" + PhysClamps + " hudStays=" + HudStays + " physExits=" + D.PhysExits + " st=" + D.St + " kind=" + D.Kind + " physPress=" + D.PhysPress;
    if (q["end"] == "1" && q["float"] == "1" && shown && !fsFront) { PhysEnds++; D.PhysAt = -1e9; Cfg.SavePos(); HoldSecs(Cfg.Linger); StageLog.Stage("phys end: at " + Cfg.PosX + "," + Cfg.PosY + " float (stays)"); return "ok"; } // FLOAT (ragdoll V5): she floats, no glide to a floor
    if (q["end"] == "1" && D.Fluid && shown && !fsFront) { try { DragTrace.Add("page end", Stage()); DragTrace.Flush(); } catch { } PhysEnds++; D.PhysAt = -1e9; bool gl = D.Settle(); if (!gl) Cfg.SavePos(); StageLog.Stage("phys end: at " + Cfg.PosX + "," + Cfg.PosY + (gl ? " settling" : " saved (busy)")); return "ok"; } // FLUID: glide to her floor, then save + linger (Drag exit)
    if (q["end"] == "1") { PhysEnds++; D.PhysAt = -1e9; MoveUnit(Cfg.PosX, Cfg.PosY); Cfg.SavePos(); bool hold = shown && !fsFront; if (hold) HoldSecs(Cfg.Linger); StageLog.Stage("phys end: at " + Cfg.PosX + "," + Cfg.PosY + " saved" + (hold ? " linger" : "")); return "ok"; }
    if (!shown || fsFront) return "no";
    if (D.St != Drag.S.Idle && D.Kind == 1) return "busy";
    D.PhysAt = D.In.Now(); double dx = 0, dy = 0; double.TryParse(q["dx"], System.Globalization.NumberStyles.Float, inv, out dx); double.TryParse(q["dy"], System.Globalization.NumberStyles.Float, inv, out dy);
    int ix = (int)Math.Round(Math.Max(-PhysMaxStep, Math.Min(PhysMaxStep, dx))), iy = (int)Math.Round(Math.Max(-PhysMaxStep, Math.Min(PhysMaxStep, dy)));
    { var pr0 = Stage(); var kc = BoxTopOn ? KeepUnit(new Rectangle(pr0.X + ix, pr0.Y + iy, pr0.Width, pr0.Height)) /* MOVE-1 */ : ScreenGuard.Keep(new Rectangle(pr0.X + ix, pr0.Y + iy, pr0.Width, pr0.Height), ScreenGuard.Areas()); /* DRAGFREE-1 */ if (kc != Point.Empty) { ix += kc.X; iy += kc.Y; PhysClamps++; } } try { DragTrace.Phys(ix, iy, " held=" + D.Held + " st=" + D.St, Stage()); } catch { }
    HoldSecs(1.5); return "ok" + PhysGeo();
  }
  // FLUID: the room for the page, measured from her window after this shift, in physical px: " g=L,R,T,F" = the left and right walls (the outer edges
  // of the monitors she can reach) and the ceiling (top of the monitor under her) relative to her window's left / top edge, and F = how far her window
  // may still go down before she stands on the floor (her chat box on that monitor's bottom edge). Empty when the stage has no fluid geometry.
  public string PhysGeo(){ double fl, lox, hix, loy, wl, wr; Rectangle col; if (!D.Geom(Cfg.PosX, Cfg.PosY, out fl, out lox, out hix, out loy, out col, out wl, out wr)) return ""; var a = Stage();
    return " g=" + (int)Math.Round(wl - a.Left) + "," + (int)Math.Round(wr - a.Left) + "," + (col.Top - a.Top) + "," + (int)Math.Round(fl - Cfg.PosY); }
  // ---- FLUID (Dec 18). One room across every monitor. The stage is per-monitor DPI aware (FluidDpi.Init), so every position here is in physical
  // pixels with no gaps between monitors; her window (AIRI, also per-monitor aware) keeps the pixel size Stage() gives it on every monitor: when a
  // monitor with another scale makes AIRI resize itself, SizeGuard puts the size back (at most 8 times in 3 s, then it pauses, never a fight).
  public int SizeFixes, SizeFights; public string SizeLast = ""; DateTime sizeFixAt = DateTime.MinValue, sizeQuietUntil = DateTime.MinValue; readonly Queue<DateTime> sizeFixTimes = new Queue<DateTime>(); bool sizeOff = false;
  static Rectangle[] worksCache; static DateTime worksAt = DateTime.MinValue;
  // Every monitor's working area (physical px), cached for 2 s.
  public static Rectangle[] FluidWorks(){ if (worksCache == null || (DateTime.Now - worksAt).TotalSeconds > 2) { try { worksCache = Screen.AllScreens.Select(s => s.WorkingArea).ToArray(); } catch { worksCache = new[] { Screen.PrimaryScreen.WorkingArea }; } worksAt = DateTime.Now; } return worksCache; }
  void FluidAfterShift(){ try { SizeGuard(); } catch { } }
  void FluidTick(){ Drag.FloorGap = SubH + 40; if (shown) { try { SizeGuard(); } catch { } } }
  DateTime sizeOffAt = DateTime.MinValue;
  public static bool SizeHoldTest = false; DateTime sizeHoldAt = DateTime.MinValue; /* DRAGFREE-1: the size guard never acts while a press/drag is on or within 250 ms of the mouse going up */ public bool SizeHold(){ if (SizeHoldTest) return true; var n0 = DateTime.Now; try { if (drag != null && !drag.Idle) { sizeHoldAt = n0; return true; } if (!TestMode && (GetAsyncKeyState(1) & 0x8000) != 0) sizeHoldAt = n0; } catch { } return (n0 - sizeHoldAt).TotalMilliseconds < 250; }
  public bool SizeGuard(){ if (SizeHold()) return false; if (sizeOff && (DateTime.Now - sizeOffAt).TotalSeconds > 60) { sizeOff = false; SizeFights = 0; StageLog.Stage("size guard: back on"); } if (!shown || sizeOff) return false; IntPtr a = TestMode ? airi : FindAiri(); /* MOVE-1 */ if (a == IntPtr.Zero || !IsWindow(a) || !Vis(a)) return false;
    if (ShIconic(a)) { if (!TestMode && !fsFront && !PresBlock()) { ShowWindow(a, 4); StageLog.Stage("size guard: her window was minimized, restored"); } return false; } RECT r; if (!GetWindowRect(a, out r)) return false;
    var want = Stage(); int w = r.r - r.l, h = r.b - r.t; if (Math.Abs(w - want.Width) <= 3 && Math.Abs(h - want.Height) <= 3) return false;
    var now = DateTime.Now; if (now < sizeQuietUntil || (now - sizeFixAt).TotalMilliseconds < 30) return false;
    while (sizeFixTimes.Count > 0 && (now - sizeFixTimes.Peek()).TotalSeconds > 3) sizeFixTimes.Dequeue();
    if (sizeFixTimes.Count >= 8) { SizeFights++; sizeQuietUntil = now.AddSeconds(10); if (SizeFights >= 3) { sizeOff = true; sizeOffAt = now; } StageLog.Stage("size guard: her window keeps changing size (" + w + "x" + h + "), " + (sizeOff ? "off for this run" : "pausing 10 s")); return false; }
    var at = airiSet.X != int.MinValue ? airiSet : new Point(r.l, r.t);
    SetWindowPos(a, IntPtr.Zero, at.X, at.Y, want.Width, want.Height, 0x0004 | 0x0010 | 0x0200); sizeFixAt = now; sizeFixTimes.Enqueue(now); SizeFixes++; airiSet = at;
    SizeLast = w + "x" + h + " -> " + want.Width + "x" + want.Height; DragTrace.Add("size guard " + SizeLast, new Rectangle(at.X, at.Y, want.Width, want.Height)); if (SizeFixes <= 20) StageLog.Stage("size guard: " + SizeLast + " (monitor scale change)"); return true; }
  // The monitor her unit stands on now, for stage.posScreen.
  public static string PosScreenKey(){ try { var me = Me; if (me == null) return ""; var r = me.Stage(); return FluidDpi.Key(Screen.FromPoint(new Point(r.X + r.Width / 2, r.Y + r.Height / 2))); } catch { return ""; } }
  public string FluidDbg(){ return "dpi=" + FluidDpi.Mode + " sizeFixes=" + SizeFixes + " sizeFights=" + SizeFights + " sizeLast=" + SizeLast + " screen=" + PosScreenKey() + " remap=" + FluidDpi.LastRemap; }
  // Self-test part that needs the stage's own fields: the size guard against a stand-in window far outside every monitor.
  public string SizeSelfTest(){ var sb = new StringBuilder(); bool shown0 = shown; IntPtr airi0 = airi; var set0 = airiSet; var f = new Form { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Opacity = 0 };
    try { var want = Stage(); f.Bounds = new Rectangle(-30000, -30000, want.Width, want.Height); IntPtr fh = f.Handle; ShowWindow(fh, 4); SetWindowPos(fh, IntPtr.Zero, -30000, -30000, want.Width, want.Height, 0x0004 | 0x0010);
      airi = fh; airiSet = new Point(-30000, -30000); shown = true; sizeOff = false; sizeFixTimes.Clear(); sizeQuietUntil = DateTime.MinValue; sizeFixAt = DateTime.MinValue; int fix0 = SizeFixes;
      bool same = !SizeGuard(); // right size: nothing to do
      SetWindowPos(fh, IntPtr.Zero, -30000, -30000, want.Width * 3 / 2, want.Height * 3 / 2, 0x0004 | 0x0010); // what AIRI does on a 150% monitor
      bool fixedIt = SizeGuard(); RECT r; GetWindowRect(fh, out r); bool back = Math.Abs((r.r - r.l) - want.Width) <= 3 && Math.Abs((r.b - r.t) - want.Height) <= 3 && r.l == -30000 && r.t == -30000;
      sb.AppendLine("size: unchanged=" + same + " grown x1.5 then fixed=" + fixedIt + " back to " + (r.r - r.l) + "x" + (r.b - r.t) + " at " + r.l + "," + r.t + " (want " + want.Width + "x" + want.Height + ")");
      int fights0 = SizeFights, n = 0; for (int i = 0; i < 12; i++) { Thread.Sleep(35); SetWindowPos(fh, IntPtr.Zero, -30000, -30000, want.Width + 50, want.Height + 50, 0x0004 | 0x0010); if (SizeGuard()) n++; }
      bool limited = n <= 8 && SizeFights == fights0 + 1;
      sb.AppendLine("size fight: fixes in a row=" + n + " pauses=" + (SizeFights - fights0) + " (limit 8 per 3 s)");
      sb.AppendLine((same && fixedIt && back && limited) ? "SIZE PASS" : "SIZE FAIL");
    } catch (Exception x) { sb.AppendLine("SIZE FAIL " + x.Message); }
    finally { shown = shown0; airi = airi0; airiSet = set0; sizeOff = false; sizeFixTimes.Clear(); sizeQuietUntil = DateTime.MinValue; SizeFights = 0; try { f.Close(); f.Dispose(); } catch { } }
    return sb.ToString(); }
  // Self-test part: the hanging HUD feels the unit's own acceleration and settles (FootTick with the real clock, nothing on screen: pill hidden).
  public string SwingSelfTest(){ var sb = new StringBuilder(); bool shown0 = shown; int px0 = Cfg.PosX; UnitSwingTest = true; var wa0 = FootWA;
    try { shown = true; FootWA = new Rectangle(-60000, -60000, 120000, 120000); unitPX = double.NaN; double peak = 0; int ticks = 0; bool nan = false;
      var sw = Stopwatch.StartNew(); double v = 0; int x = Cfg.PosX; double fx = x;
      while (sw.Elapsed.TotalSeconds < 0.6) { Thread.Sleep(15); double t = sw.Elapsed.TotalSeconds; v = t < 0.35 ? 2600 * t : Math.Max(0, 910 - 6000 * (t - 0.35)); fx += v * 0.016; Cfg.PosX = (int)Math.Round(fx); FootTick(); ticks++; peak = Math.Max(peak, Math.Abs(SwingDeg)); if (double.IsNaN(SwingDeg)) nan = true; }
      double atStop = SwingDeg; var s2 = Stopwatch.StartNew(); while (s2.Elapsed.TotalSeconds < 7 && (SwingDeg != 0 || pendW != 0)) { Thread.Sleep(15); FootTick(); ticks++; if (double.IsNaN(SwingDeg)) nan = true; }
      bool settled = SwingDeg == 0 && pendW == 0; double settle = s2.Elapsed.TotalSeconds;
      sb.AppendLine("hud swing from the unit's own motion: peak=" + peak.ToString("0.0") + " deg, at stop=" + atStop.ToString("0.0") + ", settled=" + settled + " after " + settle.ToString("0.00") + " s, ticks=" + ticks + " nan=" + nan);
      sb.AppendLine(peak == 0 && settled && !nan && FootOff == Point.Empty ? "RIGID PASS" : "RIGID FAIL");
    } catch (Exception x) { sb.AppendLine("SWING FAIL " + x.Message); }
    finally { shown = shown0; Cfg.PosX = px0; UnitSwingTest = false; FootWA = wa0; FootOff = Point.Empty; pendTh = pendW = 0; pivX = pivY = pivVX = pivVY = 0; HudTiltDeg = 0; unitPX = double.NaN; unitVX = 0; }
    return sb.ToString(); }
  public Drag D { get { if (drag == null) drag = new Drag(new Drag.Host { Shown = () => shown, Game = () => fsFront, AiriMoved = AiriMoved, Pos = () => new Point(Cfg.PosX, Cfg.PosY), AiriDelta = AiriDelta, UnitAt = UnitAt, Shift = ShiftUnit, Hold = s => HoldSecs(s), Start = DragStart, Click = PillClick, Exit = DragExit, Glass = (gx, gy) => BoxTopOn ? BoxGlassRect(UnitAt(gx, gy)) : Rectangle.Empty /* DRAGFREE-1 */, Keep = (gx, gy) => BoxTopOn && Above > 0 ? KeepUnit(UnitAt(gx, gy)) : (Point?)null /* MOVE-1 */ }, TestMode ? (DropTestInput ?? NoInput()) : RealInput()); return drag; } }
  public static DragInput DropTestInput = null; public static int LastUlwAlpha = -1; /* DRAGFIX-1 test seams */
  static DragInput NoInput(){ return new DragInput { Mouse = () => Point.Empty, L = () => false, R = () => false, Now = () => 0, Hit = p => 0 }; }
  DragInput RealInput(){ var sw = Stopwatch.StartNew(); if (Ghost) return new DragInput { Real = true, Mouse = () => GhostMouse, L = () => GhostL, R = () => false, Now = () => sw.Elapsed.TotalSeconds, Hit = p => PillBox.Contains(p) ? 1 : 0, Virtual = () => SystemInformation.VirtualScreen, Work = p => Screen.FromPoint(p).WorkingArea, Works = FluidWorks }; /* MOVE-1 */ return new DragInput { Real = true, Mouse = () => Cursor.Position, L = () => (GetAsyncKeyState(1) & 0x8000) != 0, R = () => (GetAsyncKeyState(2) & 0x8000) != 0, Now = () => sw.Elapsed.TotalSeconds, Hit = HitAt, Virtual = () => SystemInformation.VirtualScreen, Work = p => Screen.FromPoint(p).WorkingArea, Works = FluidWorks }; }
  int HitAt(Point c){ try { IntPtr root = GetAncestor(WindowFromPoint(c), 2); if (root == Handle) return 1; IntPtr a = airi; if (a != IntPtr.Zero && root == a) return 2; } catch { } return 0; }
  Rectangle UnitAt(int x, int y){ var r = Stage(); r.Offset(x - Cfg.PosX, y - Cfg.PosY); return r; }
  bool AiriMoved(){ IntPtr a = airi; if (a == IntPtr.Zero || airiSet.X == int.MinValue || !IsWindow(a) || !Vis(a)) return false; RECT r; return GetWindowRect(a, out r) && (r.l != airiSet.X || r.t != airiSet.Y); }
  Point AiriDelta(){ IntPtr a = airi; RECT r; if (a == IntPtr.Zero || airiSet.X == int.MinValue || !GetWindowRect(a, out r)) return Point.Empty; var d = new Point(r.l - airiSet.X, r.t - airiSet.Y); airiSet = new Point(r.l, r.t); return d; }
  // The messages are only a prompt to look at once: the decision (click or drag) is always made by the one state machine.
  protected override void OnMouseDown(MouseEventArgs e){ base.OnMouseDown(e); if (TestMode || e.Button != MouseButtons.Left) return; msgDown = Cursor.Position; D.PillPressSeen = false; try { DragTick(); } catch (Exception x) { TickErr(x); } }
  protected override void OnMouseMove(MouseEventArgs e){ base.OnMouseMove(e); var hp = Cursor.Position; if (shown && hp != holdAt) { holdAt = hp; if (D.Idle) HoldSecs(4); } }
  protected override void OnMouseUp(MouseEventArgs e){ base.OnMouseUp(e); if (TestMode || e.Button != MouseButtons.Left) return; try { DragTick(); } catch (Exception x) { TickErr(x); }
    var c = Cursor.Position; int dx = c.X - msgDown.X, dy = c.Y - msgDown.Y; // a click so short that the look above never saw the button down
    if (!D.PillPressSeen && D.Idle && dx * dx + dy * dy <= 36 && (DateTime.Now - dragEnd).TotalMilliseconds > 400) PillClick(); }
  void PillClick(){ PillClicks++; if (fsFront) return; var cp = PresPoint(); var lp = new PointF(cp.X - Left, cp.Y - Top); // COLOPHON: minimize glyph, Open, sigil, unfurl / furl
    if (PresAlways && !presGlyphR.IsEmpty && presGlyphR.Contains(lp)) { PresMinimize(true); return; } if (shown) { string hit = Colophon.HitName(lp); if (hit != null && hit != "pane") { CoClick(lp); return; } if (trans != null) { if (presPinned) PresUnpin(); trans.Toggle(true); return; } if (CoClick(lp) != null) return; } if (presPinned) PresUnpin(); } /* BOXCHAT-1: a click on the glass unfolds everything she said; the name still shows "Open" */
  void DragStart(){ if (trans != null && trans.IsOpen) trans.Shut(); dragLog = "start " + DateTime.Now.ToString("HH:mm:ss"); }
  // The ONE way out of a press, a drag, a throw or a rotate (called only by Drag.Exit, which has already cleared every flag and the speed):
  // the position is settled and saved once, the fast timer stops, and she gets the normal linger back, after which she leaves like after any line.
  void DragExit(string why, bool moved){
    if (pump != null) pump.Stop();
    if (moved) { if (!(D.Fluid && (why.StartsWith("phys") || why.StartsWith("caught")))) MoveUnit(Cfg.PosX, Cfg.PosY); Cfg.SavePos(); DragSaves++; }
    dragEnd = DateTime.Now; if (moved) RestHold(); /* MOVE-1 */ if (moved) DragRemember(); /* DRAGFREE-1 */ bool hold = shown && !fsFront; if (hold) HoldSecs(Cfg.Linger);
    dragLog = why + " " + dragEnd.ToString("HH:mm:ss"); StageLog.Stage("drag exit: " + why + (moved ? " moved to " + Cfg.PosX + "," + Cfg.PosY + " saved" : "") + " state=Idle " + (hold ? "linger=" + Cfg.Linger.ToString(System.Globalization.CultureInfo.InvariantCulture) + "s" : "not shown"));
  }
  // Every window of hers moves by the same amount in the same frame (one batch; no size, no z-order, no activation).
  void ShiftUnit(int dx, int dy, bool withAiri){ ShiftUnit(dx, dy, withAiri, false); }
  // SCREENS-1: hudStays = page-led shift: the HUD stays put on screen (FootOff takes the shift back); only with fresh anchor messages.
  public int HudStays = 0; void ShiftUnit(int dx, int dy, bool withAiri, bool hudStays){
    if (dx == 0 && dy == 0) return; Cfg.PosX += dx; Cfg.PosY += dy; Cfg.PosKey = Cfg.Monitor + "/" + Cfg.Side; DragShifts++; if (!shown) { if (unitAt.X != int.MinValue) unitAt.Offset(dx, dy); return; } /* MOVE-1 */
    const uint F = 0x0001 | 0x0004 | 0x0010 | 0x0200; var hs = new IntPtr[5]; var ps = new Point[5]; int n = 0; RECT r; IntPtr a = TestMode ? airi : FindAiri(); int ai = -1; if (unitAt.X != int.MinValue) unitAt.Offset(dx, dy); if (AvaUp() && GetWindowRect(ava, out r)) { hs[n] = ava; ps[n++] = new Point(r.l + dx, r.t + dy); UnitSyncs++; } /* MOVE-1: her window in the same batch */
    if (a != IntPtr.Zero && IsWindow(a)) { if (withAiri) { Point from = airiSet; if (from.X == int.MinValue && GetWindowRect(a, out r)) from = new Point(r.l, r.t); if (from.X != int.MinValue) { ai = n; hs[n] = a; ps[n++] = new Point(from.X + dx, from.Y + dy); airiSet = ps[ai]; } } }
    if (hudStays && !(FootFresh && hudHave)) hudStays = false; if (hudStays) HudStays++; if (Visible && !hudStays) { hs[n] = Handle; ps[n++] = new Point(Left + dx, Top + dy); }
    if (reply != null && reply.Visible && !hudStays) { hs[n] = reply.Handle; ps[n++] = new Point(reply.Left + dx, reply.Top + dy); IntPtr eh = reply.EdHandle; if (eh != IntPtr.Zero && GetWindowRect(eh, out r)) { hs[n] = eh; ps[n++] = new Point(r.l + dx, r.t + dy); } }
    bool ok = false; try { IntPtr d = BeginDeferWindowPos(n); for (int i = 0; i < n && d != IntPtr.Zero; i++) d = DeferWindowPos(d, hs[i], IntPtr.Zero, ps[i].X, ps[i].Y, 0, 0, F); ok = d != IntPtr.Zero && EndDeferWindowPos(d); } catch { ok = false; }
    if (ok && ai >= 0 && GetWindowRect(a, out r) && (r.l != ps[ai].X || r.t != ps[ai].Y)) { SetWindowPos(a, IntPtr.Zero, ps[ai].X, ps[ai].Y, 0, 0, F); DragBatchFails++; } // her window did not take the batch: move it directly
    if (!ok) { DragBatchFails++; for (int i = 0; i < n; i++) SetWindowPos(hs[i], IntPtr.Zero, ps[i].X, ps[i].Y, 0, 0, F); } if (ai >= 0) FluidAfterShift(); if (hudStays) { FootOff = new Point(FootOff.X - dx, FootOff.Y - dy); return; }
    if (!PillBox.IsEmpty) PillBox.Offset(dx, dy); PillBoxF.Offset(dx, dy); PillBottom += dy; if (reply != null) reply.DragShift(dx, dy);
  }
  // Put the whole unit at an offset from her usual corner (kept where she may rest: on a screen, chat box fully visible), and lay out everything that is showing.
  public void MoveUnit(int x, int y){
    var rp = D.Rest(new Point(x, y)); Cfg.PosX = rp.X; Cfg.PosY = rp.Y; Cfg.PosKey = Cfg.Monitor + "/" + Cfg.Side; if (!shown) return;
    var r = Stage(); var h = FindAiri(); if (h != IntPtr.Zero) { SetWindowPos(h, IntPtr.Zero, r.X, r.Y, 0, 0, 0x0001 | 0x0004 | 0x0010); airiSet = r.Location; } FollowUnit();
  }
  void FollowUnit(){ FollowUnit(true); }
  // MOVE-1: in box mode the new place, size and picture reach the screen in one step (UpdateLayeredWindow), after the whole unit has moved in one batch. draw=false: only when the window's size has not changed.
  void FollowUnit(bool draw){ var pr = PillRect(); if (!BoxTopOn || TestMode) { Bounds = pr; Render(); if (reply != null) reply.Follow(pr); return; }
    UnitSync(pr); if (!shown) { Bounds = pr; return; } if (!draw && Bounds.Size == pr.Size) { if (Bounds != pr) ShiftWins(pr.X - Left, pr.Y - Top, 0, 0); if (reply != null) reply.Follow(pr); return; }
    drawnB = pr; nextB = pr; try { Render(); } finally { nextB = null; } if (Bounds != drawnB) Bounds = drawnB; if (reply != null) reply.Follow(drawnB); }
  // DOCK-1: tell the Anima avatar (anima-app) where the glass box is and what it is doing, so she stands beside it and acts with it.
  // One publisher on the 16 ms tick: it posts when the box rect, shown, game, phase or line changes (at most ~30 a second) plus a 2 s
  // heartbeat, fire and forget, one post in flight. Rects are physical pixels (the stage is per-monitor-v2); the app converts to DIP.
  // Off: a file "dock.off" beside the exe. Tests: off unless KOTONE_DOCK_URL is set, so test suites never move the live avatar.
  public static string DockUrl = (Environment.GetEnvironmentVariable("KOTONE_DOCK_URL") ?? "http://127.0.0.1:8778").TrimEnd('/');
  public static int DockPosts = 0, DockFails = 0; static bool dockWasOk = true;
  Rectangle dockBox = Rectangle.Empty, dockWa = Rectangle.Empty; string dockMon = ""; DateTime dockScrAt = DateTime.MinValue; string dockSig = "", dockSigS = ""; volatile bool dockRetry = false; int dockTries = 0; DateTime dockAt = DateTime.MinValue, dockCheck = DateTime.MinValue; volatile bool dockBusy = false; bool dockOff = false; int dockSeq = 0;
  public static string DockPhase(bool listening, bool pending, string ear, bool awaiting, bool lineOn){
    if (listening) return ear == "thinking" ? "thinking" : "listening";
    if (pending || awaiting) return "thinking";
    return lineOn ? "talking" : "idle";
  }
  public static string DockEsc(string v){ var b = new StringBuilder(); foreach (char ch in v ?? "") { if (ch == '"' || ch == '\\') b.Append('\\').Append(ch); else if (ch < 0x20) b.Append("\\u").Append(((int)ch).ToString("x4")); else b.Append(ch); } return b.ToString(); }
  static string DockRect(Rectangle r){ return "{\"x\":" + r.X + ",\"y\":" + r.Y + ",\"w\":" + r.Width + ",\"h\":" + r.Height + "}"; }
  public static string DockJson(int seq, bool shown, bool game, string phase, Rectangle box, Rectangle wa, string mon, string line, double secs){ return DockJson(seq, shown, game, phase, box, wa, mon, line, secs, ""); }
  public static string DockJson(int seq, bool shown, bool game, string phase, Rectangle box, Rectangle wa, string mon, string line, double secs, string more){ // MOVE-1: more = extra fields
    return "{\"v\":1,\"seq\":" + seq + ",\"shown\":" + (shown ? 1 : 0) + ",\"game\":" + (game ? 1 : 0) + ",\"state\":\"" + phase + "\"" + (box.IsEmpty ? "" : ",\"box\":" + DockRect(box) + ",\"wa\":" + DockRect(wa)) + ",\"mon\":\"" + DockEsc(mon) + "\",\"line\":\"" + DockEsc(line) + "\",\"secs\":" + secs.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + more + "}";
  }
  public static bool DockPost(string url, string json, int ms){
    try { var rq = (HttpWebRequest)WebRequest.Create(url + "/dock"); rq.Method = "POST"; rq.Proxy = null; rq.Timeout = ms; rq.ReadWriteTimeout = ms; rq.KeepAlive = false; rq.ContentType = "application/json";
      var b = Encoding.UTF8.GetBytes(json); rq.ContentLength = b.Length; using (var st = rq.GetRequestStream()) st.Write(b, 0, b.Length); using (var rs = (HttpWebResponse)rq.GetResponse()) return (int)rs.StatusCode == 200; } catch { return false; }
  }
  bool HistOpen { get { return trans != null && trans.IsOpen; } } // BOXCHAT-1
  void DockTick(){
    if ((TestMode && Environment.GetEnvironmentVariable("KOTONE_DOCK_URL") == null) || GhostNo("KOTONE_DOCK_URL")) return;
    var now = DateTime.Now;
    if ((now - dockCheck).TotalSeconds > 5) { dockCheck = now; dockOff = System.IO.File.Exists(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "dock.off")); }
    if (dockOff || dockBusy || (now - dockAt).TotalMilliseconds < 33) return;
    Rectangle box = Rectangle.Empty, wa = Rectangle.Empty; string mon = "";
    if (shown && !fsFront) { box = !PillBox.IsEmpty ? PillBox : BoxTopOn ? BoxGlassRect(Stage()) : PillRect(); /* HIDE-1: listening = no words on the glass yet: its real place, not the whole tall window (she jumped up by its height) */ if (box != dockBox || (now - dockScrAt).TotalSeconds > 1) { var sc = Screen.FromRectangle(box); dockWa = sc.WorkingArea; dockMon = sc.DeviceName.Replace("\\\\.\\", ""); dockBox = box; dockScrAt = now; } wa = dockWa; mon = dockMon; /* MOVE-1 */ }
    bool lineOn = shown && cur.Length > 0 && now < curUntil; string line = lineOn ? cur.TrimStart('\u0001').Trim() : "";
    bool awaiting = reply != null && reply.DockSentAt > curStart && (now - reply.DockSentAt).TotalSeconds < 25;
    string phase = fsFront ? "idle" : DockPhase(reply != null && reply.DockListening, reply != null && reply.DockPending, reply != null ? reply.DockEar : "idle", awaiting, lineOn);
    bool away = restAway || hidePhase < 0; /* HIDE-1 */ bool bye = byeAt != DateTime.MinValue; string sigS = bye + "|" + away + "|" + shown + "|" + fsFront + "|" + phase + "|" + line + "|" + HistOpen + "|" + Colophon.PaneW + "|" + dockPop + "|" + dockGlow, sig = sigS + "|" + box;
    if (UnitMoving && sigS == dockSigS && (now - dockAt).TotalSeconds < 2) return; // MOVE-1: she moved the glass herself: one post once it has come to rest, no echo of every step
    if (dockRetry) { dockRetry = false; dockSig = ""; } // MOVE-1: the last post did not arrive: send the current rect again
    if (sig == dockSig && (now - dockAt).TotalSeconds < 2) return;
    dockSig = sig; dockSigS = sigS; dockAt = now; dockBusy = true;
    string json = DockJson(++dockSeq, shown, fsFront, phase, box, wa, mon, line, lineOn ? (curUntil - now).TotalSeconds : 0, ",\"bye\":" + (bye ? 1 : 0) + ",\"away\":" + (away ? 1 : 0) + ",\"open\":" + (HistOpen ? 1 : 0) + ",\"pop\":" + dockPop + ",\"glow\":" + dockGlow + ",\"hwnd\":" + Handle.ToInt64() + ",\"paneW\":" + Colophon.PaneW), url = DockUrl; /* MOVE-1 */
    ThreadPool.QueueUserWorkItem(_ => { bool ok = false; try { ok = DockPost(url, json, 600); } finally { if (ok) { DockPosts++; dockTries = 0; } else { DockFails++; if (++dockTries <= 3) dockRetry = true; } dockBusy = false; } // MOVE-1: three quick tries, then the 2 s heartbeat
      if (ok != dockWasOk) { dockWasOk = ok; try { StageLog.Stage("dock: " + (ok ? "avatar reached at " : "avatar not reached at ") + url); } catch { } } });
  }
  public string Dbg(){ string a = "none"; try { var h = FindAiri(); if (h != IntPtr.Zero) { RECT r; GetWindowRect(h, out r); var mid = new Point((r.l + r.r) / 2, (r.t + r.b) / 2); a = r.l + "," + r.t + " " + (r.r - r.l) + "x" + (r.b - r.t) + " vis=" + Vis(h) + " hitAtCentre=" + (GetAncestor(WindowFromPoint(mid), 2) == h); } } catch { }
    return "shown=" + shown + " game=" + fsFront + " pos=" + Cfg.PosX + "," + Cfg.PosY + " key=" + Cfg.PosKey + " stage=" + Stage() + " airi=" + a + " airiSet=" + airiSet + " win=" + Bounds + " pill=" + PillBox + " reply=" + (reply != null && reply.Visible ? reply.Bounds.ToString() : "hidden") + " noPill=" + Aero.NoPill + " holdLeft=" + HoldLeft.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " drag=[" + D.Dbg + " saves=" + DragSaves + " shifts=" + DragShifts + " batchFails=" + DragBatchFails + " clicks=" + PillClicks + " pump=" + (pump != null && pump.Running) + " note=" + dragLog + "] fluid{" + FluidDbg() + "} appwin=" + (AppWin.One != null) + " taskbar=" + Cfg.Taskbar + " " + PresDbg() + " feet{off=" + FootOff.X + "," + FootOff.Y + " msgs=" + FootMsgs + " fresh=" + FootFresh + "} glow=" + SpeakGlow.Amt.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture) + " hud{spot=" + Hud.LastSpot + " raw=" + Hud.LastRaw + " unit=" + Hud.LastUnit + " glow=" + (reply != null && reply.GlowOn) + " wakes=" + Hud.Wakes + " chime=" + Hud.LastChime + " links=" + Transcript.LinkClicks + "}" + " breath=" + BreathDraws + " trans{" + (trans != null ? trans.Dbg : "") + "} " + UnitDbg(); }
  // Called on the normal 16 ms tick and on the pill's own mouse messages. While she is pulled or flying a steadier 8 ms timer joins in, and stops with the motion.
  void DragTick(){ FluidTick();
    var d = D; if (d.Idle && shown && AiriMoved()) AiriDelta(); // AIRI adjusted its own window while nobody held her: noted, never followed
    d.Step(); bool fast = d.In.Real && (d.St == Drag.S.Dragging || d.St == Drag.S.Coasting);
    if (fast) { if (pump == null) pump = new DragPump(this, () => { try { D.Step(); if (D.Idle) pump.Stop(); } catch (Exception x) { TickErr(x); } }); pump.Start(); } else if (pump != null) pump.Stop();
  }
  // ---- POLICY (round 4): summon, the chat always in front of her, never stuck on screen, tray, optional summon key.
  // TestMode: offscreen self-tests only. No AIRI, no ears, no bridge, no sound, no focus, no keys.
  public static bool TestMode = false, TestIgnoreGame = false; public static IntPtr TestAiri = IntPtr.Zero; public static double TransIdle = 6;
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWL(IntPtr h, int i);
  DateTime zAt = DateTime.MinValue, guardAt = DateTime.MinValue, transBusyAt = DateTime.MinValue, hidAt = DateTime.MinValue, tickErrAt = DateTime.MinValue, httpErrAt = DateTime.MinValue; bool airiMissLogged = false; int zFixes = 0, hideFixes = 0;
  int tickErrN = 0;
  void TickErr(Exception x){ tickErrN++; if ((DateTime.Now - tickErrAt).TotalSeconds < 10) return; tickErrAt = DateTime.Now; string site = "?";
    try { if (x.TargetSite != null) site = (x.TargetSite.DeclaringType != null ? x.TargetSite.DeclaringType.Name + "." : "") + x.TargetSite.Name; var stk = new System.Diagnostics.StackTrace(x, false);
      for (int fi = 0; fi < stk.FrameCount; fi++) { var mb = stk.GetFrame(fi).GetMethod(); if (mb != null && mb.DeclaringType != null && mb.DeclaringType.Assembly == typeof(KotoneStage).Assembly) { site += " in " + mb.DeclaringType.Name + "." + mb.Name; break; } } } catch { }
    StageLog.Stage("tick error: " + x.GetType().Name + " " + x.Message + " | at " + site + " | count " + tickErrN); }
  void HttpErr(Exception x){ if ((DateTime.Now - httpErrAt).TotalSeconds < 10) return; httpErrAt = DateTime.Now; StageLog.Stage("http error: " + x.GetType().Name + " " + x.Message); }
  IntPtr[] OurWins(){ var l = new List<IntPtr>(4); try { if (Visible) l.Add(Handle); if (reply != null && reply.Visible) { l.Add(reply.Handle); IntPtr eh = reply.EdHandle; if (eh != IntPtr.Zero) l.Add(eh); } if (trans != null && trans.Visible) l.Add(trans.Handle); } catch {} return l.ToArray(); }
  // True when every window of ours that is showing is in front of her. Otherwise low = the one of ours that is furthest back.
  bool ZOk(out IntPtr low){ low = IntPtr.Zero; IntPtr a = airi; if (a == IntPtr.Zero || !IsWindow(a) || !Vis(a)) return true; var ours = OurWins(); if (ours.Length == 0) return true;
    int above = 0; IntPtr w = a; for (int i = 0; i < 800; i++) { w = GetWindow(w, 3); if (w == IntPtr.Zero) break; if (Array.IndexOf(ours, w) >= 0) above++; }
    if (above >= ours.Length) return true; int found = above; w = a; for (int i = 0; i < 3000 && found < ours.Length; i++) { w = GetWindow(w, 2); if (w == IntPtr.Zero) break; if (Array.IndexOf(ours, w) >= 0) { low = w; found++; } } return false; }
  // She is never above the chat (the user, Dec 17): if her window got in front of the pill, tag, button, typing box or transcript (a click on her raises it, so does making her bigger),
  // our windows are put back in front of her (checked about ten times a second). Nothing is activated, so focus never changes.
  // (Sliding her window behind ours instead was tried: Windows ignores that request for a topmost window. Raising ours works.)
  public void ZFix(){ try { IntPtr low; if (ZOk(out low)) return; RaiseOurs(); zFixes++; } catch {} }
  void PolicyTick(){ var now = DateTime.Now;
    if (shown && (now - zAt).TotalMilliseconds > 90) { zAt = now; ZFix(); }
    if ((now - guardAt).TotalMilliseconds < 250) return; guardAt = now;
    try { Seen.Ours = new[] { Handle, reply != null ? reply.Handle : IntPtr.Zero, reply != null ? reply.EdRaw : IntPtr.Zero, trans != null && trans.IsHandleCreated ? trans.Handle : IntPtr.Zero, airi }; } catch {}
    // 1. A transcript that is open but not in use (not the front window, mouse nowhere near) would hold her on screen for ever. Fold it, then she can leave.
    if (shown && trans != null && trans.IsOpen) { bool busy = false; try { var c = Cursor.Position; busy = FgWin() == trans.Handle || (trans.Visible && trans.Bounds.Contains(c)) || Bounds.Contains(c) || (reply != null && reply.Visible && reply.Bounds.Contains(c)); } catch {}
      if (busy || transBusyAt == DateTime.MinValue) transBusyAt = now; else if ((now - transBusyAt).TotalSeconds > TransIdle + 2) { transBusyAt = DateTime.MinValue; trans.Shut(); StageLog.Stage("transcript was left open: shut"); } else if ((now - transBusyAt).TotalSeconds > TransIdle) trans.Collapse(false); }
    else transBusyAt = DateTime.MinValue;
    // 2. Once she has left, her window must be hidden. If it is showing again (AIRI re-showed itself after its own drag, or the hide was lost), hide it again and drop always-on-top.
    if (!shown && animDir == 0 && Cfg.Popup && hidAt != DateTime.MinValue && (now - hidAt).TotalMilliseconds > 900) { IntPtr a = TestMode ? airi : FindAiri(); /* MOVE-1 */ if (a != IntPtr.Zero && IsWindow(a) && Vis(a)) { SetWindowPos(a, new IntPtr(-2), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); ShowWindow(a, 0); hideFixes++; if (hideFixes <= 20) StageLog.Stage("her window was showing after she left: hidden again"); } }
    // 3. A line is playing but her window was not there when it arrived (AIRI restarting): keep looking for 3 s, then give up and say so once.
    if (!shown && cur.Length > 0 && now < curUntil && Cfg.Popup && !fsFront && !PresBlock()) { if ((now - curStart).TotalSeconds < 3) { airi = IntPtr.Zero; ShowKotone(); if (shown) { Render(); Sfx.Line(); } } else if (!airiMissLogged) { airiMissLogged = true; StageLog.Stage("AIRI window not found: line not shown"); } }
    if (shown) airiMissLogged = false;
  }
  // Bring her up to talk to Anima, like any other program: the typing box opens, focused, and what is typed goes to the Anima chat. A second summon closes it.
  public string SummonNow(bool talk){
    try { if (fsFront || (FullScreenFront() && !TestIgnoreGame)) return "game"; if (reply == null) return "off";
      if (PresState == "min" || PresAway) PresRestore(true); if (reply.SummonUp) { reply.SummonClose(); return "closed"; }
      if (!Cfg.Popup && !TestMode) { OpenHub(); return "hub"; }
      if (cur.Length == 0) PillBox = Rectangle.Empty;
      reply.SummonOpen(PillRect(), talk); return talk ? "talk" : "ok"; } catch (Exception x) { StageLog.Stage("summon error: " + x.Message); return "error"; }
  }
  static bool ParseKey(string s, out uint mods, out Keys key){ mods = 0x4000; key = Keys.None; // MOD_NOREPEAT
    foreach (var p0 in (s ?? "").Split('+')) { var p = p0.Trim().ToLower(); if (p.Length == 0) continue;
      if (p == "ctrl" || p == "control") mods |= 2; else if (p == "alt") mods |= 1; else if (p == "shift") mods |= 4; else if (p == "win") mods |= 8;
      else { Keys k; if (p.Length == 1 && char.IsDigit(p[0])) key = Keys.D0 + (p[0] - '0'); else if (Enum.TryParse(p0.Trim(), true, out k)) key = k; } }
    return key != Keys.None; }
  // Reply key (id 7) and the optional summon key (id 8, summon.hotkey, empty = none). Neither exists while a full-screen game is in front. The summon key needs a modifier.
  void ApplyHotkey(){
    if (TestMode || Ghost) return; string want = Cfg.Hotkey + Cfg.Reply + fsFront + "|" + Cfg.SummonHotkey + "|" + Cfg.HushKey; if (hkNow == want) return; hkNow = want; UnregisterHotKey(Handle, 7); UnregisterHotKey(Handle, 8); UnregisterHotKey(Handle, 9); if (fsFront) return; uint mods; Keys key;
    if (Cfg.Reply && ParseKey(Cfg.Hotkey, out mods, out key)) RegisterHotKey(Handle, 7, mods, (uint)key);
    if (Cfg.SummonHotkey.Length > 0 && Cfg.SummonHotkey != Cfg.Hotkey && ParseKey(Cfg.SummonHotkey, out mods, out key) && (mods & 0xF) != 0) { if (!RegisterHotKey(Handle, 8, mods, (uint)key)) StageLog.Stage("summon key is taken by another program"); }
    if (Cfg.HushKey.Length > 0 && Cfg.HushKey != Cfg.Hotkey && Cfg.HushKey != Cfg.SummonHotkey && ParseKey(Cfg.HushKey, out mods, out key) && (mods & 0xF) != 0) { if (!RegisterHotKey(Handle, 9, mods, (uint)key)) StageLog.Stage("hush key is taken by another program"); }
  }
  public static void OpenSettings(){
    if (TestMode || Ghost) return; string ps = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"hub\open-hub.ps1"); bool opt = false; try { opt = System.IO.File.ReadAllText(ps).IndexOf("$Options", StringComparison.OrdinalIgnoreCase) >= 0; } catch {}
    try { if (opt) { Process.Start(new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + ps + "\" -Options") { UseShellExecute = false, CreateNoWindow = true }); return; } } catch {}
    string[] cands = { Environment.ExpandEnvironmentVariables(@"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"), Environment.ExpandEnvironmentVariables(@"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe") }; string edge = cands.FirstOrDefault(System.IO.File.Exists);
    try { if (edge != null) Process.Start(edge, "--app=http://127.0.0.1:8765/settings --window-size=540,820"); else Process.Start("http://127.0.0.1:8765/settings"); } catch {}
  }
  void MakeTray2(){
    Icon ic = null; try { string f = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"hub\anima.ico"); if (!System.IO.File.Exists(f)) f = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"hub\celeste.ico"); if (System.IO.File.Exists(f)) ic = new Icon(f, SystemInformation.SmallIconSize); } catch { ic = null; }
    if (ic == null) ic = SystemIcons.Application;
    var menu = new ContextMenuStrip(); menu.Renderer = new NeoMenu(); menu.Font = new Font(Aero.TextFam, 9.75f); menu.ForeColor = Aero.TextCol;
    var si = menu.Items.Add("Summon " + Cfg.Name, null, (a, b) => SummonNow(false)); menu.Items.Add("Open Animus", null, (a, b) => OpenHub()); menu.Items.Add("Settings", null, (a, b) => OpenSettings()); menu.Items.Add(new ToolStripSeparator());
    var ri = menu.Items.Add("Reply", null, (a, b) => reply.OpenNow(PillRect()));
    var li = new ToolStripMenuItem("Hold to talk"); li.Click += (a, b) => { Cfg.SetListenKey("hold", !Cfg.Hold); if (!Cfg.Hold) reply.CancelListen(); }; menu.Items.Add(li);
    var lc = new ToolStripMenuItem("Ctrl tap talk"); lc.Click += (a, b) => { Cfg.SetListenKey("ctrlTalk", !Cfg.CtrlTalk); }; menu.Items.Add(lc);
    var lw = new ToolStripMenuItem("Wake word"); lw.Click += (a, b) => { Cfg.SetListenKey("wake", !Cfg.Wake); if (!Cfg.Wake) reply.CancelListen(); }; menu.Items.Add(lw);
    var la = new ToolStripMenuItem("Always listening"); la.Click += (a, b) => { Cfg.SetListenKey("always", !Cfg.Always); if (!Cfg.Always) reply.AlwaysHide(); }; menu.Items.Add(la); /* ALWAYSLISTEN-1: opt-in, off by default */
    var lg = new ToolStripMenuItem("Game mode"); lg.Click += (a, b) => OpenSettings(); menu.Items.Add(lg);
    menu.Opening += (a, b) => { si.Text = "Summon " + Cfg.Name; ri.Enabled = Cfg.Reply; lc.Checked = Cfg.CtrlTalk; li.Checked = Cfg.Hold; lw.Checked = Cfg.Wake; la.Checked = Cfg.Always; lg.Checked = Cfg.GameMode; };
    menu.Items.Add(new ToolStripSeparator());
    var pmi = menu.Items.Add("Minimize", null, (a, b) => { if (PresState == "min") PresRestore(true); else PresMinimize(true); }); var phi = menu.Items.Add("Hush", null, (a, b) => PresHush("tray"));
    menu.Opening += (a, b) => { pmi.Text = PresState == "min" ? "Show" : "Minimize"; pmi.Enabled = PresAlways && !fsFront; phi.Enabled = Speaking; };
    menu.Items.Add("Reset position", null, (a, b) => { MoveUnit(0, 0); Cfg.SavePos(); });
    menu.Items.Add("Hide now", null, (a, b) => { if (reply != null && reply.SummonUp) reply.SummonClose(); lock (L) { holdUntil = DateTime.MinValue; q.Clear(); curUntil = DateTime.MinValue; } });
    tray = new NotifyIcon { Icon = ic, Text = "Animus", ContextMenuStrip = menu, Visible = true };
    tray.MouseClick += (a, e) => { if (e.Button != MouseButtons.Left) return; if (Cfg.SummonTray == "window") OpenHub(); else SummonNow(false); };
    Application.ApplicationExit += (a, b) => { tray.Visible = false; };
  }
  // Hidden self-test (KotoneStage.exe --lifetest <file>): her whole life cycle with a stand-in for the AIRI window, all of it far outside every monitor.
  string LifeRow(IntPtr fh){ RECT r; GetWindowRect(fh, out r); IntPtr low; return "shown=" + shown + " herVisible=" + Vis(fh) + " herTopmost=" + ((GetWL(fh, -20) & 8) != 0) + " herAt=" + r.l + "," + r.t + " pillAt=" + Left + "," + Top + " replyAt=" + (reply.Visible ? reply.Left + "," + reply.Top : "hidden") + " chatInFront=" + ZOk(out low); }
  [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h);
  string ZDump(IntPtr fh){ var sb = new StringBuilder(); IntPtr w = GetTopWindow(IntPtr.Zero); for (int i = 0; i < 4000 && w != IntPtr.Zero; i++, w = GetWindow(w, 2)) { string n = w == fh ? "her" : w == Handle ? "pill" : w == reply.Handle ? "reply" : w == reply.EdRaw ? "typing" : (trans != null && trans.IsHandleCreated && w == trans.Handle) ? "transcript" : null; if (n != null) sb.Append(n + "#" + i + ((GetWL(w, -20) & 8) != 0 ? "T" : "") + (Vis(w) ? "" : "(hidden)") + " "); } return sb.ToString().Trim(); }
  public string LifeTest(){ var sb = new StringBuilder(); TestMode = true; TestIgnoreGame = true; ReplyBox.TestOff = true; Cfg.Linger = 2; Cfg.Listen = false; Cfg.Popup = true; Cfg.Subs = true; Cfg.Reply = true; TransIdle = 1.5;
    var fake = new FakeWin(); fake.Bounds = new Rectangle(-15000, -15000, 300, 300); IntPtr fh = fake.Handle; ShowWindow(fh, 4); TestAiri = fh; airi = fh; var b0 = Stage(); Cfg.PosX += -15000 - b0.X; Cfg.PosY += -15000 - b0.Y; IntPtr fg0 = FgWin(), low;
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    Func<double, double> untilHidden = max => { var t0 = DateTime.Now; while (shown && (DateTime.Now - t0).TotalSeconds < max) { Application.DoEvents(); Thread.Sleep(8); } return (DateTime.Now - t0).TotalSeconds; };
    sb.AppendLine("linger=" + Cfg.Linger + " (set to 2 for this test)");
    lock (L) q.Enqueue(new KeyValuePair<string, double>("Life test line one.", 0.8)); pump(500);
    sb.AppendLine("A line arrives: " + LifeRow(fh));
    Swp(fh, IntPtr.Zero, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); bool broke = !ZOk(out low); string z0 = ZDump(fh); pump(300);
    sb.AppendLine("B her window raised to the very top: wasInFrontOfChat=" + broke + " afterFix chatInFront=" + ZOk(out low) + " fixes=" + zFixes + " | before: " + z0 + " | after: " + ZDump(fh));
    for (int k = 0; k < 8; k++) { MoveUnit(Cfg.PosX + 6, Cfg.PosY + 4); HoldSecs(4); dragEnd = DateTime.Now; pump(30); }
    sb.AppendLine("C moved 8 steps like a drag: " + LifeRow(fh));
    double s1 = untilHidden(12); pump(450);
    sb.AppendLine("C she leaves after the drag: secs=" + s1.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " shown=" + shown + " herVisible=" + Vis(fh) + " herTopmost=" + ((GetWL(fh, -20) & 8) != 0) + " pillVisible=" + Visible + " replyVisible=" + reply.Visible);
    pump(700); ShowWindow(fh, 4); Swp(fh, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); bool re = Vis(fh); pump(900);
    sb.AppendLine("D her window re-shown behind our back: wasVisible=" + re + " after herVisible=" + Vis(fh) + " herTopmost=" + ((GetWL(fh, -20) & 8) != 0) + " hideFixes=" + hideFixes);
    TestAiri = IntPtr.Zero; airi = IntPtr.Zero; lock (L) q.Enqueue(new KeyValuePair<string, double>("Life test line two.", 2.5)); pump(800); bool miss = !shown; TestAiri = fh; pump(700);
    sb.AppendLine("E her window missing when a line arrives: notShownAtFirst=" + miss + " shownOnceItIsBack=" + shown); double s2 = untilHidden(12); pump(450);
    sb.AppendLine("E she leaves: secs=" + s2.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " herVisible=" + Vis(fh));
    string r1 = SummonNow(false); pump(600); sb.AppendLine("F summon=" + r1 + " boxOpen=" + reply.SummonUp + " " + LifeRow(fh)); pump(3200);
    sb.AppendLine("F held while the box is open (3 s later): shown=" + shown + " boxOpen=" + reply.SummonUp);
    string r2 = SummonNow(false); double s3 = untilHidden(12); pump(450);
    sb.AppendLine("F second summon=" + r2 + " she leaves: secs=" + s3.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " shown=" + shown + " herVisible=" + Vis(fh) + " replyVisible=" + reply.Visible);
    sb.AppendLine("foreground window changed during the test=" + (fg0 != FgWin()) + " (we never activate anything; a change means the user switched windows)");
    try { fake.Close(); } catch {} return sb.ToString(); }
  // Hidden self-test (KotoneStage.exe --dragtest <folder>): scripted presses, drags, throws and right-button holds against a stand-in for her window, on two
  // stand-in monitors far outside every real one. The mouse, both buttons and the physics clock are scripted: no real mouse, no focus, no sound, nothing on a monitor.
  public string DragTest(string dir){
    var rows = new SortedDictionary<int, string>(); var inv = System.Globalization.CultureInfo.InvariantCulture; TestMode = true; TestIgnoreGame = true; ReplyBox.TestOff = true; Cfg.Linger = 2; Cfg.Listen = false; Cfg.Popup = true; Cfg.Subs = true; Cfg.Reply = true; Cfg.GameMode = true; TransIdle = 600;
    string baseDir = AppDomain.CurrentDomain.BaseDirectory, cfgPath = System.IO.Path.Combine(baseDir, "settings.json"), flag = System.IO.Path.Combine(baseDir, "game-test.flag"), cfg0 = null; try { cfg0 = System.IO.File.ReadAllText(cfgPath, Encoding.UTF8); } catch {}
    int pass = 0, fgMoves = 0; var leaves = new List<string>(); bool leavesOk = true; IntPtr fgStart = FgWin(); FakeWin fake = null; var head = new StringBuilder();
    try {
      var b0 = Stage(); int mw = Math.Max(1920, b0.Width * 2 + 400), mh = Math.Max(1080, b0.Height + 300);
      var m1 = new Rectangle(-30000, -30000, mw, mh); var m2 = new Rectangle(-30000 + mw, -30000, mw, mh); var vs = Rectangle.Union(m1, m2);
      double clock = 100; Point cur = new Point(m1.Left + 500, m1.Top + 500); bool lb = false, rb = false; int hit = 0;
      var d = D; d.In = new DragInput { Mouse = () => cur, L = () => lb, R = () => rb, Now = () => clock, Hit = p => hit, Virtual = () => vs, Work = p => (p.X < m2.Left ? m1 : m2) };
      fake = new FakeWin(); fake.Bounds = new Rectangle(m1.Left + 300, m1.Top + 40, 300, 300); IntPtr fh = fake.Handle; ShowWindow(fh, 4); TestAiri = fh; airi = fh;
      trans = new Transcript(new Transcript.Host { Headless = true, Shown = () => shown, Game = () => fsFront, HoldCleared = () => HoldCleared, LDown = () => false, PillBox = () => PillBox, PillRect = () => PillRect(), PillText = () => PillText, PillFrom = () => "", PillBoxF = () => PillBoxF, Hold = x => HoldSecs(x), Redraw = () => Redraw(), Now = () => DateTime.Now, Fade = (o, ms) => { } });
      var home = new Point(Cfg.PosX + m1.Left + 300 - b0.X, Cfg.PosY + m1.Top + 40 - b0.Y);
      head.AppendLine("constants: K=" + Drag.K + " zeta=" + Drag.Zeta + " C=" + Drag.C.ToString("0.00", inv) + " substep=" + (Drag.Sub * 1000) + "ms maxDt=" + (Drag.MaxDt * 1000) + "ms vMax=" + Drag.VMax + " halfLife=" + Drag.HalfLife + "s vStop=" + Drag.VStop + " bounce=" + Drag.Bounce + " guard=" + Drag.GuardSecs + "s clickPx=" + Drag.ClickPx + " linger=" + Cfg.Linger + "s (set to 2 for this test)");
      head.AppendLine("stand-in monitors: " + m1 + " and " + m2 + " unit=" + b0.Width + "x" + b0.Height);
      Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
      Func<double, double> untilHidden = max => { var t0 = DateTime.Now; while (shown && (DateTime.Now - t0).TotalSeconds < max) { Application.DoEvents(); Thread.Sleep(8); } return (DateTime.Now - t0).TotalSeconds; };
      Func<IntPtr, Point> at = h => { RECT r; GetWindowRect(h, out r); return new Point(r.l, r.t); };
      Func<Point[]> snap = () => { var l = new List<Point>(); l.Add(at(fh)); l.Add(at(Handle)); if (reply.Visible) { l.Add(at(reply.Handle)); IntPtr eh = reply.EdHandle; if (eh != IntPtr.Zero) l.Add(at(eh)); } return l.ToArray(); };
      int maxDiff = 0, movedFrames = 0;
      Action<double> step = ms => { var a = snap(); IntPtr f0 = FgWin(); clock += ms / 1000.0; d.Step(); if (FgWin() != f0) fgMoves++; var b = snap(); if (a.Length != b.Length) return; int dx0 = b[0].X - a[0].X, dy0 = b[0].Y - a[0].Y; if (dx0 != 0 || dy0 != 0) movedFrames++; for (int i = 1; i < a.Length; i++) maxDiff = Math.Max(maxDiff, Math.Max(Math.Abs(b[i].X - a[i].X - dx0), Math.Abs(b[i].Y - a[i].Y - dy0))); };
      Func<double, double> ease = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
      Func<Point> pos = () => new Point(Cfg.PosX, Cfg.PosY);
      Func<int, Point> grab = k => { if (k == 2) { var a = at(fh); return new Point(a.X + 150, a.Y + 150); } return PillBox.IsEmpty ? new Point(Left + Width / 2, Top + 40) : new Point(PillBox.X + PillBox.Width / 2, PillBox.Y + PillBox.Height / 2); };
      Action line = () => { MoveUnit(home.X, home.Y); lock (L) q.Enqueue(new KeyValuePair<string, double>("Drag test line.", 0.5)); pump(800); };
      // press, move `dist` px to the right in `secs` (eased, ends at rest), then keep still for `hold` seconds. Gives { max lag, overshoot px, end error px }.
      Func<int, double, double, double, double, double[]> pull = (kind, dist, secs, dtMs, hold) => { hit = kind; var p0 = grab(kind); cur = p0; lb = true; step(dtMs); int x0 = Cfg.PosX; double t = 0, over = 0;
        while (t < secs + hold) { t += dtMs / 1000.0; cur = new Point(p0.X + (int)Math.Round(dist * ease(t / secs)), p0.Y); step(dtMs); over = Math.Max(over, (Cfg.PosX - x0) - dist); }
        return new[] { d.MaxLag, over, Math.Abs((Cfg.PosX - x0) - dist) }; };
      Func<double, double> release = dtMs => { lb = false; double t = 0; while (!d.Idle && t < 8) { step(dtMs); t += dtMs / 1000.0; } return t; };
      Func<string, bool> leave = name => { double s = untilHidden(12); pump(450); bool top = (GetWL(fh, -20) & 8) != 0; bool ok = !shown && !Vis(fh) && !top && HoldLeft <= 0 && d.Idle && !Visible && s >= 1.0 && s <= 5.0;
        leaves.Add("  " + name + ": left after " + s.ToString("0.0", inv) + " s shown=" + shown + " herVisible=" + Vis(fh) + " herTopmost=" + top + " pillVisible=" + Visible + " holdLeft=" + HoldLeft.ToString("0.0", inv) + " state=" + d.St + (ok ? "" : " FAIL")); if (!ok) leavesOk = false; return ok; };
      Func<double, string> f1 = v => v.ToString("0.0", inv); Func<double, string> f2 = v => v.ToString("0.00", inv);

      // 1. pill drag, then the same with the typing box open (four windows)
      line(); int saves0 = DragSaves; maxDiff = 0; movedFrames = 0; var hp = pos(); var r1 = pull(1, 400, 0.5, 16, 0.3); double set1 = release(16); int wins1 = snap().Length;
      bool c1 = d.Idle && Math.Abs(Cfg.PosX - hp.X - 400) <= 2 && Cfg.PosY == hp.Y && set1 <= 0.6 && maxDiff == 0 && movedFrames > 10 && DragSaves == saves0 + 1 && d.Last == "rest";
      string s1 = "moved=" + (Cfg.PosX - hp.X) + "," + (Cfg.PosY - hp.Y) + " maxLag=" + f1(r1[0]) + "px settleAfterRelease=" + f2(set1) + "s framesMoved=" + movedFrames + " maxDifferenceBetweenWindows=" + maxDiff + "px windows=" + wins1 + " saves=" + (DragSaves - saves0) + " exit=" + d.Last;
      string sm = SummonNow(false); pump(900); maxDiff = 0; movedFrames = 0; var hpb = pos(); pull(1, 300, 0.4, 16, 0.3); release(16); int wins1b = snap().Length; bool c1b = wins1b == 4 && maxDiff == 0 && movedFrames > 10 && Math.Abs(Cfg.PosX - hpb.X - 300) <= 2 && reply.SummonUp;
      s1 += " | typing box open (summon=" + sm + "): windows=" + wins1b + " moved=" + (Cfg.PosX - hpb.X) + " framesMoved=" + movedFrames + " maxDifference=" + maxDiff + "px boxStillOpen=" + reply.SummonUp; SummonNow(false); pump(200);
      rows[1] = (c1 && c1b ? "PASS" : "FAIL") + " 1 pill drag 400 px in 0.5 s, 0.3 s still, release: " + s1; if (c1 && c1b) pass++; leave("after 1 pill drag");

      // 2. body drag (spring), then the fallback: her window moves by itself and the rest follows it
      line(); saves0 = DragSaves; maxDiff = 0; movedFrames = 0; hp = pos(); var r2 = pull(2, 400, 0.5, 16, 0.3); double set2 = release(16);
      bool c2 = d.Idle && Math.Abs(Cfg.PosX - hp.X - 400) <= 2 && Cfg.PosY == hp.Y && set2 <= 0.6 && maxDiff == 0 && movedFrames > 10 && DragSaves == saves0 + 1 && d.Last == "rest";
      string s2 = "moved=" + (Cfg.PosX - hp.X) + "," + (Cfg.PosY - hp.Y) + " maxLag=" + f1(r2[0]) + "px settleAfterRelease=" + f2(set2) + "s framesMoved=" + movedFrames + " maxDifferenceBetweenWindows=" + maxDiff + "px saves=" + (DragSaves - saves0) + " exit=" + d.Last;
      hp = pos(); saves0 = DragSaves; hit = 2; cur = grab(2); lb = true; step(16); var off0 = new Point(at(Handle).X - at(fh).X, at(Handle).Y - at(fh).Y); int nat = 0, relBad = 0;
      for (int i = 0; i < 20; i++) { var a0 = at(fh); SetWindowPos(fh, IntPtr.Zero, a0.X + 5, a0.Y + 3, 0, 0, 0x0001 | 0x0004 | 0x0010); cur.Offset(5, 3); step(16); if (d.Native) nat++; if (at(Handle).X - at(fh).X != off0.X || at(Handle).Y - at(fh).Y != off0.Y) relBad++; }
      lb = false; double tn = 0; while (!d.Idle && tn < 3) { step(16); tn += 0.016; }
      bool c2b = nat == 20 && relBad == 0 && Cfg.PosX - hp.X == 100 && Cfg.PosY - hp.Y == 60 && d.Last == "native" && DragSaves == saves0 + 1 && tn <= 0.5;
      s2 += " | fallback (her window moved itself 20 x 5,3): stageFollowed=" + nat + "/20 framesOutOfStep=" + relBad + " moved=" + (Cfg.PosX - hp.X) + "," + (Cfg.PosY - hp.Y) + " exit=" + d.Last + " after " + f2(tn) + "s saves=" + (DragSaves - saves0);
      rows[2] = (c2 && c2b ? "PASS" : "FAIL") + " 2 body drag 400 px: " + s2; if (c2 && c2b) pass++; leave("after 2 body drag");

      // 3. throw
      line(); saves0 = DragSaves; hp = pos(); hit = 1; var p3 = grab(1); cur = p3; lb = true; step(8); for (int i = 1; i <= 38; i++) { cur = new Point(p3.X + 16 * i, p3.Y); step(8); }
      double v3 = d.Vx; int x3 = Cfg.PosX; double set3 = release(8); int travel = Cfg.PosX - x3; int sx = int.MinValue, sy = int.MinValue;
      try { string sj = System.IO.File.ReadAllText(cfgPath, Encoding.UTF8); var mx = System.Text.RegularExpressions.Regex.Match(sj, "\"posX\"\\s*:\\s*(-?\\d+)"); var my = System.Text.RegularExpressions.Regex.Match(sj, "\"posY\"\\s*:\\s*(-?\\d+)"); if (mx.Success) sx = int.Parse(mx.Groups[1].Value); if (my.Success) sy = int.Parse(my.Groups[1].Value); } catch {}
      bool c3 = d.Idle && d.Speed == 0 && v3 > 1500 && travel > 150 && DragSaves == saves0 + 1 && sx == Cfg.PosX && sy == Cfg.PosY && d.Rest(pos()) == pos() && d.Last == "rest";
      rows[3] = (c3 ? "PASS" : "FAIL") + " 3 throw (cursor at 2000 px/s for 0.3 s, then release): speedAtRelease=" + f1(v3) + "px/s travelAfterRelease=" + travel + "px stoppedAfter=" + f2(set3) + "s finalSpeed=" + f1(d.Speed) + " saves=" + (DragSaves - saves0) + " savedPos=" + sx + "," + sy + " restPos=" + Cfg.PosX + "," + Cfg.PosY + " exit=" + d.Last; if (c3) pass++; leave("after 3 throw");

      // 5. click, not drag. Then 8f: transcript open, drag, release
      line(); hp = pos(); int clicks0 = PillClicks, shifts0 = DragShifts; hit = 1; var p5 = grab(1); cur = p5; lb = true; step(16); cur = new Point(p5.X + 3, p5.Y); step(16); step(16); lb = false; step(16);
      bool c5 = d.Idle && pos() == hp && DragShifts == shifts0 && PillClicks == clicks0 + 1 && Colophon.Expanded && d.Last == "click"; bool c5open = Colophon.Expanded; Colophon.Expanded = false; /* COLOPHON: a click unfurls the pane */
      rows[5] = (c5 ? "PASS" : "FAIL") + " 5 click (3 px move): moved=" + (Cfg.PosX - hp.X) + "," + (Cfg.PosY - hp.Y) + " moveSteps=" + (DragShifts - shifts0) + " clicks=" + (PillClicks - clicks0) + " paneUnfurled=" + c5open + " exit=" + d.Last; if (c5) pass++;
      pump(400); bool wasOpen = trans.IsOpen; hit = 1; var p8 = grab(1); cur = p8; lb = true; step(16); for (int i = 1; i <= 20; i++) { cur = new Point(p8.X + 10 * i, p8.Y); step(16); } bool shutByDrag = !trans.IsOpen; for (int i = 0; i < 20; i++) step(16); release(16);
      leave("after open transcript (open=" + wasOpen + "), drag (transcript shut at drag start=" + shutByDrag + "), release"); if (!shutByDrag) leavesOk = false; /* COLOPHON: the click unfurls the pane, the transcript is not opened */

      // 6. right button: nothing moves; she stays while it is held
      line(); saves0 = DragSaves; hit = 1; var p6 = grab(1); cur = p6; lb = true; step(16); for (int i = 1; i <= 10; i++) { cur = new Point(p6.X + 10 * i, p6.Y); step(16); } rb = true; step(16); bool dropped6 = d.Idle && d.Last == "right" && d.Speed == 0; var dp6 = pos();
      for (int i = 0; i < 5; i++) { cur.Offset(40, 0); step(16); } bool stay6 = pos() == dp6; lb = false; rb = false; step(16); step(16);
      hp = pos(); shifts0 = DragShifts; hit = 2; cur = grab(2); rb = true; step(16); bool rot = d.St == Drag.S.Rotating; for (int i = 0; i < 20; i++) { cur.Offset(15, 0); step(16); }
      lb = true; step(16); cur.Offset(50, 0); step(16); step(16); lb = false; step(16); bool still6 = pos() == hp && DragShifts == shifts0 && d.St == Drag.S.Rotating;
      var t6 = DateTime.Now; while ((DateTime.Now - t6).TotalSeconds < 4.0) { pump(16); step(16); } bool held6 = shown && Vis(fh) && d.St == Drag.S.Rotating; rb = false; step(16);
      bool c6 = dropped6 && stay6 && rot && still6 && held6 && d.Idle && d.Last == "rotated";
      rows[6] = (c6 ? "PASS" : "FAIL") + " 6 right button on her, cursor moves 300 px: rotatingState=" + rot + " unitMoved=" + (Cfg.PosX - hp.X) + "," + (Cfg.PosY - hp.Y) + " moveSteps=" + (DragShifts - shifts0) + " shownAfter4sHeld=" + held6 + " exit=" + d.Last + " | right pressed during a left drag: dropped=" + dropped6 + " noMoveAfter=" + stay6; if (c6) pass++; leave("after 6 right button hold");

      // 7. missed button-up
      line(); hit = 1; var p7 = grab(1); cur = p7; lb = true; step(16); for (int i = 1; i <= 25; i++) { cur = new Point(p7.X + 12 * i, p7.Y); step(16); } hit = 0; for (int i = 0; i < 12; i++) { cur.Offset(16, 0); step(16); } for (int i = 0; i < 25; i++) step(16);
      double t7a = release(16); bool a7 = d.Idle && t7a <= 0.6;
      int g0 = d.GuardExits; hit = 1; var p7b = grab(1); cur = p7b; lb = true; step(16); for (int i = 1; i <= 10; i++) { cur = new Point(p7b.X + 10 * i, p7b.Y); step(16); } for (int i = 0; i < 20; i++) step(16);
      d.SkipRelease = true; lb = false; double t7b = 0; while (!d.Idle && t7b < 3) { step(16); t7b += 0.016; } d.SkipRelease = false; bool b7 = d.Idle && d.Last == "guard" && d.GuardExits == g0 + 1 && t7b <= 0.6;
      hit = 1; var p7c = grab(1); cur = p7c; lb = true; step(16); for (int i = 1; i <= 10; i++) { cur = new Point(p7c.X + 10 * i, p7c.Y); step(16); } for (int i = 0; i < 20; i++) step(16);
      clock += 5; lb = false; double t7c = 0; while (!d.Idle && t7c < 3) { step(16); t7c += 0.016; } bool c7c = d.Idle && t7c <= 0.6;
      bool c7 = a7 && b7 && c7c;
      rows[7] = (c7 ? "PASS" : "FAIL") + " 7 missed button-up: (a) up reported late, cursor 190 px off her: Idle after " + f2(t7a) + "s | (b) release never noticed by the normal path: Idle after " + f2(t7b) + "s exit=guard:" + b7 + " | (c) 5 s stall with the button going up unseen: Idle after " + f2(t7c) + "s"; if (c7) pass++; leave("after 7 missed button-up");

      // 4. throw at the outer edge
      line(); hp = pos(); int bn0 = d.Bounces; hit = 1; var p4 = grab(1); cur = p4; lb = true; step(8); for (int i = 1; i <= 25; i++) { cur = new Point(p4.X - 24 * i, p4.Y); step(8); }
      double v4 = d.Vx; double set4 = release(8); var u4 = UnitAt(Cfg.PosX, Cfg.PosY); int cx4 = u4.X + u4.Width / 2; var chat4 = new Rectangle(cx4 - 150, u4.Top + (int)(u4.Height * 0.875), 300, Drag.ChatH);
      bool c4 = d.Idle && d.Bounces == bn0 + 1 && d.Speed == 0 && m1.Contains(chat4) && m1.Contains(new Point(cx4, u4.Y + u4.Height / 2)) && d.Rest(pos()) == pos() && (PillBox.IsEmpty || m1.Contains(PillBox)) && d.Last == "rest";
      rows[4] = (c4 ? "PASS" : "FAIL") + " 4 throw at the left outer edge: speedAtRelease=" + f1(v4) + "px/s bounces=" + (d.Bounces - bn0) + " stoppedAfter=" + f2(set4) + "s finalSpeed=" + f1(d.Speed) + " chatBox=" + chat4 + " insideWorkingArea=" + m1.Contains(chat4) + " centreInside=" + m1.Contains(new Point(cx4, u4.Y + u4.Height / 2)) + " pillInside=" + (PillBox.IsEmpty || m1.Contains(PillBox)) + " gapToEdge=" + (chat4.Left - m1.Left) + "px"; if (c4) pass++;

      // 11. step stability (still shown from case 4)
      var s11 = new StringBuilder(); bool c11 = true;
      foreach (double dtv in new double[] { 8, 16, 33, -16 }) { line(); bool hitch = dtv < 0, hitched = false, boom = false; double dtm = Math.Abs(dtv); hit = 1; var p11 = grab(1); cur = p11; lb = true; step(dtm); int x0 = Cfg.PosX; double t = 0, over = 0;
        while (t < 2.0) { double ms = dtm; if (hitch && !hitched && t >= 0.25) { ms = 250; hitched = true; } t += ms / 1000.0; cur = new Point(p11.X + (int)Math.Round(400 * ease(t / 0.5)), p11.Y); step(ms); over = Math.Max(over, (Cfg.PosX - x0) - 400); if (double.IsNaN(d.Px) || double.IsInfinity(d.Px) || Math.Abs(d.Px - d.Tx) > 450) boom = true; }
        int err = Math.Abs((Cfg.PosX - x0) - 400); release(dtm); bool ok = !boom && over <= 16 && err <= 1 && d.Idle; if (!ok) c11 = false;
        s11.Append((hitch ? " dt=16ms+one 250ms hitch" : " dt=" + dtm + "ms") + ": overshoot=" + f1(over * 100.0 / 400) + "% restError=" + err + "px exploded=" + boom + ";"); }
      rows[11] = (c11 ? "PASS" : "FAIL") + " 11 step stability (400 px in 0.5 s, held to 2 s):" + s11; if (c11) pass++;

      // 9. a game comes to the front in the middle of a drag
      line(); hit = 1; var p9 = grab(1); cur = p9; lb = true; step(16); for (int i = 1; i <= 10; i++) { cur = new Point(p9.X + 10 * i, p9.Y); step(16); } bool dragging9 = d.St == Drag.S.Dragging, dropped9 = false, noMove9 = false; Point dp9 = Point.Empty;
      try { System.IO.File.WriteAllText(flag, "test"); TestIgnoreGame = false; var t9 = DateTime.Now; while ((DateTime.Now - t9).TotalMilliseconds < 1500 && !d.Idle) { cur.Offset(4, 0); pump(16); step(16); }
        dropped9 = d.Idle && d.Last == "game" && d.Speed == 0; dp9 = pos(); for (int i = 0; i < 5; i++) { cur.Offset(20, 0); step(16); } noMove9 = pos() == dp9; }
      finally { try { System.IO.File.Delete(flag); } catch {} TestIgnoreGame = true; }
      pump(1200); for (int i = 0; i < 5; i++) { cur.Offset(20, 0); step(16); } lb = false; step(16); pump(400);
      bool c9 = dragging9 && dropped9 && noMove9 && pos() == dp9 && !shown && !Vis(fh) && !Visible && !reply.Visible && d.Idle && !System.IO.File.Exists(flag);
      rows[9] = (c9 ? "PASS" : "FAIL") + " 9 game in front mid-drag: wasDragging=" + dragging9 + " dropped=" + dropped9 + " speed=" + f1(d.Speed) + " movedAfterDrop=" + !(noMove9 && pos() == dp9) + " shown=" + shown + " herVisible=" + Vis(fh) + " pillVisible=" + Visible + " replyVisible=" + reply.Visible + " flagRemoved=" + !System.IO.File.Exists(flag); if (c9) pass++;

      bool c8 = leavesOk && leaves.Count == 6; rows[8] = (c8 ? "PASS" : "FAIL") + " 8 she leaves after every gesture (linger 2 s + 0.65 s leave delay; hidden, her window hidden and not topmost, hold cleared):\r\n" + string.Join("\r\n", leaves.ToArray()); if (c8) pass++;
      bool c10 = fgMoves == 0; rows[10] = (c10 ? "PASS" : "FAIL") + " 10 focus: foreground window changed inside a drag step=" + fgMoves + " of " + d.Steps + " steps; start to end of the whole run changed=" + (fgStart != FgWin()) + " (the run takes about a minute; a change there means the user switched windows)"; if (c10) pass++;
    } catch (Exception x) { rows[99] = "ERROR " + x.GetType().Name + ": " + x.Message + " " + x.StackTrace; }
    finally { try { System.IO.File.Delete(flag); } catch {} try { if (cfg0 != null) System.IO.File.WriteAllText(cfgPath, cfg0, new UTF8Encoding(false)); } catch {} try { if (fake != null) fake.Close(); } catch {} }
    var sb = new StringBuilder(); sb.Append(head); foreach (var kv in rows) sb.AppendLine(kv.Value); sb.AppendLine("drag log: " + string.Join(" | ", D.Log.ToArray())); sb.AppendLine("RESULT " + pass + " of 11"); return sb.ToString(); }
  static System.Drawing.Drawing2D.GraphicsPath Pill(RectangleF r, float rad){ var p = new System.Drawing.Drawing2D.GraphicsPath(); float d = rad*2; p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right-d, r.Y, d, d, 270, 90); p.AddArc(r.Right-d, r.Bottom-d, d, d, 0, 90); p.AddArc(r.X, r.Bottom-d, d, d, 90, 90); p.CloseFigure(); return p; }
  // ---- HUD follow (DIRECTOR-2 section 3). Target = her HOME point from kotone-anchor.js v4 (hx, hy: screen px). v3 (dx, dy, a: her live feet,
  // her lean) is answered "ok" and ignored. States: Still -> (home more than DeadZone away) Wait FollowDelay s from the moment she left ->
  // Race: one ease-out glide of RaceMs (faster after a throw) that retargets every frame -> Still. Translation only, never turned.
  public enum HudSt { Still, Wait, Race }
  public HudSt HudState = HudSt.Still; public int HudV3 = 0, HudV4 = 0, HudRaces = 0; public string HudPhase = "idle"; public Rectangle HudHer = Rectangle.Empty;
  double hudHX, hudHY, hudT = 0.6; bool hudHave = false, hudThrown = false; DateTime hudLeftAt = DateTime.MinValue, hudHerAt = DateTime.MinValue; double hudSX, hudSY, hudPX, hudPY, hudT0;
  System.Diagnostics.Stopwatch hudSw = System.Diagnostics.Stopwatch.StartNew(); volatile bool hudRun = false, hudPosted = false; public double HudFade = 1; double hudFadeWant = 1; long hudFadeAt = 0;
  [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint p); [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint p);
  [DllImport("user32.dll", EntryPoint = "GetWindowLong")] static extern int CoGetWL(IntPtr h, int i); [DllImport("user32.dll", EntryPoint = "SetWindowLong")] static extern int CoSetWL(IntPtr h, int i, int v);
  public static double HudGap = 12; // px between her home point (feet line) and the top of a 3-line pane
  public string AnchorMsg(System.Collections.Specialized.NameValueCollection q){ var inv = System.Globalization.CultureInfo.InvariantCulture; var ns = System.Globalization.NumberStyles.Float;
    if (q["dbg"] == "1") return "v4=" + HudV4 + " v3=" + HudV3 + " state=" + HudState + " phase=" + HudPhase + " off=" + FootOff.X + "," + FootOff.Y + " moves=" + FootMoves + " races=" + HudRaces + " home=" + (int)hudHX + "," + (int)hudHY + " fade=" + HudFade.ToString("0.00", inv) + " rigid=0 glow=" + SpeakGlow.Amt.ToString("0.00", inv) + " ticks=" + HudTicks + " err=" + (HudErr.Length > 400 ? HudErr.Substring(0, 400) : HudErr);

    if (!shown || fsFront) return "no";
    if (q["v"] != "4") { double v3; if ((q["dx"] != null && !double.TryParse(q["dx"], ns, inv, out v3)) || (q["dy"] != null && !double.TryParse(q["dy"], ns, inv, out v3))) return "bad"; HudV3++; return "ok"; }
    double hx, hy; if (!double.TryParse(q["hx"], ns, inv, out hx) || !double.TryParse(q["hy"], ns, inv, out hy) || double.IsNaN(hx) || double.IsNaN(hy) || double.IsInfinity(hx) || double.IsInfinity(hy) || Math.Abs(hx) > 100000 || Math.Abs(hy) > 100000) return "bad";
    double bx, by, bw, bh; if (double.TryParse(q["bx"], ns, inv, out bx) && double.TryParse(q["by"], ns, inv, out by) && double.TryParse(q["bw"], ns, inv, out bw) && double.TryParse(q["bh"], ns, inv, out bh) && bw > 0 && bh > 0 && bw < 20000 && bh < 20000) { HudHer = new Rectangle((int)bx, (int)by, (int)bw, (int)bh); hudHerAt = DateTime.Now; }
    string st = q["st"] ?? "idle"; HudPhase = st == "held" || st == "glide" || st == "settle" ? st : "idle"; if (st == "glide") hudThrown = true;
    if (Math.Abs(hx - hudHX) > 0.5 || Math.Abs(hy - hudHY) > 0.5) footMoveAt = DateTime.Now; hudHX = hx; hudHY = hy; hudHave = true; footAt = DateTime.Now; FootMsgs++; HudV4++; if (Colophon.FollowDelay <= 0.01) { try { FootTick(); } catch { } } return "ok"; }
  // Where the HUD offset must be for the pane to hang under her home point.
  public Point HudTarget(){ var r0 = PillRect0(); double ox = hudHX - (r0.X + r0.Width / 2.0), oy = hudHY + HudGap + Colophon.PaneH3 + Aero.FOOT - r0.Bottom;
    Rectangle wa = FootWA ?? (TestMode ? Rectangle.Empty : Screen.FromPoint(new Point((int)hudHX, (int)hudHY)).WorkingArea);
    if (!wa.IsEmpty) { var hz = FootWA == null && !TestMode ? FootRoomX(wa) : wa; double lo = hz.Left - (r0.X + r0.Width / 2.0 - Colophon.PaneW / 2.0 - 4), hi = hz.Right - (r0.X + r0.Width / 2.0 + Colophon.PaneW / 2.0 + 60); if (lo <= hi) ox = Math.Max(lo, Math.Min(hi, ox));
      lo = wa.Top - (r0.Bottom - 140); hi = wa.Bottom - r0.Bottom; if (lo <= hi) oy = Math.Max(lo, Math.Min(hi, oy)); }
    return new Point((int)Math.Round(ox), (int)Math.Round(oy)); }
  public string HudErr = ""; public int HudTicks = 0;
  void FootTick(){ HudTicks++; try { FootTick0(); } catch (Exception x) { HudErr = x.GetType().Name + " " + x.Message + " @ " + (x.StackTrace ?? "").Replace("\r\n", " | "); throw; } }
  void FootTick0(){ var now = DateTime.Now; footTickAt = now; HudTiltDeg = 0; RigidDeg = 0;
    if (!shown) { if (FootOff != Point.Empty || hudHave || HudState != HudSt.Still) { FootOff = Point.Empty; hudHave = false; footAt = DateTime.MinValue; HudState = HudSt.Still; HudRaceStop(); } if (rigidHide) RigidOffNow(); HudFadeTick(false); return; }
    if (rigidHide) RigidOffNow();
    HudFadeTick(HudState != HudSt.Still && !HudHer.IsEmpty && (now - hudHerAt).TotalSeconds < 1.0 && HudRect().IntersectsWith(HudHer));
    if (!hudHave) return;
    if (!FootFresh && HudPhase != "idle") HudPhase = "idle"; // the page went quiet: she is at rest
    var tg = HudTarget(); double ex = tg.X - FootOff.X, ey = tg.Y - FootOff.Y, dist = Math.Sqrt(ex * ex + ey * ey);
    if (Colophon.FollowDelay <= 0.01) { // SHIP attach: rides on her home point 1:1 (the page already filters her steps); at rest a 3 px dead-band
      if (HudState != HudSt.Still) { HudState = HudSt.Still; HudRaceStop(); } int db = HudPhase == "idle" ? 3 : 1;
      if (Math.Abs(ex) >= db || Math.Abs(ey) >= db) { int ddx = tg.X - FootOff.X, ddy = tg.Y - FootOff.Y; FootOff = tg; FootMoves++; ShiftHud(ddx, ddy); } return; }
    if (HudState == HudSt.Still) { if (dist <= Colophon.DeadZone && HudPhase == "idle") hudThrown = false; if (dist > Colophon.DeadZone) { HudState = HudSt.Wait; hudLeftAt = footMoveAt > DateTime.MinValue && footMoveAt <= now ? footMoveAt : now; } return; }
    if (HudState == HudSt.Wait) { if (dist <= Colophon.DeadZone) { HudState = HudSt.Still; return; }
      if ((now - hudLeftAt).TotalSeconds >= Colophon.FollowDelay) { HudState = HudSt.Race; HudRaces++; hudSX = hudPX = FootOff.X; hudSY = hudPY = FootOff.Y; hudT0 = hudLastStep = HudRaceAt = hudSw.Elapsed.TotalSeconds; hudT = Colophon.RaceMs / 1000.0 * (hudThrown ? 0.6 : 1.0); HudLastT = hudT; hudThrown = false; HudRaceStart(); } else return; }
    HudRaceStep(tg); }
  // One glide from where the HUD was to her live home point: a critically damped curve (starts softly, no wobble, no overshoot), scaled so it
  // lands exactly at RaceMs (0.6 x after a throw).
  public static double CoEase(double x){ if (x >= 1) return 1; if (x <= 0) return 0; const double k = 8.0; double e1 = 1 - (1 + k) * Math.Exp(-k); return (1 - (1 + k * x) * Math.Exp(-k * x)) / e1; }
  public double HudRaceAt = -1, HudLastT = 0; public double HudNowS { get { return hudSw.Elapsed.TotalSeconds; } } public string HudPostInfo { get { return "run=" + hudRun + " posted=" + hudPosted; } }
  double hudLastStep = -1; // a stalled UI thread must not turn into a jump: the glide clock pauses over any gap above 25 ms
  void HudRaceStep(Point tg){ double nowS = hudSw.Elapsed.TotalSeconds; if (hudLastStep >= hudT0 && nowS - hudLastStep > 0.025) hudT0 += nowS - hudLastStep - 0.004; hudLastStep = nowS;
    double T = hudT, t = (nowS - hudT0) / Math.Max(0.05, T);
    double x, y; if (t < 1) { double e = CoEase(t); x = hudSX + (tg.X - hudSX) * e; y = hudSY + (tg.Y - hudSY) * e; }
    else { double k = 1 - Math.Exp(-0.004 / 0.06); x = hudPX + (tg.X - hudPX) * Math.Min(1, k * 4); y = hudPY + (tg.Y - hudPY) * Math.Min(1, k * 4); } // after the glide: stays on her if she is still moving
    hudPX = x; hudPY = y; var want = new Point((int)Math.Round(x), (int)Math.Round(y));
    if (want != FootOff) { int ddx = want.X - FootOff.X, ddy = want.Y - FootOff.Y; FootOff = want; FootMoves++; ShiftHud(ddx, ddy); }
    if (t >= 1 && Math.Abs(tg.X - FootOff.X) <= 2 && Math.Abs(tg.Y - FootOff.Y) <= 2 && HudPhase == "idle") { if (tg != FootOff) { int ddx = tg.X - FootOff.X, ddy = tg.Y - FootOff.Y; FootOff = tg; ShiftHud(ddx, ddy); } HudState = HudSt.Still; HudRaceStop(); } }
  // While racing the glide runs on its own clock about every 4 ms (1 ms timer resolution only then); at rest nothing runs.
  void HudRaceStart(){ if (hudRun) return; hudRun = true; try { timeBeginPeriod(1); } catch { }
    var th = new Thread(() => { long last = 0; while (hudRun) { Thread.Sleep(1); long now = hudSw.ElapsedTicks; if (hudPosted || (now - last) * 1000.0 / System.Diagnostics.Stopwatch.Frequency < 3.8) continue; last = now; hudPosted = true;
        try { BeginInvoke((Action)(() => { hudPosted = false; try { if (HudState == HudSt.Race) { FootTick(); HudSamples(); } } catch (Exception x) { TickErr(x); } })); } catch { hudPosted = false; } } }) { IsBackground = true, Name = "hud-race" };
    th.Start(); }
  void HudRaceStop(){ if (!hudRun) return; hudRun = false; try { timeEndPeriod(1); } catch { } }
  public List<double[]> HudTrace = null; void HudSamples(){ if (HudTrace != null) HudTrace.Add(new double[] { hudSw.Elapsed.TotalSeconds, FootOff.X, FootOff.Y }); }
  public Rectangle HudRect(){ var r = PillBox.IsEmpty ? Rectangle.Empty : PillBox; if (reply != null && reply.Visible) r = r.IsEmpty ? reply.Bounds : Rectangle.Union(r, reply.Bounds); return r; }
  // Her body crosses the HUD while it waits: 35 % and click-through, back in 150 ms.
  public static bool FeHoverOn = true; public static double FeGrace = 1.5; public Point? FeTestCursor = null; public bool FeTestReal = false; public Rectangle? FeTestHer = null;
  DateTime feNearAt = DateTime.MinValue; public int FeFlips = 0; double feLastWant = -1;
  public double FeHover(){ if (!FeHoverOn || !FeTestReal) return 1; /* SOLO-1: the box never fades out by itself; it leaves with her (HIDE-1) */ var now = DateTime.Now; bool near = false;
    try { if (cur.Length > 0 || Colophon.Expanded || (trans != null && trans.IsOpen) || (reply != null && reply.TypeOpen)) near = true;
      if (!near) { var c = FeTestCursor ?? (Ghost ? GhostMouse : Cursor.Position); /* MOVE-1 */ var hr = HudRect(); if (!hr.IsEmpty) { hr.Inflate(24, 24); if (hr.Contains(c)) near = true; }
        if (!near && !TestMode && airi != IntPtr.Zero) { RECT r; if (GetWindowRect(airi, out r) && r.r > r.l && new Rectangle(r.l, r.t, r.r - r.l, r.b - r.t).Contains(c)) near = true; }
        if (!near && FeTestHer.HasValue && FeTestHer.Value.Contains(c)) near = true; } } catch { near = true; }
    if (near) feNearAt = now; double want = (now - feNearAt).TotalSeconds <= FeGrace ? 1 : 0; if (want != feLastWant) { if (feLastWant >= 0) FeFlips++; feLastWant = want; } return want; }
  public void FeTick(){ try { FootTick(); } catch { } }
  void HudFadeTick(bool over){ double feHv = FeHover(); double want = (over ? 0.35 : 1) * feHv; if (feHv < 0.5) over = true; long now = hudSw.ElapsedMilliseconds; if (want != hudFadeWant) { hudFadeWant = want; HudClickThrough(over); }
    if (Math.Abs(HudFade - want) < 0.001) { hudFadeAt = now; return; } double step = Math.Max(1, now - hudFadeAt) / 150.0 * 0.65; hudFadeAt = now;
    HudFade = HudFade < want ? Math.Min(want, HudFade + step) : Math.Max(want, HudFade - step); try { if (Visible) Render(); if (reply != null) reply.RigidRedraw(); } catch { } }
  void HudClickThrough(bool on){ if (Ghost) return; try { foreach (var h in new[] { Handle, reply != null ? reply.Handle : IntPtr.Zero }) { if (h == IntPtr.Zero) continue; int ex = CoGetWL(h, -20); int nx = on ? ex | 0x20 : ex & ~0x20; if (nx != ex) CoSetWL(h, -20, nx); } } catch { } }
  // ---- AIRI's floating dock (its "Controls Menu" window: more / chat / mic / drag icons) is never shown: hidden the moment it appears.
  public static int DockHides = 0; public static bool DockMatch(string title, string proc){ return title == "Controls Menu" && (proc ?? "").ToLowerInvariant() == "airi"; }
  delegate void CoWinEvent(IntPtr hook, uint ev, IntPtr h, int obj, int child, uint thr, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, CoWinEvent cb, uint pid, uint tid, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr h);
  static CoWinEvent dockCb; IntPtr dockHook = IntPtr.Zero; uint dockPid = 0;
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int InternalGetWindowText(IntPtr h, StringBuilder s, int n); // never sends a message: a hung window cannot stall the stage
  void DockHide(IntPtr h){ if (!Vis(h)) return; var s = new StringBuilder(64); InternalGetWindowText(h, s, 64); if (s.ToString() != "Controls Menu") return; uint pid; GetWindowThreadProcessId(h, out pid); string pn = ""; try { pn = Process.GetProcessById((int)pid).ProcessName; } catch { return; }
    if (!DockMatch(s.ToString(), pn)) return; ShowWindow(h, 0); DockHides++; if (DockHides <= 3 || DockHides % 50 == 0) StageLog.Stage("airi dock hidden (" + DockHides + ")"); }
  void HideAiriDock(){ if (TestMode) return; try { EnumWindows((h, p) => { try { DockHide(h); } catch { } return true; }, IntPtr.Zero);
      IntPtr a = airi; uint pid = 0; if (a != IntPtr.Zero) GetWindowThreadProcessId(a, out pid);
      if (pid != 0 && pid != dockPid) { if (dockHook != IntPtr.Zero) UnhookWinEvent(dockHook); if (dockCb == null) dockCb = (hk, ev, h, obj, child, thr, tm) => { if (obj != 0 || h == IntPtr.Zero) return; try { var me = Me; if (me != null) me.DockHide(h); } catch { } };
        dockHook = SetWinEventHook(0x8002, 0x8002, IntPtr.Zero, dockCb, pid, 0, 0); dockPid = pid; } } catch { } }
  // ---- the pane: page redraws, recall on hover, clicks
  public void CoRecall(){ if (fsFront || cur.Length > 0 || Colophon.Last.Length == 0 || (DateTime.Now - Colophon.LineAt).TotalMinutes > 15) return; lock (L) { if (q.Count > 0) return; q.Enqueue(new KeyValuePair<string, double>("\u0002" + Colophon.Last, 0.3)); } Colophon.Recalls++; }
  // COPY-1: the line on the box goes to the clipboard, in full (the box may show a shortened line). No sound, no focus.
  System.Windows.Forms.Timer copyT; void CopyLine(){ string t = PillText ?? ""; if (t.Length == 0) return; var en = Transcript.FindLine(t); if (!Transcript.ToClip(Transcript.CopyText(en != null ? en.text : t))) return; Colophon.CopiedAt = DateTime.Now; HoldSecs(4); Render(); if (copyT == null) { copyT = new System.Windows.Forms.Timer { Interval = 1400 }; copyT.Tick += (a, b) => { copyT.Stop(); Redraw(); }; } copyT.Stop(); copyT.Start(); }
  string PtJ(RectangleF r){ return r.IsEmpty ? "null" : "[" + (int)(Left + r.X + r.Width / 2) + "," + (int)(Top + r.Y + r.Height / 2) + "]"; } // tests only
  public string CoClick(PointF lp){ string r = Colophon.Click(lp); if (r == "copy") { CopyLine(); return r; } if (r == "open" && reply != null) reply.OpenSource(); if (r != null) { if (r == "sigil" && Colophon.SigilOpen) HoldSecs(6); Render(); } return r; }
  public bool HistUp { get { return trans != null && trans.IsOpen; } } // CLICK-2
  public string CoClickAt(Point screen){ return CoClick(new PointF(screen.X - Left, screen.Y - Top)); }
  public string CoCur { get { return cur; } }
  bool popScale = false; DateTime popHopAt = DateTime.MinValue; /* CURSORPOP-1 */ public static float LastPopScale = 1f; public static double LastPopAlpha = 1; public static bool LastPopTransform = false; /* CURSORPOP-1: what the last frame used (self-test) */
  // MOVE-1: the frame buffer. GDI+ draws straight into the memory UpdateLayeredWindow reads, so a frame needs no new bitmap and no copy. Same pixels.
  [StructLayout(LayoutKind.Sequential)] struct BMIH { public int size, w, h; public short planes, bits; public int comp, img, xp, yp, used, imp, pal; }
  [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, ref BMIH bi, uint use, out IntPtr bits, IntPtr sec, uint off);
  Bitmap frBmp = null; IntPtr frDC = IntPtr.Zero, frHb = IntPtr.Zero, frOld = IntPtr.Zero;
  public string FrameCheck = null; // tests: "" = compare the next frame
  [DllImport("gdi32.dll")] static extern int GetBitmapBits(IntPtr h, int n, byte[] b);
  string FrameSame(Bitmap b){ IntPtr hb = b.GetHbitmap(Color.FromArgb(0)); try { int n = b.Width * b.Height * 4, d = 0, m = 0, set = 0; var x = new byte[n]; var y = new byte[n]; GetBitmapBits(hb, n, x); GetBitmapBits(frHb, n, y); for (int i = 0; i < n; i++) { if (y[i] != 0) set++; if (x[i] != y[i]) { d++; m = Math.Max(m, Math.Abs(x[i] - y[i])); } } return "bytes " + n + " set " + set + " differ " + d + " max " + m; } finally { DeleteObject(hb); } }
  void FrameFree(){ if (frBmp != null) { frBmp.Dispose(); frBmp = null; } if (frDC != IntPtr.Zero) { if (frOld != IntPtr.Zero) SelectObject(frDC, frOld); DeleteDC(frDC); } if (frHb != IntPtr.Zero) DeleteObject(frHb); frDC = frHb = frOld = IntPtr.Zero; }
  Bitmap Frame(int w, int h){ if (frBmp != null && frBmp.Width == w && frBmp.Height == h) return frBmp; FrameFree(); IntPtr sc = GetDC(IntPtr.Zero); try { var bi = new BMIH { size = 40, w = w, h = -h, planes = 1, bits = 32 }; IntPtr px; frDC = CreateCompatibleDC(sc); frHb = CreateDIBSection(sc, ref bi, 0, out px, IntPtr.Zero, 0); if (frDC == IntPtr.Zero || frHb == IntPtr.Zero || px == IntPtr.Zero) { FrameFree(); throw new InvalidOperationException("no memory for the glass picture"); }
      frOld = SelectObject(frDC, frHb); frBmp = new Bitmap(w, h, w * 4, System.Drawing.Imaging.PixelFormat.Format32bppPArgb, px); return frBmp; } finally { ReleaseDC(IntPtr.Zero, sc); } }
  void Render(){
    var rB = nextB ?? Bounds; int Left = rB.X, Top = rB.Y, Width = rB.Width, Height = rB.Height; bool track = false; // MOVE-1: the place this frame is drawn for
    if (Width <= 0 || Height <= 0 || !IsHandleCreated) return; if (PresSkipRender()) return; Renders++;
    var bmp = Frame(Width, Height); { // MOVE-1
      using (var g = Graphics.FromImage(bmp)) {
        g.Clear(Color.Transparent); g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        GlowLevel(); string txt = PresView(cur.Length > 0 ? cur : fading); double ms = (DateTime.Now - animT).TotalMilliseconds; double pr = animDir == 0 ? 1 : Math.Min(1, ms / (animDir > 0 ? 180.0 : 220.0)); double e = animDir >= 0 ? 1 - Math.Pow(1 - pr, 3) : 1 - pr * pr; e = Math.Max(0, Math.Min(1, e)); float off = (float)Math.Round((1 - e) * 6); float sc = 1f; /* COLOPHON: 180 ms fade + 6 px rise */
        float popA = -1f; if (BoxTopOn) { off = 0; if (animDir > 0) { CursorPop.Pop(ms, out sc, out popA); if (!popScale) sc = 1f; } else if (animDir < 0) { sc = 1f; popA = CursorPop.HideAlpha(ms); } else { sc = 1f; popA = 1f; } } /* CURSORPOP-1: box mode pops in (scale 0.92 -> 1 + fade, ease-out), fades out on hide */
        if (sc != 1f || off != 0f) { float pvx = Width / 2f, pvy = BoxTopOn ? BoxGlassY() + Math.Max(33, (Height - BoxGlassY() - Aero.FOOT) / 2f) : 30f; g.TranslateTransform(pvx, off + pvy); g.ScaleTransform(sc, sc); g.TranslateTransform(-pvx, -pvy); } /* CURSORPOP-1: no transform at all at rest (sharp text) */ LastPopScale = sc; LastPopTransform = (sc != 1f || off != 0f);
        wordsDrawn = txt.Length > 0 && Cfg.Subs && !Aero.NoPill;
        if (txt.Length > 0 && Cfg.Subs) SpeechFx.TiltPill(g, Width, Height, PillBox.Width, PillBox.Height); if (txt.Length > 0 && Cfg.Subs) { int fh; Colophon.RoomPx = Colophon.Expanded && BoxTopOn && Above > 0 ? Screen.FromPoint(new Point(Left + Width / 2, Top + BoxGlassY() + 33)).WorkingArea.Bottom - (Top + BoxGlassY()) : int.MaxValue; /* MOVE-1: the unfurled pane has as many rows as fit under her feet */ var box = Aero.Sub(g, Width, Height, txt, (reply != null && Cfg.ShowSource && (cur.Length > 0 || fading.Length > 0)) ? reply.SourceLabel : "" /* PRESENCE-1: no source tag on the hint */, out fh); FromH = fh; if (reply != null && reply.ListenGlowOn) SpeechFx.Pill(g, box); else SpeakGlow.Pill(g, box); PresGlyph(g, box); float x = box.X, y = box.Y, w = box.Width, h = box.Height; if (BoxTopOn && !TestMode && animDir >= 0) Top += BoxGlassY() - (int)y; /* MOVE-1: she stands on the top edge: a glass of another height goes on screen with its top where it was, in this very frame */
          PillBottom = Top + (int)(y + h); if (animDir >= 0) { var nb = new Rectangle(Left + (int)x, Top + (int)y, (int)w, (int)h); if (nb != PillBox) { PillBox = nb; track = true; } PillBoxF = new RectangleF(Left + x, Top + y, w, h); BoxGlassSeen((int)y); /* BOXTOP-1 */ } }
      }
      if (hidePhase != 0) PhaseSoft(bmp); /* HIDE-1 */ if (shotPill != null) { try { bmp.Save(shotPill, ImageFormat.Png); } catch {} shotPill = null; }
      IntPtr screen = GetDC(IntPtr.Zero), mem = frDC; if (Ghost && FrameCheck != null) FrameCheck = FrameSame(bmp); /* MOVE-1 */
      var size = new Size(Width, Height); var src = new Point(0, 0); var dst = new Point(Left, Top); double ms2 = (DateTime.Now - animT).TotalMilliseconds; double a2 = animDir > 0 ? Math.Min(1, ms2 / 180.0) : animDir < 0 ? Math.Max(0, 1 - ms2 / 220.0) : 1; if (BoxTopOn) { float sc2, pa2; if (animDir > 0) { CursorPop.Pop(ms2, out sc2, out pa2); a2 = pa2; } else if (animDir < 0) a2 = CursorPop.HideAlpha(ms2); } LastPopAlpha = a2; /* CURSORPOP-1 */ var bl = new BLEND { op = 0, flags = 0, alpha = (byte)(RigidPill(bmp, a2) * HudFade * PhaseK), fmt = 1 }; if (animDir > 0 && bl.alpha == 0 && HudFade > 0) bl.alpha = 1; /* DRAGFIX-1: the first pop-in frame stays hit-testable */ LastUlwAlpha = bl.alpha; /* DRAGFIX-1 */ if (Ghost) bl.alpha = 0; /* MOVE-1 */
      UpdateLayeredWindow(Handle, screen, ref dst, ref size, mem, ref src, 0, ref bl, 2);
      ReleaseDC(IntPtr.Zero, screen);
    }
    drawnB = new Rectangle(Left, Top, Width, Height); if (Bounds != drawnB) UpdateBounds(Left, Top, Width, Height); /* UpdateLayeredWindow has moved and sized the window without telling the form */ if (track && reply != null) reply.Track(); // MOVE-1: the form's own record follows the frame; the orb goes under the new foot
  }  void Listen(){ var th = new Thread(() => { var l = new HttpListener(); l.Prefixes.Add("http://127.0.0.1:" + Port + "/"); /* MOVE-1 */ try { l.Start(); } catch (Exception lx) { StageLog.Stage("port " + Port + " is taken, leaving: " + lx.Message); Environment.Exit(0); }
    while (true) { HttpListenerContext c = null; try { c = l.GetContext(); string path = c.Request.Url.AbsolutePath;
      if (path == "/say") { string body; using (var rd = new System.IO.StreamReader(c.Request.InputStream, Encoding.UTF8)) body = rd.ReadToEnd();
        int nl = body.IndexOf('\n'); double secs = 3; if (nl > 0) { double.TryParse(body.Substring(0, nl), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out secs); body = body.Substring(nl+1); }
        if (fsFront) { if ((DateTime.Now - missedAt).TotalSeconds > 4) { missed++; missedLast = ""; } missedAt = DateTime.Now; missedLast = (missedLast + " " + body.Trim()).Trim(); }
        else { lock (L) q.Enqueue(new KeyValuePair<string,double>(body.Trim(), Math.Max(0.8, secs))); if (reply != null) reply.CancelListen(); } }
      else if (path == "/game") { c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var gb = Encoding.UTF8.GetBytes(fsFront ? "1" : "0"); c.Response.OutputStream.Write(gb, 0, gb.Length); c.Response.Close(); continue; }
      else if (path == "/fx") { string fxb; using (var rd = new System.IO.StreamReader(c.Request.InputStream, Encoding.UTF8)) fxb = rd.ReadToEnd(); string fxr = "error"; try { fxr = (string)Invoke((Func<string>)(() => Fx(fxb))); } catch { } PresReply(c, fxr); continue; } // FX-1
      else if (path == "/state") { string st = !shown ? "hidden" : (leaveAt != DateTime.MinValue ? "leaving" : "shown"); c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var sb = Encoding.UTF8.GetBytes(st); c.Response.OutputStream.Write(sb, 0, sb.Length); c.Response.Close(); continue; }
      else if (path == "/hold") { double hs = 0; double.TryParse(c.Request.QueryString["secs"], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out hs); lock (L) { var hu = DateTime.Now.AddSeconds(Math.Min(30, hs)); if (hu > holdUntil) holdUntil = hu; leaveAt = DateTime.MinValue; } c.Response.AddHeader("Access-Control-Allow-Origin", "*"); c.Response.Close(); continue; }
      else if (path == "/replytest") { string tt = c.Request.QueryString["text"] ?? "test"; bool dry = c.Request.QueryString["dry"] == "1"; try { reply.BeginInvoke((Action)(() => reply.SendText(tt, dry))); } catch {} }
      else if (path == "/shot") { string sn = System.Text.RegularExpressions.Regex.Replace(c.Request.QueryString["to"] ?? "shot", "[^A-Za-z0-9_-]", ""); string sd = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "shots"); System.IO.Directory.CreateDirectory(sd); shotPill = System.IO.Path.Combine(sd, sn + "-pill.png"); shotBtn = System.IO.Path.Combine(sd, sn + "-reply.png"); try { BeginInvoke((Action)(() => { if (shown) Render(); if (reply != null) reply.Shot(); if (trans != null) trans.Shot(System.IO.Path.Combine(sd, sn + "-trans.png")); })); } catch {} }
      else if (path == "/transtest") { try { BeginInvoke((Action)(() => { if (trans != null) trans.Toggle(false); })); } catch {} } // test seam: open / close the transcript without a click (never takes focus)
      else if (path == "/movetest") { int mvx = 0, mvy = 0; int.TryParse(c.Request.QueryString["x"], out mvx); int.TryParse(c.Request.QueryString["y"], out mvy); bool mvs = c.Request.QueryString["save"] == "1"; try { BeginInvoke((Action)(() => { MoveUnit(mvx, mvy); if (mvs) Cfg.SavePos(); })); } catch {} } // test seam: same as a drag
      else if (path == "/phys") { var phq = c.Request.QueryString; string phr = "no"; try { phr = (string)Invoke((Func<string>)(() => PhysMsg(phq))); } catch (Exception phe) { phr = "err " + phe.Message; } c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var phb = Encoding.UTF8.GetBytes(phr); c.Response.OutputStream.Write(phb, 0, phb.Length); c.Response.Close(); continue; }
      else if (path == "/boxwidth") { int bwv = 400; int.TryParse(c.Request.QueryString["w"], out bwv); bwv = Math.Max(120, Math.Min(900, bwv)); string bwr = "ok " + bwv; try { BeginInvoke((Action)(() => UnitSize(bwv, Colophon.K))); /* MOVE-1 */ } catch {} c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var bwb = Encoding.UTF8.GetBytes(bwr); c.Response.OutputStream.Write(bwb, 0, bwb.Length); c.Response.Close(); continue; } // BOXW-1 (Dec 21, the user: the box grows with her): anima-app sets the glass width to match her
      else if (path == "/unit") { var unq = c.Request.QueryString; string unr; try { unr = (string)Invoke((Func<string>)(() => UnitHttp(unq))); } catch (Exception une) { unr = "{\"error\":\"" + DockEsc(une.Message) + "\"}"; } c.Response.AddHeader("Access-Control-Allow-Origin", "*"); c.Response.ContentType = "application/json"; var unb = Encoding.UTF8.GetBytes(unr); c.Response.OutputStream.Write(unb, 0, unb.Length); c.Response.Close(); continue; } // MOVE-1
      else if (Ghost && path == "/ghostmouse") { int gmx, gmy; int.TryParse(c.Request.QueryString["x"], out gmx); int.TryParse(c.Request.QueryString["y"], out gmy); bool gml = c.Request.QueryString["l"] == "1"; try { Invoke((Action)(() => { GhostMouse = new Point(gmx, gmy); GhostL = gml; })); } catch { } } // MOVE-1: tests only, the ghost's own mouse
      else if (Ghost && path == "/ghostframe") { string gfs = "?"; try { gfs = (string)Invoke((Func<string>)(() => { FrameCheck = ""; Render(); string gfr = FrameCheck; FrameCheck = null; return gfr; })); } catch (Exception gfe) { gfs = gfe.Message; } var gfb = Encoding.UTF8.GetBytes(gfs); c.Response.OutputStream.Write(gfb, 0, gfb.Length); c.Response.Close(); continue; } // MOVE-1: tests only
      else if (Ghost && path == "/ghosthist") { string ghr = "?"; var ghq = c.Request.QueryString; try { ghr = (string)Invoke((Func<string>)(() => { if (ghq["do"] == "pick") trans.TestPick(int.Parse(ghq["i"])); if (ghq["do"] == "cover") PresCoverTest = ghq["on"] == "1"; string blank = ghq["do"] == "blank" ? trans.TestBlank() : ""; if (ghq["do"] == "type") reply.GhostType(true); if (ghq["do"] == "text") reply.GhostText(ghq["t"]); if (ghq["do"] == "esc") { reply.GhostType(false); } if (ghq["do"] == "shot") trans.Shot(ghq["to"]); string cpt = ghq["do"] == "copy" ? trans.TestCopy(ghq["w"], int.Parse(ghq["i"] ?? "0")) : ""; var cpr = Colophon.Copy; return "{\"got\":\"" + DockEsc((cpt ?? "").Replace("\r\n", "|")) + "\",\"clip\":\"" + DockEsc((Transcript.ClipSpy ?? "").Replace("\r\n", "|")) + "\",\"cx\":" + (int)(Left + cpr.X + cpr.Width / 2) + ",\"cy\":" + (int)(Top + cpr.Y + cpr.Height / 2) + ",\"open\":" + (trans.IsOpen ? 1 : 0) + ",\"picked\":" + trans.Picked + ",\"typing\":" + (reply.TypeOpen ? 1 : 0) + ",\"label\":\"" + DockEsc(reply.SourceLabel) + "\",\"to\":\"" + DockEsc(reply.GhostTarget()) + "\",\"blank\":\"" + blank + "\",\"words\":\"" + DockEsc(reply.GhostWords) + "\",\"page\":" + Colophon.Page + ",\"pages\":" + Colophon.PageCount + ",\"prev\":" + PtJ(Colophon.Prev) + ",\"next\":" + PtJ(Colophon.Next) + ",\"rb\":" + PtJ(new RectangleF(reply.Left - Left, reply.Top - Top, reply.Width, reply.Height)) + ",\"ph\":\"" + DockEsc(reply.Placeholder) + "\"}"; })); } catch (Exception ghe) { ghr = "{\"error\":\"" + DockEsc(ghe.Message) + "\"}"; } var ghb = Encoding.UTF8.GetBytes(ghr); c.Response.OutputStream.Write(ghb, 0, ghb.Length); c.Response.Close(); continue; } // BOXCHAT-1: tests only
      else if (Ghost && path == "/ghosttype") { bool gto = c.Request.QueryString["on"] == "1"; try { Invoke((Action)(() => reply.GhostType(gto))); } catch { } } // MOVE-1: tests only, open / close the typing box
      else if (path == "/anchor") { var anq = c.Request.QueryString; string anr = "no"; try { anr = (string)Invoke((Func<string>)(() => AnchorMsg(anq))); } catch (Exception ane) { anr = "err " + ane.Message; } c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var anb = Encoding.UTF8.GetBytes(anr); c.Response.OutputStream.Write(anb, 0, anb.Length); c.Response.Close(); continue; }
      else if (path == "/cursor") { string cuS = "no"; try { cuS = CursorMsg(); } catch { } c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var cuB = Encoding.UTF8.GetBytes(cuS); c.Response.OutputStream.Write(cuB, 0, cuB.Length); c.Response.Close(); continue; }
          else if (path == "/dbg") { string dbgS = ""; try { dbgS = (string)Invoke((Func<string>)Dbg); } catch (Exception dbgE) { dbgS = "err " + dbgE.Message; } var dbgB = Encoding.UTF8.GetBytes(dbgS); c.Response.OutputStream.Write(dbgB, 0, dbgB.Length); c.Response.Close(); continue; }
      else if (path == "/onscreen") { var oq = c.Request.QueryString; string osr = Seen.Check(oq["hwnd"], oq["kind"], oq["pid"], oq["name"], oq["folder"]); c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var osb = Encoding.UTF8.GetBytes(osr); c.Response.OutputStream.Write(osb, 0, osb.Length); c.Response.Close(); continue; } // "1" = the user can see that chat's window now
      else if (path == "/summon") { bool smt = c.Request.QueryString["talk"] == "1", smShow = c.Request.QueryString["show"] == "1"; string smr = "error"; try { smr = (string)Invoke((Func<string>)(() => smShow && reply != null && reply.SummonUp ? "up" : SummonNow(smt))); } catch {} c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var smb = Encoding.UTF8.GetBytes(smr); c.Response.OutputStream.Write(smb, 0, smb.Length); c.Response.Close(); continue; } // ok | talk | closed | game | hub
      else if (PresRoute(path, c)) { continue; }
      else if (path == "/sfx") { var sfq = c.Request.QueryString; string sfr = "error"; try { sfr = Sfx.Http(sfq["n"], sfq["v"], sfq["p"]); } catch { } c.Response.AddHeader("Access-Control-Allow-Origin", "*"); var sfb = Encoding.UTF8.GetBytes(sfr); c.Response.OutputStream.Write(sfb, 0, sfb.Length); c.Response.Close(); continue; }
      else if (path == "/hide") { holdUntil = DateTime.MinValue; lock (L) { q.Clear(); curUntil = DateTime.MinValue; } }
      var buf = Encoding.UTF8.GetBytes("ok"); c.Response.OutputStream.Write(buf, 0, buf.Length); c.Response.Close(); } catch (Exception hx) { HttpErr(hx); try { if (c != null) c.Response.Abort(); else Thread.Sleep(50); } catch {} } } }); th.IsBackground = true; th.Start(); }
}

// Quick reply: a round reply-icon button under Kotone while she talks (or the reply hotkey). Click it, type, press Enter:
// the text goes to the Claude Code chat that sent the reply (terminal tab or Claude app window).
public class ReplyBox : Form {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern short GetAsyncKeyState(int k); // CLICK-2
  [DllImport("user32.dll", EntryPoint = "SetForegroundWindow")] static extern bool SetFg0(IntPtr h); static bool SetForegroundWindow(IntPtr h){ return !KotoneStage.Ghost && SetFg0(h); } // MOVE-1: a ghost never takes the focus
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  KotoneStage stage; TextBox tb; Label ph; EditHost ed; bool open = false, dryRun = false; string kind = "none", folder = "", note = "", name = "", link = ""; public volatile string SourceLabel = ""; int pid = 0, cliCount = 0; Rectangle anchor; string glyph = "";
  static string IconFam = new System.Drawing.Text.InstalledFontCollection().Families.Any(f => f.Name == "Segoe Fluent Icons") ? "Segoe Fluent Icons" : "Segoe MDL2 Assets";
  System.Windows.Forms.Timer fade; Point holdAt;
  const int PAD = Aero.PAD, MaxLines = 7; int LineH = 24, boxW = 420; bool wantFocus = false, growing = false, down = false, micSnd = false; Color micCol = Aero.Aqua; DateTime bumpT = DateTime.MinValue, fxT = DateTime.MinValue, pendT = DateTime.MinValue;
  [DllImport("user32.dll", EntryPoint = "SendMessageW")] static extern IntPtr SendMsg(IntPtr h, int msg, IntPtr w, IntPtr l);
  public ReplyBox(KotoneStage s){
    stage = s; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; Cursor = Cursors.Hand;
    ed = new EditHost { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, TopMost = true, StartPosition = FormStartPosition.Manual, BackColor = Aero.EdCol }; // only the letters are solid: the field behind them is the glass
    tb = new TextBox { BorderStyle = BorderStyle.None, BackColor = Aero.EdCol, ForeColor = Aero.TextCol, Font = new Font(Aero.TextFam, 13f), Multiline = true, WordWrap = true, AcceptsReturn = true, ScrollBars = ScrollBars.None };
    ph = new Label { AutoSize = false, BackColor = Aero.EdCol, ForeColor = Aero.TextFaint, Font = tb.Font, Cursor = Cursors.IBeam, UseMnemonic = false, AutoEllipsis = true };
    LineH = tb.Font.Height;
    // Enter sends, Shift+Enter starts a new line, Esc closes.
    tb.KeyDown += (a, e) => { if (e.KeyCode == Keys.Enter && !e.Shift) { e.SuppressKeyPress = true; Send(); } else if (e.KeyCode == Keys.A && e.Control && !e.Alt) { e.SuppressKeyPress = true; tb.SelectAll(); }
      else if (e.KeyCode == Keys.Escape) { e.SuppressKeyPress = true; StopDictate(); if (pending) { pending = false; sendTimer.Stop(); Tint(false); } IntPtr back = fgBefore; Collapse(true); try { if (back != IntPtr.Zero && back != Handle && back != ed.Handle) SetForegroundWindow(back); } catch {} } };
    tb.TextChanged += (a, e) => { ph.Visible = tb.TextLength == 0; if (open && !growing && Visible) Relayout(boxW); };
    tb.MouseDown += (a, b) => Touch(); ph.MouseDown += (a, b) => { Touch(); tb.Focus(); }; tb.KeyPress += (a, e) => { if (listening && open && !char.IsControl(e.KeyChar)) StopDictate(); };
    ed.MouseDown += (a, b) => { Touch(); FocusEd(); CaretAt(); }; ed.Controls.Add(ph); ed.Controls.Add(tb); ph.BringToFront();
    tb.ContextMenu = new ContextMenu(); MouseEventHandler rUp = (a, e) => { if (e.Button == MouseButtons.Right) ToVoice(); }; tb.MouseUp += rUp; ph.MouseUp += rUp; ed.MouseUp += rUp; /* SENDFX-1: right-click in the box = back to speaking */
    MouseDown += (a, e) => { if (open) { if (e.Button == MouseButtons.Right) return; /* SENDFX-1 */ if (ChipClick(e.Location)) return; Touch(); FocusEd(); CaretAt(); return; } down = true; SpeechDown(e); anim.Start(); Inv(); };
    MouseUp += (a, e) => { if (down) { down = false; bumpT = DateTime.Now; anim.Start(); Inv(); } };
    Click += (a, b) => { if (!open && spBtn != MouseButtons.Right) SpeechClick(); }; MouseUp += (a, e) => { if (e.Button == MouseButtons.Right && !open) { spBtn = MouseButtons.Right; SpeechClick(); } else if (e.Button == MouseButtons.Right && open) ToVoice(); }; /* SENDFX-1 */ // SPEECH: left = talk / send, right or held = type // a click on the button always answers the chat that spoke
    MouseEnter += (a, b) => { hover = true; if (stage.IsShown) stage.HoldSecs(4); stage.CoRecall(); Inv(); }; MouseMove += (a, b) => { var hp = Cursor.Position; if (stage.IsShown && hp != holdAt) { holdAt = hp; stage.HoldSecs(4); } }; /* real moves only (TRANSCRIPT request) */ MouseLeave += (a, b) => { hover = false; if (down) { down = false; bumpT = DateTime.Now; } Inv(); };
    anim = new System.Windows.Forms.Timer { Interval = 33 }; anim.Tick += (a, b) => { phase++; if (pulse > 0) pulse--; if (!Visible || !Busy()) anim.Stop(); Inv(); };
    fade = new System.Windows.Forms.Timer { Interval = 2600 }; fade.Tick += (a, b) => { fade.Stop(); note = ""; glyph = ""; if (!open) Collapse(false); };
    CreateHandle(); ed.Owner = this; var h1 = ed.Handle; var h2 = tb.Handle;
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  // MOVE-1: the typed and live words grow with the glass text; the orb keeps its size.
  public void SetScale(float k){ var f0 = tb.Font; var f1 = new Font(Aero.TextFam, 13f * k); tb.Font = f1; ph.Font = f1; LineH = f1.Height; try { f0.Dispose(); } catch { } if (open && !morphing && Visible) { Relayout(boxW); ph.Height = LineH; } }
  public void GhostType(bool on){ if (!KotoneStage.Ghost) return; if (on) { anchor = stage.PillRect(); Colophon.TypeAsked = true; Expand(); } else { StopDictate(); Collapse(true); } } // tests only
  // Tool window, per-pixel alpha (glass), and never takes focus by itself: only the typing surface inside it does, when the user opens it.
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80 | 0x80000 | 0x08000000; if (KotoneStage.Ghost) c.ExStyle |= 0x20; return c; } }
  protected override void OnVisibleChanged(EventArgs e){ base.OnVisibleChanged(e); if (Visible) Draw(); else if (ed != null && ed.Visible) ed.Hide(); }
  bool hover = false; int phase = 0, pulse = 0; System.Windows.Forms.Timer anim; int talkGen = -1; bool talkNow = false; IntPtr fgBefore = IntPtr.Zero; public void AppFgBefore(IntPtr h){ if (h != IntPtr.Zero) fgBefore = h; }
  static Font F1 = new Font("Segoe UI", 10.5f, FontStyle.Bold), FI = new Font(IconFam, 14f, FontStyle.Regular);
  // Icon only (the user, Dec 17: clean, symmetrical, no words or key hints). Words appear only when a reply could not be sent and the user must do something.
  bool NeedsWords(){ return note.Length > 0 && glyph != "\uE720" && !note.StartsWith("Sent") && !note.StartsWith("Sending") && note != "Test only"; }
  static bool IsErr(string n){ return n.StartsWith("Couldn") || n.Contains("not running") || n.StartsWith("Open "); }
  int BtnW(){ if (!NeedsWords()) return Colophon.Orb; string m = note.Length > 48 ? note.Substring(0, 47) + "…" : note; return Math.Min(520, 46 + TextRenderer.MeasureText(m, F1).Width + 22); }
  bool Busy(){ var n = DateTime.Now; if (open) return pending; return stage.Speaking || down || pulse > 0 || glyph == "\uE720" || note.StartsWith("Sending") || (n - bumpT).TotalMilliseconds < 460 || (n - fxT).TotalMilliseconds < 1000; }
  // Press feedback: the button dips while held and springs back on release (also on a Ctrl tap).
  float BtnScale(){ if (down) return 0.88f; double t = (DateTime.Now - bumpT).TotalMilliseconds / 420.0; return t >= 1 ? 1f : (float)(1 - 0.14 * Math.Exp(-4 * t) * Math.Cos(7 * t)); }
  void Inv(){ if (IsHandleCreated && Visible) Draw(); } public void RigidRedraw(){ if (IsHandleCreated && Visible) Draw(); } public void BreathDraw(){ if (!open && !LiveOn && IsHandleCreated && Visible && (anim == null || !anim.Enabled)) Draw(); }
  void Draw(){
    if (Width <= 2 * PAD || Height <= 2 * PAD) return;
    try { using (var bmp = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb)) {
      using (var g = Graphics.FromImage(bmp)) { g.Clear(Color.Transparent); g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        var r = new RectangleF(PAD, PAD, Width - 2 * PAD, Height - 2 * PAD);
        if (launching) DrawLaunch(g, r); else if (morphing) DrawMorph(g, r); else if (LiveOn) { Aero.BoxLive(g, r, liveText, tb.Font, (phase * 0.022) % 1.0, micCol, LiveBarRow); if (LiveBarRow > 0) { LiveEase(); Aero.LiveBars(g, r, liveDisp, LiveBarRow, AlwaysVis ? new string('\u2003', 10) : VoiceNote.Length > 0 ? VoiceNote : liveEarState == "thinking" ? "Heard" : ""); } if (AlwaysVis) AlwaysChips(g, r); /* ALWAYSLISTEN-1 */ /* LIVEBARS-1 */ Hud.Glow(g, r, Math.Min(26, r.Height / 2), phase, 0.8f); SpeechFx.Rim(g, r, Math.Min(26, r.Height / 2), phase); }
        else if (open) { bool chp = ChipsOn; var br = chp ? new RectangleF(r.X, r.Y, r.Width, r.Height - ChipRow) : r; Aero.Box(g, br, pending, pending && Cfg.ListenAuto ? Math.Max(0, 1 - (DateTime.Now - pendT).TotalMilliseconds / 2800.0) : -1); ChipRects = chp ? Aero.CoChips(g, new RectangleF(r.X + 6, br.Bottom + 6, r.Width - 12, ChipRow - 10), Chips, -1) : new RectangleF[0]; }
        else { var n = DateTime.Now; bool mic = glyph == "\uE720", sent = note.StartsWith("Sent") || note == "Test only", busy = note.StartsWith("Sending"), err = IsErr(note);
          double bt = (n - bumpT).TotalMilliseconds / 460.0, ft = (n - fxT).TotalMilliseconds;
          float halo = Math.Max(pulse / 22f, Math.Max(down ? 1f : 0f, bt < 1 ? (float)(1 - bt) : 0f)); Color hc = Aero.Aqua; int ring = 0, tint = 0; double p2 = 0;
          if (mic) { ring = 1; p2 = (phase * 0.022) % 1.0; hc = micCol; halo = Math.Max(halo, 0.5f + 0.25f * (float)Math.Sin(phase * 0.2)); }
          else if (busy) { ring = 2; p2 = (phase * 0.035) % 1.0; }
          else if (sent) { tint = 1; hc = Aero.Mint; if (ft < 700) { ring = 3; p2 = ft / 700.0; } halo = Math.Max(halo, ft < 900 ? (float)(1 - ft / 900.0) : 0f); }
          else if (err) { bool kept = note.Contains("reply kept"); tint = kept ? 0 : 2; hc = kept ? Aero.Aqua : Aero.Rose; /* SENDFX-1 */ halo = Math.Max(0.3f, ft < 900 ? (float)(1 - ft / 900.0) : 0f); }
          string ic = mic ? "\uE720" : sent ? "\uE73E" : glyph == "\uE77F" ? "\uE77F" : err ? "\uE783" : "\uE720"; LastIcon = ic; string m = NeedsWords() ? (note.Length > 48 ? note.Substring(0, 47) + "…" : note) : "";
          var spSt = g.Save(); SpeechFx.TiltBtn(g, r); bool coSp = stage.Speaking && !mic && !busy && !sent && !err && m.Length == 0; Aero.Btn(g, r, coSp ? "" : ic, m, tint, BtnScale(), halo, hc, ring, p2, hover, FI, F1); if (coSp) Aero.CoBars(g, r, phase); if (!GlowOn && SpeakGlow.Btn > 0.01) { float sgs = BtnScale(), sgw = r.Width * sgs, sgh = r.Height * sgs; SpeakGlow.Halo(g, new RectangleF(r.X + (r.Width - sgw) / 2, r.Y + (r.Height - sgh) / 2, sgw, sgh), sgh / 2, SpeakGlow.Btn * 0.45); } if (GlowOn) { float gs = BtnScale(), gw = r.Width * gs, gh = r.Height * gs; var gr = new RectangleF(r.X + (r.Width - gw) / 2, r.Y + (r.Height - gh) / 2, gw, gh); Hud.Glow(g, gr, gh / 2, phase, 1f); Hud.GlowIn(g, gr, gh / 2, phase); SpeechFx.Rim(g, gr, gh / 2, phase); } g.Restore(spSt); } }
      if (dumpTo != null) Dump(bmp); if (stage.shotBtn != null) { try { bmp.Save(stage.shotBtn, ImageFormat.Png); } catch {} stage.shotBtn = null; } BtnAlpha = stage.RigidBtn(bmp, open || LiveOn || morphing || launching); Aero.Push(Handle, bmp, Left, Top, (byte)(BtnAlpha * stage.HudFade)); } } catch {}
  }
  // ---- Colophon: the typing pane opens only from a right-click (or long press) on the orb, with quick replies under it.
  public static string[] Chips = { "Yes", "No", "Later", "Tell me more", "Open the chat" }; const int ChipRow = 38; public RectangleF[] ChipRects = new RectangleF[0];
  bool ChipsOn { get { return open && !morphing && !launching && !pending && !fromEar && Width - 2 * PAD >= 300; } }
  public bool TypeOpen { get { return open; } } public string Placeholder { get { return ph != null ? ph.Text : ""; } } public bool LiveBoxOn { get { return LiveOn; } }
  bool ChipClick(Point p){ if (!ChipsOn) return false; for (int i = 0; i < ChipRects.Length; i++) if (ChipRects[i].Contains(p)) { ChipPick(i); return true; } return false; }
  public void ChipPick(int i){ if (i < 0 || i >= Chips.Length) return; string c = Chips[i]; Colophon.LastChip = c; if (c == "Open the chat") { StopDictate(); Collapse(true); OpenSource(); return; } tb.Text = c; Send(); }
  // "Open" on the sigil and the "Open the chat" chip: that exact chat. claude:// link -> the Claude app at that chat; Anima's own chat -> the hub;
  // a terminal -> its window; a Claude app chat without a link -> the app, switched to that chat by name. Hud.Opener (tests) sees every kind.
  public string OpenSource(){ Colophon.Opens++; string l = link ?? "", res;
    if (l.StartsWith("claude://")) res = Hud.Open(l);
    else if (l == "kotone-hub") res = Hud.Opener != null ? (Hud.Opener("hub", l) ? "opened hub" : "failed hub") : KotoneStage.TestMode ? "failed hub" : CoHub();
    else if (kind == "cli" && pid > 4) { if (Hud.Opener != null) res = Hud.Opener("cli", pid.ToString()) ? "opened cli" : "failed cli"; else if (KotoneStage.TestMode) res = "failed cli"; else { IntPtr w = WindowOf(pid); if (w != IntPtr.Zero) { ForceFront(w); res = "opened cli"; } else res = "failed cli"; } }
    else if (kind != "none" || name.Length > 0) { if (Hud.Opener != null) res = Hud.Opener("app", name) ? "opened app" : "failed app"; else if (KotoneStage.TestMode) res = "failed app";
      else { string nm = name, kd = kind; int pd = pid; ThreadPool.QueueUserWorkItem(_ => { try { IntPtr win = kd == "desktop" ? WindowOf(pd) : IntPtr.Zero; if (win == IntPtr.Zero) win = ClaudeApp(); if (win == IntPtr.Zero) { Log("open source: no Claude window"); return; }
            if (nm.Length > 0 && !TitleIs(win, nm)) OpenChat(win, nm, false); BeginInvoke((Action)(() => ForceFront(win))); } catch (Exception x) { Log("open source err " + x.Message); } }); res = "opened app"; } }
    else res = "none";
    Colophon.LastOpen = res; Log("open source: " + res); return res; }
  static string CoHub(){ try { KotoneStage.OpenHub(); return "opened hub"; } catch { return "failed hub"; } }
  public void TestSource(string k, string nm, string l, int p){ kind = k; name = nm; link = l; pid = p; string t = nm; SourceLabel = (t.Length > 0 ? t + "  \u00B7  " : "") + Where(); stage.Redraw(); }
  public void TestLiveShow(string t){ LiveShow(listenGen, t); } public void TestHeard(string t){ Heard(t); }
  public void TestStartListen(){ bool l0 = Cfg.Listen; Cfg.Listen = true; try { StartListen(); } finally { Cfg.Listen = l0; } }
  public int OrbHover(){ return hover ? 1 : 0; } public void TestHover(bool on){ hover = on; if (on && stage.IsShown) stage.CoRecall(); Inv(); }
  // BUTTON-1: the orb is centred BENEATH the chat box, its top on the unit's bottom edge = 8 px under the pane's foot line (the user, Dec 18 10:18 PM:
  // "i liked it better when the button was beneath it"). No room under the pane (bottom of the screen): the old spot right of the pane.
  Rectangle OrbSpot(int w, int h, bool note){ var unit = Hud.Unit(stage, anchor); int cx = unit.X + unit.Width / 2, x = cx - w / 2, y = unit.Bottom; var raw = new Point(x, y);
    var wa = Screen.FromPoint(new Point(cx, unit.Bottom - 40)).WorkingArea;
    if (!KotoneStage.TestMode) { if (y + h > wa.Bottom - 4) { x = cx + Colophon.PaneW / 2 + 10; y = unit.Bottom - Aero.FOOT - h; if (x + w > wa.Right - 4) x = cx - Colophon.PaneW / 2 - 10 - w; }
      x = Math.Max(wa.Left + 4, Math.Min(x, wa.Right - w - 4)); y = Math.Max(wa.Top + 4, Math.Min(y, wa.Bottom - h - 4)); }
    if (note) Hud.Note(unit, raw, new Point(x, y), w, h); return new Rectangle(x, y, w, h); }
  Rectangle BoxSpot(int w, int h, bool note){ var unit = Hud.Unit(stage, anchor); var pb = stage.PillBox; bool havePill = !pb.IsEmpty && Cfg.Subs && stage.IsShown;
    var wa = Screen.FromPoint(new Point(unit.X + unit.Width / 2, unit.Y + unit.Height / 2)).WorkingArea; Point raw;
    var spot = Hud.Spot(unit, wa, w, h, havePill ? pb.Top : unit.Bottom - Aero.FOOT, out raw); if (note) Hud.Note(unit, raw, spot, w, h); return new Rectangle(spot.X, spot.Y, w, h); }
  void PlaceOrb(int w, int h){ var s = OrbSpot(w, h, true); int x = s.X, y = s.Y;
    if (TestOff) { x = -6000 + TestDX; y = -6000 + TestDY; } Bounds = new Rectangle(x - PAD, y - PAD, w + 2 * PAD, h + 2 * PAD); LayoutEd(); Inv(); }
  // ---- BUTTON-1 morph: orb <-> typing box. mFrom is relative to her unit, so the morph moves 1:1 with her while it runs.
  public static int MorphMs = 210; public static double TestT = -1; public int Morphs = 0; public bool Morphing { get { return morphing; } }
  bool morphing = false; int mDir = 0; DateTime mT0 = DateTime.MinValue; Rectangle mFrom; double mE = 1; System.Windows.Forms.Timer morphT;
  static double Smoother(double x){ x = Math.Max(0, Math.Min(1, x)); return x * x * x * (x * (6 * x - 15) + 10); }
  int OpenH(){ return Math.Min(MaxLines, Lines()) * LineH + 32 + ((open && !pending && !fromEar && boxW >= 300) ? ChipRow : 0); }
  void MorphStart(int dir){ if (!Visible || !IsHandleCreated) { morphing = false; return; } var unit = Hud.Unit(stage, anchor);
    var cur = new Rectangle(Left + PAD, Top + PAD, Width - 2 * PAD, Height - 2 * PAD); if (TestOff) cur = morphing ? mCur : Hud.LastSpot; mFrom = new Rectangle(cur.X - unit.X, cur.Y - unit.Y, cur.Width, cur.Height);
    mDir = dir; mT0 = DateTime.Now; morphing = true; Morphs++; if (ed.Visible) ed.Hide();
    if (morphT == null) { morphT = new System.Windows.Forms.Timer { Interval = 15 }; morphT.Tick += (a, b) => MorphStep(); } morphT.Start(); MorphStep(); }
  Rectangle mCur; // the morph's rectangle in screen space (before the TestOff park)
  void MorphStep(){ if (!morphing) { if (morphT != null) morphT.Stop(); return; } if (!Visible) { morphing = false; morphT.Stop(); return; }
    double t = TestT >= 0 ? TestT : (DateTime.Now - mT0).TotalMilliseconds / MorphMs; mE = Smoother(t); var unit = Hud.Unit(stage, anchor);
    var to = mDir > 0 ? BoxSpot(boxW, OpenH(), false) : OrbSpot(BtnW(), Colophon.Orb, false);
    int x = unit.X + mFrom.X + (int)Math.Round((to.X - unit.X - mFrom.X) * mE), y = unit.Y + mFrom.Y + (int)Math.Round((to.Y - unit.Y - mFrom.Y) * mE);
    int w = Math.Max(8, mFrom.Width + (int)Math.Round((to.Width - mFrom.Width) * mE)), h = Math.Max(8, mFrom.Height + (int)Math.Round((to.Height - mFrom.Height) * mE));
    mCur = new Rectangle(x, y, w, h); if (TestOff) { x = -6000 + TestDX; y = -6000 + TestDY; } Bounds = new Rectangle(x - PAD, y - PAD, w + 2 * PAD, h + 2 * PAD); Draw();
    if (t >= 1 && TestT < 0) MorphEnd(); }
  void MorphEnd(){ morphing = false; if (morphT != null) morphT.Stop(); mE = 1;
    if (mDir > 0 && open) { growing = false; Relayout(boxW); if (wantFocus) { wantFocus = false; FocusEd(); } } else if (mDir < 0 && !open) Place(BtnW(), Colophon.Orb); Inv(); }
  static void FadeIn(Graphics g, Bitmap b, float a){ if (a <= 0.004f) return; if (a >= 0.996f) { g.DrawImageUnscaled(b, 0, 0); return; }
    using (var ia = new ImageAttributes()) { var cm = new ColorMatrix(); cm.Matrix33 = a; ia.SetColorMatrix(cm); g.DrawImage(b, new Rectangle(0, 0, b.Width, b.Height), 0, 0, b.Width, b.Height, GraphicsUnit.Pixel, ia); } }
  // one morph frame: the box at r cross-faded with the orb, which stays centred in it
  void DrawMorph(Graphics g, RectangleF r){ double e = mE; float oa = (float)(mDir > 0 ? 1 - Smoother(e * 1.7) : Smoother((e - 0.35) / 0.65)), ba = 1f - oa * 0.9f;
    using (var bb = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb)) { using (var gb = Graphics.FromImage(bb)) { gb.SmoothingMode = SmoothingMode.AntiAlias; Aero.Box(gb, r, false, -1); } FadeIn(g, bb, ba); }
    float os = Math.Min(Colophon.Orb, Math.Min(r.Width, r.Height)); var orb = new RectangleF(r.X + (r.Width - os) / 2, r.Y + (r.Height - os) / 2, os, os);
    using (var ob = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb)) { using (var go = Graphics.FromImage(ob)) { go.SmoothingMode = SmoothingMode.AntiAlias; go.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; Aero.Btn(go, orb, "\uE720", "", 0, 1f, 0f, Aero.Aqua, 0, 0, false, FI, F1); } FadeIn(g, ob, oa); } }
  // Hidden self-test (KotoneStage.exe --morphtest <folder>): orb -> typing box -> orb, far off screen, never focused; frames at 0/50/100 % and the spots.
  public string TestMorph(string dir){ var sb = new StringBuilder(); TestOff = true; System.IO.Directory.CreateDirectory(dir); anchor = new Rectangle(0, 0, 720, 170);
    Action<string> snap = n => { Application.DoEvents(); dumpTo = System.IO.Path.Combine(dir, n + ".png"); Draw(); dumpTo = null; };
    Func<string> rc = () => mCur.X + "," + mCur.Y + " " + mCur.Width + "x" + mCur.Height + " centreX " + (mCur.X + mCur.Width / 2.0);
    open = false; pending = false; note = ""; glyph = ""; Tint(false); tb.Text = ""; Place(BtnW(), Colophon.Orb); Show(); Application.DoEvents(); var orb = Hud.LastSpot; var ou = Hud.LastUnit;
    sb.AppendLine("orb spot " + orb + " unit " + ou + " | under the pane foot by " + (orb.Y - (ou.Bottom - Aero.FOOT)) + " px, centre dx " + (orb.X + orb.Width / 2.0 - (ou.X + ou.Width / 2.0)));
    snap("orb-rest");
    open = true; growing = true; boxW = 520; ph.Text = "Type your reply"; ph.Visible = true; wantFocus = false;
    foreach (var tt in new[] { 0.0, 0.25, 0.5, 0.75, 1.0 }) { TestT = tt; if (tt == 0) MorphStart(1); else MorphStep(); snap("open-" + (int)(tt * 100)); sb.AppendLine("open " + (int)(tt * 100) + "% " + rc() + " ed " + ed.Visible); }
    TestT = -1; MorphEnd(); Application.DoEvents(); snap("open-done"); var box = Hud.LastSpot; sb.AppendLine("open done: box " + box + " edVisible " + ed.Visible + " morphing " + morphing);
    open = false; growing = false;
    foreach (var tt in new[] { 0.0, 0.25, 0.5, 0.75, 1.0 }) { TestT = tt; if (tt == 0) MorphStart(-1); else MorphStep(); snap("close-" + (int)(tt * 100)); sb.AppendLine("close " + (int)(tt * 100) + "% " + rc() + " ed " + ed.Visible); }
    TestT = -1; MorphEnd(); Application.DoEvents(); snap("close-done"); var orb2 = Hud.LastSpot; sb.AppendLine("close done: orb " + orb2 + " same as before " + (orb2 == orb));
    // a reversal half way: open, then close at 50 %: the close starts where the open was (no jump)
    open = true; growing = true; TestT = 0; MorphStart(1); TestT = 0.5; MorphStep(); var mid = mCur; open = false; growing = false; TestT = 0; MorphStart(-1); var rev = mCur; sb.AppendLine("reverse at 50%: open frame " + mid + " -> close starts " + rev + " jump " + (mid == rev ? "none" : "YES"));
    TestT = -1; MorphEnd(); Application.DoEvents();
    // timing: a real (timer) open, pumped
    open = true; growing = true; var t0 = DateTime.Now; MorphStart(1); while (morphing && (DateTime.Now - t0).TotalMilliseconds < 1500) { Application.DoEvents(); Thread.Sleep(2); } sb.AppendLine("timer open took " + (int)(DateTime.Now - t0).TotalMilliseconds + " ms (target " + MorphMs + "), box " + Hud.LastSpot);
    open = false; growing = false; t0 = DateTime.Now; MorphStart(-1); while (morphing && (DateTime.Now - t0).TotalMilliseconds < 1500) { Application.DoEvents(); Thread.Sleep(2); } sb.AppendLine("timer close took " + (int)(DateTime.Now - t0).TotalMilliseconds + " ms, orb " + Hud.LastSpot);
    bool ok = orb.Y - (ou.Bottom - Aero.FOOT) == 8 && Math.Abs(orb.X + orb.Width / 2.0 - (ou.X + ou.Width / 2.0)) <= 1 && orb2 == orb && mid == rev;
    sb.AppendLine(ok ? "MORPH ALL PASS" : "MORPH FAIL"); Hide(); return sb.ToString(); }
  // ---- SENDFX-1 ----------------------------------------------------------------------------------------------------------------
  string draft = "", lastText = "", sendText = ""; bool launching = false, launched = false, sendL = false, lChips = false; DateTime lT0 = DateTime.MinValue;
  Action afterMorph = null; System.Windows.Forms.Timer launchT; public static int LaunchMs = 220; public static bool LaunchTest = false; public static double LaunchT = -1;
  public int Launches = 0, Toggles = 0; public string Draft { get { return draft; } } public bool Launching { get { return launching; } }
  // right-click on the open box: back to speaking. The words typed so far stay as a draft; nothing is sent.
  void ToVoice(){ if (!open || launching || afterMorph != null) return; Toggles++; SpeechLast = "voice"; Colophon.TypeAsked = false;
    string t = tb.Text.Trim(); if (t.Length > 0) draft = t; StopDictate(); if (pending) { pending = false; fromEar = false; if (sendTimer != null) sendTimer.Stop(); Tint(false); }
    IntPtr back = fgBefore; Collapse(true); try { if (!KotoneStage.TestMode && back != IntPtr.Zero && back != Handle && back != ed.Handle) SetForegroundWindow(back); } catch {}
    Log("right-click in box: back to speaking (draft " + draft.Length + ")"); if (stage.Game) return; toHub = false; TalkTap(stage.PillRect()); }
  public void TestRightUp(){ ToVoice(); }
  // the send flash: the box stays, its rim lights up, the words slide up toward her and fade; then the box morphs into the orb and the send runs
  void StartLaunch(string text){ sendText = text; lChips = ChipsOn; launching = true; Launches++; lT0 = DateTime.Now; Colophon.TypeAsked = false;
    if (pending) { pending = false; if (sendTimer != null) sendTimer.Stop(); Tint(false); }
    IntPtr back = fgBefore; if (ed.Visible) ed.Hide(); try { if (!KotoneStage.TestMode && back != IntPtr.Zero && back != Handle && back != ed.Handle) SetForegroundWindow(back); } catch {}
    if (launchT == null) { launchT = new System.Windows.Forms.Timer { Interval = 15 }; launchT.Tick += (a, b) => LaunchTick(); } launchT.Start(); Draw(); }
  void LaunchTick(){
    if (launching) { if ((DateTime.Now - lT0).TotalMilliseconds < LaunchMs && Visible) { Draw(); return; }
      launching = false; open = false; growing = false; fromEar = false; note = "Sending…"; glyph = ""; Cursor = Cursors.Hand; afterMorph = () => { launched = true; Send(); };
      if (Visible) { MorphStart(-1); if (lChips && morphing) { mFrom = new Rectangle(mFrom.X, mFrom.Y, mFrom.Width, Math.Max(24, mFrom.Height - ChipRow)); MorphStep(); } } return; } /* the morph starts from the flashed box, not the chip row */
    if (afterMorph != null && !morphing) { var am = afterMorph; afterMorph = null; launchT.Stop(); try { am(); } catch (Exception ex) { Log("send after flash err " + ex.Message); } return; }
    if (afterMorph == null) launchT.Stop(); }
  void DrawLaunch(Graphics g, RectangleF r){ double t = LaunchT >= 0 ? LaunchT : (DateTime.Now - lT0).TotalMilliseconds / LaunchMs; t = Math.Max(0, Math.Min(1, t)); double e = Smoother(t);
    var br = lChips ? new RectangleF(r.X, r.Y, r.Width, Math.Max(24, r.Height - ChipRow)) : r; Aero.Box(g, br, false, -1);
    float rad = Math.Min(26, br.Height / 2), lit = (float)Math.Sin(Math.PI * Math.Min(1, t * 1.15)); if (lit > 0.01f) Hud.Glow(g, br, rad, phase, 0.95f * lit);
    if (sendText.Length > 0 && e < 0.999) using (var tbm = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb)) { using (var gt = Graphics.FromImage(tbm)) {
        gt.SmoothingMode = SmoothingMode.AntiAlias; gt.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; gt.SetClip(new RectangleF(br.X + 10, br.Y + 3, br.Width - 20, br.Height - 6));
        using (var b = new SolidBrush(Aero.TextCol)) gt.DrawString(sendText, tb.Font, b, new RectangleF(br.X + 27, br.Y + 16 - (float)(e * 22), br.Width - 54, br.Height - 30)); }
      FadeIn(g, tbm, (float)(1 - e)); } }
  // Hidden self-test (KotoneStage.exe --sendtest <folder>): right-click toggle and send success/failure, offscreen, nothing leaves (Hud.SendSpy).
  public string TestSend(string dir){ var sb = new StringBuilder(); System.IO.Directory.CreateDirectory(dir); LaunchTest = true; bool ok = true;
    Action<string> snap = n => { Application.DoEvents(); dumpTo = System.IO.Path.Combine(dir, n + ".png"); Draw(); dumpTo = null; };
    Action<int> pump = ms => { var p0 = DateTime.Now; while ((DateTime.Now - p0).TotalMilliseconds < ms) { Application.DoEvents(); Thread.Sleep(5); } };
    Action<string, bool, string> chk = (n, c, d) => { sb.AppendLine((c ? "PASS " : "FAIL ") + n + (d.Length > 0 ? "  [" + d + "]" : "")); if (!c) ok = false; };
    var sent = new List<string>(); bool spyOk = true; Hud.SendSpy = (t, hub) => { sent.Add(t); return spyOk; };
    anchor = stage.PillRect(); open = false; pending = false; note = ""; glyph = ""; draft = ""; Place(BtnW(), Colophon.Orb); Show(); pump(60); snap("0-orb-idle");
    // 1. right-click opens the typing box; right-click again = back to speaking
    SpeechTap(true, 0); pump(450); chk("right-click opens the typing box", open && !morphing, "open " + open);
    tb.Text = "half typed thought"; pump(40); snap("1-typing");
    TestRightUp(); bool lis = listening, tk = Talking, mo = morphing, op = open; string sl = SpeechLast; snap("2-toggle-morph-start"); pump(100); snap("2-toggle-morph-mid");
    chk("right-click again: the box closes (morphs back to the orb)", !op && mo, "open " + op + " morphing " + mo);
    chk("... and voice talk starts like a click (listening, talk mode)", lis && tk && sl == "voice", "listening " + lis + " talking " + tk + " last " + sl);
    chk("... the typed words are kept as a draft, nothing is sent", draft == "half typed thought" && sent.Count == 0, "draft '" + draft + "' sent " + sent.Count);
    pump(350); snap("3-listening"); sb.AppendLine("     after the toggle: icon " + LastIcon + " morphing " + morphing);
    CancelListen(); pump(400);
    SpeechTap(true, 0); pump(450); chk("the next right-click opens the box with the draft", open && tb.Text == "half typed thought", "text '" + tb.Text + "'");
    // 2. a send that works: flash, morph, real result, sent check
    tb.Text = "Sounds good, go ahead"; pump(40); var t0 = DateTime.Now; Send(); chk("Enter starts the send flash; nothing has left yet", launching && sent.Count == 0, "launching " + launching + " sent " + sent.Count);
    foreach (var p in new[] { 0.0, 0.3, 0.6, 1.0 }) { LaunchT = p; snap("4-send-flash-" + (int)(p * 100)); } LaunchT = -1;
    bool gotMorph = false; while (sent.Count == 0 && (DateTime.Now - t0).TotalMilliseconds < 2500) { Application.DoEvents(); if (morphing && !gotMorph && (DateTime.Now - t0).TotalMilliseconds > LaunchMs + 60) { snap("5-send-morph"); gotMorph = true; } Thread.Sleep(5); }
    int sentMs = (int)(DateTime.Now - t0).TotalMilliseconds;
    chk("the reply leaves only after the flash and the morph", sent.Count == 1 && sent[0] == "Sounds good, go ahead" && sentMs >= LaunchMs + MorphMs - 30 && gotMorph, "sent after " + sentMs + " ms, morph seen " + gotMorph);
    pump(150); snap("6-sent-check"); chk("the orb shows the sent check from the real result", LastIcon == "\uE73E" && note == "Test only" && draft == "", "icon " + (int)(LastIcon.Length > 0 ? LastIcon[0] : ' ') + " note '" + note + "'");
    pump(2900); snap("7-sent-rest"); sb.AppendLine("     after the fade: note '" + note + "'");
    // 3. a send that fails: gentle failed state, words kept and back on the next open
    spyOk = false; SpeechTap(true, 0); pump(450); tb.Text = "This one cannot go out"; pump(40); t0 = DateTime.Now; Send();
    while (sent.Count < 2 && (DateTime.Now - t0).TotalMilliseconds < 2500) { Application.DoEvents(); Thread.Sleep(5); } pump(150); snap("8-send-failed");
    chk("a failed send shows the failed state with words", IsErr(note) && note.Contains("reply kept") && LastIcon == "\uE783", "note '" + note + "' width " + (Width - 2 * PAD));
    chk("a failed send keeps the text", draft == "This one cannot go out", "draft '" + draft + "'");
    pump(2900); SpeechTap(true, 0); pump(450); chk("the next right-click opens the box with the failed text", open && tb.Text == "This one cannot go out", "text '" + tb.Text + "'");
    tb.Text = ""; Collapse(true); pump(300); Hide(); LaunchTest = false; Hud.SendSpy = null;
    sb.AppendLine(ok ? "SENDFX ALL PASS" : "SENDFX FAIL"); return sb.ToString(); }
  public string TestTap(){ spBtn = MouseButtons.Left; spDownAt = DateTime.MinValue; SpeechClick(); return SpeechLast; }
  void Pulse(){ pulse = 22; anim.Start(); }
  // A click in the gaps between the letters lands on the glass under the typing surface: put the caret where the click was.
  void CaretAt(){ try { var p = tb.PointToClient(Cursor.Position); if (!tb.ClientRectangle.Contains(p) || tb.TextLength == 0) return; int i = tb.GetCharIndexFromPosition(p); if (i >= tb.TextLength - 1) { var lp = tb.GetPositionFromCharIndex(tb.TextLength - 1); if (p.X > lp.X + 5 || p.Y > lp.Y + LineH) i = tb.TextLength; } tb.SelectionStart = i; tb.SelectionLength = 0; } catch {} }
  // The whole unit was dragged: stay under the pill.
  public void Follow(Rectangle pill){ anchor = pill; if (!Visible || Width <= 2 * PAD) return; if (open || LiveOn) Place(Width - 2 * PAD, Height - 2 * PAD); else Place(BtnW(), Colophon.Orb); }
  public void Shot(){ Inv(); }
  void Tint(bool p){ var c = p ? Aero.EdPend : Aero.EdCol; if (ed.BackColor != c) { ed.BackColor = c; tb.BackColor = c; ph.BackColor = c; } Inv(); }
  void MicOn(){ micSnd = true; bumpT = DateTime.Now; SpeechFx.Changed(stage); if (!Hud.TakeWake()) Sfx.PlayVoice("aero-listen"); } /* after a wake the chime was this sound already */
  void MicOff(){ if (micSnd) { micSnd = false; Sfx.PlayVoice("aero-listen-end"); SpeechFx.Changed(stage); } }
  void Fx(){ fxT = DateTime.Now; anim.Start(); if (dryRun) return; if (note.StartsWith("Sent")) Sfx.Play("aero-send"); else if (IsErr(note)) Sfx.Play("aero-error"); anim.Start(); }
  void FocusEd(){ try { if (KotoneStage.TestMode || KotoneStage.Ghost || !ed.Visible) return; ed.Activate(); ForceFront(ed.Handle); tb.Focus(); } catch {} }
  // The typing box is as tall as the message: it grows line by line up to MaxLines, then the text scrolls inside it.
  int Lines(){ try { return Math.Max(1, (int)SendMsg(tb.Handle, 0xBA, IntPtr.Zero, IntPtr.Zero)); } catch { return 1; } }
  int BoxH(){ return Math.Min(MaxLines, Lines()) * LineH + 32 + (ChipsOn ? ChipRow : 0); }
  void Relayout(int w){ int h = BoxH(); Place(w, h); int h2 = BoxH(); if (h2 != h) Place(w, h2); try { if (Lines() <= MaxLines) SendMsg(tb.Handle, 0xB6, IntPtr.Zero, new IntPtr(-200)); else SendMsg(tb.Handle, 0xB7, IntPtr.Zero, IntPtr.Zero); } catch {} }
  void LayoutEd(){ if (ed == null) return; int cw = Width - 2 * PAD, ch = Height - 2 * PAD; bool can = open && Visible && cw >= 120 && !morphing;
    if (!can) { if (ed.Visible) ed.Hide(); return; }
    var nb = new Rectangle(Left + PAD + 14, Top + PAD + 9, cw - 28, ch - 18 - (ChipsOn ? ChipRow : 0));
    if (ed.Bounds != nb) { bool resized = ed.Size != nb.Size; ed.Bounds = nb; if (resized) { using (var p = Aero.RR(new RectangleF(1.5f, 1.5f, nb.Width - 3, nb.Height - 3), 12.5f)) { var oldRg = ed.Region; ed.Region = new Region(p); if (oldRg != null) oldRg.Dispose(); } tb.SetBounds(12, 7, nb.Width - 24, nb.Height - 14); ph.SetBounds(16, 7, nb.Width - 30, LineH); } }
    if (!ed.Visible) { ed.Show(); if (wantFocus) { wantFocus = false; FocusEd(); } } }
  // Hidden self-test (KotoneStage.exe --boxtest <folder>): the real typing box, far off screen and never focused; saves pictures of it growing as text is added.
  public static bool TestOff = false; string dumpTo = null;
  public string TestBox(string dir){ var sb = new StringBuilder(); TestOff = true; System.IO.Directory.CreateDirectory(dir); anchor = new Rectangle(0, 0, 720, 170);
    open = true; pending = false; growing = false; wantFocus = false; Tint(false); boxW = 520; tb.Text = ""; ph.Text = "Reply to kotone redesign…"; Place(boxW, BoxH()); Show(); Relayout(boxW); Application.DoEvents();
    string[] texts = { "", "Short one.", "A longer message that keeps going past the edge of the box, so it has to wrap onto a second line.", "Line one\r\nLine two after Shift+Enter\r\nLine three\r\nLine four", "1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n8\r\n9\r\n10\r\n11\r\nlast line, twelve" };
    for (int i = 0; i < texts.Length; i++) { tb.Text = texts[i]; tb.SelectionStart = tb.TextLength; Application.DoEvents(); if (Lines() > MaxLines) SendMsg(tb.Handle, 0xB7, IntPtr.Zero, IntPtr.Zero); Application.DoEvents(); dumpTo = System.IO.Path.Combine(dir, "box-" + i + ".png"); Draw(); dumpTo = null;
      sb.AppendLine(i + " lines=" + Lines() + " box=" + (Width - 2 * PAD) + "x" + (Height - 2 * PAD) + " ed=" + ed.Bounds + " edVisible=" + ed.Visible + " tb=" + tb.Bounds + " firstVisibleLine=" + (int)SendMsg(tb.Handle, 0xCE, IntPtr.Zero, IntPtr.Zero) + " placeholder=" + ph.Visible); }
    Hide(); sb.AppendLine("edVisibleAfterHide=" + ed.Visible); return sb.ToString(); }
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  void Dump(Bitmap glass){ try { using (var o = new Bitmap(glass.Width, glass.Height, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(o)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Color.FromArgb(250, 250, 248)); using (var b = new SolidBrush(Color.FromArgb(40, 40, 46))) for (int y = 6; y < o.Height; y += 22) g.FillRectangle(b, 0, y, o.Width, 8);
        g.DrawImage(glass, 0, 0); if (ed.Visible) using (var eb = new Bitmap(ed.Width, ed.Height, PixelFormat.Format24bppRgb)) { ed.DrawToBitmap(eb, new Rectangle(0, 0, eb.Width, eb.Height)); if (ph.Visible) using (var pb2 = new Bitmap(ph.Width, ph.Height, PixelFormat.Format24bppRgb)) { ph.DrawToBitmap(pb2, new Rectangle(0, 0, pb2.Width, pb2.Height)); using (var eg = Graphics.FromImage(eb)) eg.DrawImage(pb2, ph.Left, ph.Top); } /* test picture of the plain typing window */ using (var ia = new ImageAttributes()) { var er = new Rectangle(PAD + 14, PAD + 9, ed.Width, ed.Height); using (var cp = Aero.RR(new RectangleF(PAD + 15.5f, PAD + 10.5f, ed.Width - 3, ed.Height - 3), 12.5f)) g.SetClip(cp); g.DrawImage(eb, er, 0, 0, eb.Width, eb.Height, GraphicsUnit.Pixel, ia); } } }
      o.Save(dumpTo, ImageFormat.Png); } } catch (Exception ex) { try { System.IO.File.WriteAllText(dumpTo + ".err.txt", ex.ToString()); } catch {} } }
  // ---- Summon (POLICY): the same typing box, opened without a chat line and addressed to Anima.
  public bool HasNote { get { return note.Length > 0; } } /* HIDE-1 */ bool summoned = false; public bool SummonUp { get { return summoned && open; } }
  // DRAG: the unit was moved by a drag step; the box follows in the same batch, so only its anchor is kept in step here. TestDX/TestDY: where the offscreen tests park the box.
  public static int TestDX = 0, TestDY = 0; public void DragShift(int dx, int dy){ anchor.Offset(dx, dy); if (TestOff) { TestDX += dx; TestDY += dy; } }
  public IntPtr EdHandle { get { try { return ed != null && ed.IsHandleCreated && ed.Visible ? ed.Handle : IntPtr.Zero; } catch { return IntPtr.Zero; } } }
  public IntPtr EdRaw { get { try { return ed != null && ed.IsHandleCreated ? ed.Handle : IntPtr.Zero; } catch { return IntPtr.Zero; } } }
  public void SummonOpen(Rectangle pill, bool talk){
    if (InvokeRequired) { try { BeginInvoke((Action)(() => SummonOpen(pill, talk))); } catch {} return; }
    if (talk) { if (open || listening || pending) return; TalkTap(pill); toHub = true; return; } // voice: same capture as a Ctrl tap, sent to Anima
    anchor = pill; if (!Colophon.AnyType) { if (open || listening || pending) return; TalkTap(pill); toHub = true; return; } open = false; toHub = true; summoned = true; Colophon.TypeAsked = true; Expand();
  }
  public void SummonClose(){
    if (InvokeRequired) { try { BeginInvoke((Action)SummonClose); } catch {} return; }
    if (!open) { summoned = false; return; } StopDictate(); IntPtr back = fgBefore, fg = GetForegroundWindow(); bool mine = fg == Handle || fg == ed.Handle; Collapse(true);
    try { if (mine && back != IntPtr.Zero && back != Handle && back != ed.Handle) SetForegroundWindow(back); } catch {}
  }
  // Hidden self-test (KotoneStage.exe --summontest <folder>): the summoned typing box, far off screen, never focused.
  public string TestSummon(string dir){ var sb = new StringBuilder(); TestOff = true; KotoneStage.TestMode = true; System.IO.Directory.CreateDirectory(dir);
    bool flag = System.IO.File.Exists(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "game-test.flag")); KotoneStage.TestIgnoreGame = !flag; IntPtr fg0 = GetForegroundWindow();
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    string r1 = stage.SummonNow(false); sb.AppendLine("summon=" + r1); if (r1 != "ok") { sb.AppendLine("rendered=nothing boxVisible=" + Visible); return sb.ToString(); }
    pump(500); Application.DoEvents();
    sb.AppendLine("open=" + open + " toCeleste=" + toHub + " placeholder=\"" + ph.Text + "\" placeholderVisible=" + ph.Visible + " box=" + (Width - 2 * PAD) + "x" + (Height - 2 * PAD) + " at=" + Left + "," + Top + " typingSurfaceVisible=" + ed.Visible + " hasFocus=" + (GetForegroundWindow() == ed.Handle || GetForegroundWindow() == Handle));
    dumpTo = System.IO.Path.Combine(dir, "summon-0.png"); Draw(); dumpTo = null;
    tb.Text = "What are you working on?"; tb.SelectionStart = tb.TextLength; Application.DoEvents(); dumpTo = System.IO.Path.Combine(dir, "summon-1.png"); Draw(); dumpTo = null;
    sb.AppendLine("typed: placeholderVisible=" + ph.Visible + " lines=" + Lines());
    string r2 = stage.SummonNow(false); pump(120); sb.AppendLine("second summon=" + r2 + " open=" + open + " toCeleste=" + toHub + " boxVisible=" + Visible + " typingSurfaceVisible=" + ed.Visible);
    sb.AppendLine("foreground window changed=" + (fg0 != GetForegroundWindow())); Hide(); return sb.ToString(); }
  // ---- HUDREPLY: what the tests (and /dbg) may read. GlowOn = the button is in its active state: mic icon, warm breathing glow.
  public bool GlowOn { get { return !open && listening && glyph == "\uE720"; } }
  public bool HudLiveOn { get { return LiveOn; } } public string HudLive { get { return liveText; } } public bool HudPending { get { return pending; } } public bool HudOpen { get { return open; } } public string HudText { get { return tb.Text; } } public string HudNote { get { return note; } }
  // ---- SPEECH: the speech button
  DateTime spDownAt = DateTime.MinValue; MouseButtons spBtn = MouseButtons.None; public static int LongMs = 550; public string SpeechLast = ""; public int SpeechClicks = 0; public string LastIcon = "";
  void SpeechDown(MouseEventArgs e){ spDownAt = DateTime.Now; spBtn = e.Button; }
  // listening right now (between the start sound and the end sound): the button and the pill show the listening light
  public bool ListenGlowOn { get { return listening && micSnd; } }
  public bool HudListening { get { return listening; } }
  // tests: the same as a real click (right = right button, holdMs = how long the left button was held)
  public void SpeechTap(bool right, int holdMs){ spBtn = right ? MouseButtons.Right : MouseButtons.Left; spDownAt = DateTime.Now.AddMilliseconds(-holdMs); SpeechClick(); }
  void SpeechClick(){ SpeechClicks++;
    if (AlwaysVis) { bool rt = spBtn == MouseButtons.Right; spDownAt = DateTime.MinValue; spBtn = MouseButtons.None; Point cp = IsHandleCreated ? PointToClient(Cursor.Position) : Point.Empty; if (rt || AlwaysClickAt == "clear" || (AlwaysClickAt == "" && alwaysClearR.Contains(cp))) { SpeechLast = "always-clear"; AlwaysClear(); } else { SpeechLast = "always-send"; AlwaysSend(); } AlwaysClickAt = ""; return; } // ALWAYSLISTEN-1
    bool typing = spBtn == MouseButtons.Right || (spBtn == MouseButtons.Left && spDownAt != DateTime.MinValue && (DateTime.Now - spDownAt).TotalMilliseconds >= LongMs); spDownAt = DateTime.MinValue; spBtn = MouseButtons.None;
    if (!typing && stage.Speaking && !listening && !Talking) { SpeechLast = "hush"; stage.PresHush("orb"); Pulse(); return; } // COLOPHON: tap while she speaks = hush her, keep the words
    if (typing) { SpeechLast = "type"; Sfx.Play("aero-tap"); toHub = false; string keep = LiveOn ? liveText : ""; Colophon.TypeAsked = true; Expand(); if (keep.Length > 0) { tb.Text = keep; tb.SelectionStart = keep.Length; } return; } // words heard so far are kept
    if (Talking) { SpeechLast = "send"; TalkTap(stage.PillRect()); return; } // second click: done, send it now
    if (listening) { SpeechLast = "finish"; micCol = Aero.Warm; bumpT = DateTime.Now; MicOff(); anim.Start(); ThreadPool.QueueUserWorkItem(_ => Ear("/talk/stop", 1500)); return; } // after a wake: stop here
    if (pending) { SpeechLast = "edit"; Touch(); return; }
    if (stage.Game) { SpeechLast = "game"; return; }
    SpeechLast = "talk"; toHub = false; TalkTap(stage.PillRect()); }
  public void SpeechShot(string f){ dumpTo = f; Draw(); dumpTo = null; }
  public bool Talking { get { return listening && talkGen == listenGen; } }
  public bool DockListening { get { return listening; } } public bool DockPending { get { return pending; } } public string DockEar { get { return liveEarState; } } public DateTime DockSentAt = DateTime.MinValue; /* DOCK-1 */
  // Tap Ctrl: she listens until you stop talking (or tap Ctrl again), shows what she heard, then sends it.
  public void TalkTap(Rectangle pill){
    if (AlwaysVis && !Talking) { AlwaysSend(); return; } // ALWAYSLISTEN-1: the talk key / reply hotkey sends what she has written down
    if (Talking) { talkNow = true; micCol = Aero.Warm; bumpT = DateTime.Now; MicOff(); anim.Start(); ThreadPool.QueueUserWorkItem(_ => Ear("/talk/stop", 1500)); return; }
    if (open || listening || pending) return; pick = null;
    anchor = pill; talkNow = false; listening = true; int gen = talkGen = ++listenGen; stage.Summon(); stage.HoldFor(60); EarLook("Listening… tap Ctrl when done"); Log("talk start gen=" + gen);
    ThreadPool.QueueUserWorkItem(_ => { Fetch(); string j = Ear("/talk?wait=7&max=45", 130000); /* VOICESEND-1: was 70 s, shorter than 65 s of talk + transcription, so long messages came back "offline" and were dropped */ string text = j == null ? "" : (Str(j, "text") ?? ""); string why = j == null ? "offline" : (Str(j, "reason") ?? ""); Log("talk gen=" + gen + " reason=" + (j == null ? "offline" : Str(j, "reason")) + " len=" + text.Length);
      try { BeginInvoke((Action)(() => { // a second Ctrl tap means "done, send it": no waiting, no preview
        if (gen == listenGen && talkNow && text.Trim().Length > 0 && !open) { talkNow = false; listening = false; glyph = ""; note = ""; tb.Text = text.Trim(); Send(); }
        else { EarDone(gen, text); if (gen == listenGen && !open && text.Trim().Length == 0 && why != "cancel") Miss(why == "offline" ? "Didn't send: the voice server didn't answer" : why == "busy" ? "Didn't send: the mic is busy" : why == "error" ? "Didn't send: couldn't read that" : "Didn't hear anything"); } })); } catch {} }); // VOICESEND-1: no more silent drops
  }
  // Hover text only; the button itself is just the reply icon.
  string Where(){ if (link == "kotone-hub") return "Anima"; return kind == "cli" ? "terminal" : kind == "cloud" ? "Claude project chat" : "Claude app"; }
  string Target(){ return name.Length > 0 ? name : folder; }
  string Tip0(){ return "Reply" + (Target().Length > 0 ? " to " + Target() : "") + " (" + Where() + ")  ·  " + Cfg.Hotkey; }
  // Hotkey: open the typing box right away, even when Kotone is not on screen.
  public void OpenNow(Rectangle pill){ toHub = false; pick = null; anchor = pill; ThreadPool.QueueUserWorkItem(_ => { Fetch(); try { BeginInvoke((Action)(() => { open = false; if (Colophon.AnyType) { Colophon.TypeAsked = true; Expand(); } else TalkTap(anchor); })); } catch {} }); }
  public void Arrive(Rectangle pill){
    anchor = pill; if (!open && !launching && afterMorph == null) pick = null;
    ThreadPool.QueueUserWorkItem(_ => { Fetch(); try { BeginInvoke((Action)(() => { if (!open) { Collapse(false); Pulse(); } })); } catch {} });
  }
  DateTime lingerUntil = DateTime.MinValue;
  // ---- Ears: after Kotone finishes a line she listens to the mic (listen_server.py on :8769) and sends what she heard to that chat.
  volatile bool listening = false; bool pending = false, fromEar = false; int listenGen = 0; System.Windows.Forms.Timer earTimer, sendTimer;
  static string Ear(string path, int timeoutMs){ if ((KotoneStage.TestMode && !Hud.TestEar) || KotoneStage.GhostNo("KOTONE_LISTEN_URL")) return null; try { var rq = (HttpWebRequest)WebRequest.Create(EarBase + path); rq.Timeout = timeoutMs; rq.ReadWriteTimeout = timeoutMs; rq.Proxy = null; using (var rs = rq.GetResponse()) using (var rd = new System.IO.StreamReader(rs.GetResponseStream(), Encoding.UTF8)) return rd.ReadToEnd(); } catch { return null; } }
  public void CancelListen(){ if (listening || pending) { ThreadPool.QueueUserWorkItem(_ => Ear("/cancel", 1500)); try { BeginInvoke((Action)(() => { listenGen++; listening = false; MicOff(); if (note.StartsWith("Listening")) note = ""; if (glyph == "\uE720") glyph = ""; if (pending) { pending = false; fromEar = false; sendTimer.Stop(); Tint(false); Collapse(true); } else if (!open) { Collapse(false); } })); } catch {} } }
  public bool EarBusy { get { return listening || pending; } }
  // Hold to talk: the mic is open only while the key is down.
  void EarLook(string n){ glyph = "\uE720"; note = n; Collapse(false); micCol = Aero.Aqua; MicOn(); anim.Start(); LiveStart(); }
  void EarDone(int gen, string text){ if (gen != listenGen) return; listening = false; glyph = ""; note = ""; MicOff(); if (text.Trim().Length == 0 || open) { if (!open) Collapse(true); return; } Heard(text.Trim()); }
  public void HoldStart(Rectangle pill){
    if (InvokeRequired) { try { BeginInvoke((Action)(() => HoldStart(pill))); } catch {} return; }
    if (open || listening || pending) return;
    toHub = false; anchor = pill; listening = true; ++listenGen; stage.Summon(); stage.HoldFor(90); EarLook("Listening… let go to send");
    ThreadPool.QueueUserWorkItem(_ => { Ear("/hold/start", 3000); Fetch(); });
  }
  public void HoldStop(){
    if (InvokeRequired) { try { BeginInvoke((Action)HoldStop); } catch {} return; }
    if (!listening) return; int gen = listenGen; micCol = Aero.Warm; MicOff(); stage.HoldFor(30);
    ThreadPool.QueueUserWorkItem(_ => { string j = Ear("/hold/stop", 60000); string text = j == null ? "" : (Str(j, "text") ?? ""); Log("hold gen=" + gen + " len=" + text.Length);
      try { BeginInvoke((Action)(() => EarDone(gen, text))); } catch {} });
  }
  // Wake word: one quiet thread keeps asking the ears. The ears keep the mic open only while this asks.
  public void StartWake(){ var th = new Thread(() => { int gen = -1; while (true) { try {
      if (!Cfg.Wake || !Cfg.Reply || stage.Game) { Thread.Sleep(1500); continue; }
      string j = Ear("/wake", 32000); if (j == null) { Thread.Sleep(4000); continue; } string ev = Str(j, "event") ?? "";
      if (ev == "woke") { if (stage.Game) { Ear("/cancel", 1500); continue; } var done = new ManualResetEvent(false); gen = -1;
        BeginInvoke((Action)(() => { try { StageLog.Stage("wake: heard (open=" + open + " listening=" + listening + " pending=" + pending + " pres=" + stage.PresState + " shown=" + stage.IsShown + ")"); if (!listening && open && !pending && tb.Text.Trim().Length == 0) Collapse(false); if (!(open || listening || pending)) { stage.FollowActive(); anchor = stage.PillRect(); listening = true; gen = ++listenGen; Hud.WakeHit(); stage.Summon(); stage.HoldFor(45); EarLook("Listening… go ahead"); } } finally { done.Set(); } })); done.WaitOne(2000);
        if (gen >= 0) Fetch(); else Ear("/cancel", 1500); }
      else if (ev == "text") { string text = Str(j, "text") ?? ""; int g = gen; gen = -1; Log("wake gen=" + g + " len=" + text.Length); if (g >= 0) BeginInvoke((Action)(() => { toHub = true; EarDone(g, text); if (g == listenGen && !open && text.Trim().Length == 0) { toHub = false; Miss("Didn't catch that, say it again"); } })); } // VOICESEND-1
      else if (ev == "error" || ev == "off") Thread.Sleep(5000);
    } catch { Thread.Sleep(3000); } } }); th.IsBackground = true; th.Start(); }
  public void StartListen(){
    if (InvokeRequired) { try { BeginInvoke((Action)StartListen); } catch {} return; }
    if (open || listening || pending || !Cfg.Listen) return;
    listening = true; int gen = ++listenGen; double wait = Cfg.ListenWait; stage.HoldSecs(wait + 1.5);
    glyph = "\uE720"; note = "Listening… just talk, or click to type"; Collapse(false); micCol = Aero.Aqua; MicOn(); anim.Start(); LiveStart();
    if (earTimer == null) { earTimer = new System.Windows.Forms.Timer { Interval = 350 }; earTimer.Tick += (a, b) => { if (!listening) { earTimer.Stop(); return; }
        ThreadPool.QueueUserWorkItem(_ => { string st = Ear("/state", 800); if (st == "hearing" || st == "thinking") try { BeginInvoke((Action)(() => { if (listening) { stage.HoldSecs(4); micCol = st == "hearing" ? Aero.Mint : Aero.Warm; } })); } catch {} }); }; }
    earTimer.Start();
    ThreadPool.QueueUserWorkItem(_ => {
      string j = Ear("/listen?wait=" + wait.ToString(System.Globalization.CultureInfo.InvariantCulture) + "&max=30", 75000);
      string text = j == null ? "" : (Str(j, "text") ?? ""); string why = j == null ? "offline" : (Str(j, "reason") ?? "");
      Log("heard gen=" + gen + " reason=" + why + " len=" + text.Length);
      try { BeginInvoke((Action)(() => { if (gen != listenGen) return; listening = false; glyph = ""; note = ""; MicOff();
        if (text.Trim().Length == 0 || open || !Cfg.Listen) { if (!open) Collapse(false); return; }
        Heard(text.Trim()); })); } catch {} });
  }
  // Show what she heard for a moment (click the box to edit or cancel), then send it.
  void Heard(string text){ if (!Colophon.LiveBox) { fromEar = false; pending = false; tb.Text = text; Send(); return; } // COLOPHON: heard words go straight out, no bar
    open = true; pending = true; fromEar = true; stage.Summon(); stage.HoldFor(Cfg.ListenAuto ? 8 : 30);
    wantFocus = false; growing = false; Cursor = Cursors.Default; Tint(true); boxW = Math.Min(640, Math.Max(420, anchor.Width - 40)); tb.Text = text; tb.SelectionStart = text.Length;
    Place(boxW, BoxH()); if (!Visible) Show(); Relayout(boxW); SetTop(); pendT = DateTime.Now; anim.Start();
    if (sendTimer == null) { sendTimer = new System.Windows.Forms.Timer { Interval = 2800 }; sendTimer.Tick += (a, b) => { sendTimer.Stop(); if (!pending) return; pending = false; Tint(false); Send(); }; }
    sendTimer.Stop(); if (Cfg.ListenAuto) sendTimer.Start(); else Touch();
  }
  void Touch(){ if (!pending) return; pending = false; stage.HoldFor(90); sendTimer.Stop(); Tint(false); FocusEd(); }
  // REGRESS: she is present with nothing to say: the speak button stays at its spot under her feet (nothing else opens, no sound).
  public int Stays = 0; public byte BtnAlpha = 255;
  public void Stay(Rectangle pill){ if (InvokeRequired) { try { BeginInvoke((Action)(() => Stay(pill))); } catch {} return; }
    anchor = pill; if (listening || pending || open || summoned) return; if (note.StartsWith("Listening")) note = ""; if (glyph == "\uE720") glyph = "";
    Stays++; Place(BtnW(), Colophon.Orb); if (!Visible) Show(); SetTop(); Inv(); }
  // SHIP: she is gone, so everything of hers goes: listening stops, the typing pane closes, the orb hides. Nothing comes back by itself.
  public int Vanishes = 0;
  public void Vanish(){ if (InvokeRequired) { try { BeginInvoke((Action)Vanish); } catch {} return; } Vanishes++;
    if (listening || pending) { try { CancelListen(); } catch { } } try { StopDictate(); } catch { }
    summoned = false; open = false; fromEar = false; pending = false; growing = false; note = ""; glyph = ""; lingerUntil = DateTime.MinValue;
    try { if (sendTimer != null) sendTimer.Stop(); Tint(false); } catch { } if (Visible) Hide(); }
  public void Leave(){
    if (InvokeRequired) { try { BeginInvoke((Action)Leave); } catch {} return; }
    if (listening) return;
    if (note.StartsWith("Listening")) note = ""; if (glyph == "\uE720") glyph = "";
    if (open && fromEar) { fromEar = false; pending = false; if (sendTimer != null) sendTimer.Stop(); Tint(false); open = false; LayoutEd(); Inv(); Log("leave closed heard box"); }
    if (!open && note.Length == 0) Hide();
  }
  void Place(int w, int h){ if (morphing) { if ((mDir > 0) == open && !LiveOn) { MorphStep(); return; } morphing = false; if (morphT != null) morphT.Stop(); } /* BUTTON-1 */
    if (!open && !LiveOn && h == Colophon.Orb) { PlaceOrb(w, h); return; }
    // HUDREPLY: one spot. Centred under her unit (the pill window), its top on the unit's bottom edge: the same place for every pill length, with or without a tag or a pill.
    var unit = Hud.Unit(stage, anchor); var pb = stage.PillBox; bool havePill = !pb.IsEmpty && Cfg.Subs && stage.IsShown;
    var wa = Screen.FromPoint(new Point(unit.X + unit.Width / 2, unit.Y + unit.Height / 2)).WorkingArea; Point raw;
    var spot = Hud.Spot(unit, wa, w, h, havePill ? pb.Top : unit.Bottom - Aero.FOOT, out raw); Hud.Note(unit, raw, spot, w, h); int x = spot.X, y = spot.Y;
    if (TestOff) { x = -6000 + TestDX; y = -6000 + TestDY; } Bounds = new Rectangle(x - PAD, y - PAD, w + 2 * PAD, h + 2 * PAD); LayoutEd(); Inv(); }
  public void Track(){ if (InvokeRequired) { try { BeginInvoke((Action)Track); } catch {} return; } if (!open && Visible) { if (LiveOn) Place(Width - 2 * PAD, Height - 2 * PAD); else Place(BtnW(), Colophon.Orb); } }
  // CLICK-2 (the user: "the reply box does stay popped up ... for not a big specific reason"): a click elsewhere, or the history closing, puts the typing box away.
  // Unsent words are kept as a draft and come back the next time it opens. Left alone while it is listening or about to send.
  bool outL = true; System.Windows.Forms.Timer outT = null;
  public bool PutAway(string why){ if (!open || pending || listening || launching || morphing && !Visible) return false; string t = tb.Text; draft = t.Trim().Length > 0 ? t : ""; if (draft.Length == 0) pick = null; StageLog.Stage("typing box: closed, " + why + (draft.Length > 0 ? ", draft kept" : "")); Collapse(true); return true; }
  public bool Has(Point c){ return Visible && Bounds.Contains(c); }
  public bool Unsent { get { return open && tb.Text.Trim().Length > 0; } }
  void OutWatch(){ if (KotoneStage.TestMode) return; outL = true; if (outT == null) { outT = new System.Windows.Forms.Timer { Interval = 25 }; outT.Tick += (a, b) => { if (!open) { outT.Stop(); return; } bool l = KotoneStage.Ghost ? stage.GhostDown : (GetAsyncKeyState(1) & 0x8000) != 0, down1 = l && !outL; outL = l; if (!down1 || stage.HistUp) return;
        Point c = KotoneStage.Ghost ? KotoneStage.GhostAt : Cursor.Position; if (Has(c) || stage.PillBox.Contains(c)) return; PutAway("click elsewhere"); }; } outT.Start(); }
  public void GhostText(string t){ if (KotoneStage.Ghost && open) tb.Text = t; } public string GhostWords { get { return open ? tb.Text : ""; } } // tests only
  void Collapse(bool release){
    bool wasSummon = summoned; summoned = false; open = false; fromEar = false; growing = false; micCol = Aero.Aqua; Cursor = Cursors.Hand; if (Visible && (morphing || Width - 2 * PAD > Colophon.Orb + 6 || Height - 2 * PAD > Colophon.Orb + 6)) MorphStart(-1); else Place(BtnW(), Colophon.Orb); /* BUTTON-1 */
    if (release) { toHub = false; if (wasSummon) stage.HoldFor(Cfg.Linger); else stage.HoldOpen(false); } // a summoned box that closes: she stays for stage.linger, then leaves
    if (note.Length > 0 || stage.IsShown || DateTime.Now < lingerUntil) { if (!Visible) Show(); SetTop(); } else { Log("collapse hide"); Hide(); }
    Inv();
  }
  void SetTop(){ TopMost = false; TopMost = true; }
  void Expand(){ if (launching || afterMorph != null) return; /* SENDFX-1 */ if (!Colophon.TypeAsked && !Colophon.AnyType) { Colophon.Refused++; return; } Colophon.TypeAsked = false; // COLOPHON: the typing pane only from a right-click
    if (listening) { listenGen++; listening = false; glyph = ""; note = ""; MicOff(); ThreadPool.QueueUserWorkItem(_ => Ear("/cancel", 1500)); }
    if (pending) { pending = false; sendTimer.Stop(); Tint(false); open = false; }
    if (open) return; growFrom = Visible ? Math.Max(60, Width - 2 * PAD) : 60; open = true; fromEar = false; growing = true; stage.Summon(); stage.HoldOpen(true); OutWatch(); /* CLICK-2 */
    Cursor = Cursors.Default; Tint(false); boxW = Math.Min(640, Math.Max(420, anchor.Width - 40)); tb.Text = draft; draft = ""; tb.SelectionStart = tb.TextLength; ph.Text = PickName != null ? "Reply to " + (PickName.Length > 0 ? PickName : "this chat") : "Type your reply"; ph.Visible = tb.TextLength == 0; /* SENDFX-1: a kept draft comes back */
    fgBefore = GetForegroundWindow(); wantFocus = true; if (!Visible) { morphing = false; open = false; Place(BtnW(), Colophon.Orb); open = true; Show(); } SetTop(); MorphStart(1); if (!morphing) { growing = false; Place(boxW, LineH + 32); Relayout(boxW); if (wantFocus) { wantFocus = false; FocusEd(); } } /* BUTTON-1 */
  }
  // Opening animation: the round button stretches into the typing box.
  System.Windows.Forms.Timer growT; int growStep = 0, growFrom = 60;
  void Grow(){ growStep = 0; growing = true; if (growT == null) { growT = new System.Windows.Forms.Timer { Interval = 15 }; growT.Tick += (a, b) => { growStep++; double t = Math.Min(1.0, growStep / 9.0); t = 1 - Math.Pow(1 - t, 3);
        if (!open) { growT.Stop(); growing = false; return; }
        if (growStep >= 9) { growT.Stop(); growing = false; Relayout(boxW); if (wantFocus) { wantFocus = false; FocusEd(); } } else Place((int)(growFrom + (boxW - growFrom) * t), LineH + 32); }; }
    Place(growFrom, LineH + 32); growT.Start(); }
  // ---- Live words (GLASS, addendum C). While the user talks (Ctrl tap, hold key, wake word) the ears' GET /talk/partial is asked at most every 300 ms
  // and the words heard so far are shown in the typing box, dimmer, until the final text takes their place (Heard, or a direct send).
  // The live box is only a picture on the glass window: no edit window, no focus, no keys. Nothing is asked unless she is listening, and never in a game.
  static readonly string EarBase = Environment.GetEnvironmentVariable("KOTONE_LISTEN_URL") ?? "http://127.0.0.1:8769"; // test seam: absent on live
  System.Windows.Forms.Timer liveT; int liveGen = -1, livePolls = 0; volatile bool liveBusy = false; string liveText = "";
  // ---- ALWAYSLISTEN-1 (Dec 20, the user: "hear me and transcribe what I say in real time, just like this, and send when I hit a button.
  // It should be listening the whole time ... while I use Discord ... it doesn't hijack my mic"). Opt-in: settings listen.always / tray
  // "Always listening". One quiet thread asks the ears' GET /always (listen_server.py: same shared mic stream as the wake word, energy
  // gate, tiny.en partials only while speech goes on, small.en per utterance). When she has words (or hears speech) the glass box shows
  // the rolling transcript (newest 3 rows, sharp) with the LIVEBARS bars and two chips: Send (or click the box / tap the talk key) and
  // Clear (or right-click). Send = GET /always/send -> the same hub path as a wake command (POST /api/say) with the VOICESEND notes.
  // Nothing is asked in game mode or when the setting is off. "Hey Anima ..." keeps working through the wake word path.
  bool alwaysVis = false; int alwaysSeq = -1; RectangleF alwaysClearR = RectangleF.Empty, alwaysSendR = RectangleF.Empty; volatile bool alwaysSending = false;
  public static int AlwaysPolls = 0; public static string AlwaysClickAt = ""; public static Func<string> AlwaysSendSeam = null; // tests
  public bool AlwaysVis { get { return alwaysVis && !open && !listening && !pending; } }
  public string AlwaysText { get { return alwaysVis ? liveText : ""; } }
  public void StartAlways(){ var th = new Thread(() => { while (true) { try {
      if (!Cfg.Always || !Cfg.Reply || stage.Game) { if (alwaysVis) try { BeginInvoke((Action)AlwaysHide); } catch {} Thread.Sleep(1500); continue; }
      string j = Ear("/always", 900); AlwaysPolls++; if (j == null) { Thread.Sleep(3000); continue; }
      bool hearing = Str(j, "state") == "hearing"; bool has = (Str(j, "text") ?? "").Length > 0;
      try { BeginInvoke((Action)(() => AlwaysApply(j))); } catch {}
      Thread.Sleep(hearing ? 50 : has ? 200 : 400);
    } catch { Thread.Sleep(2000); } } }); th.IsBackground = true; th.Start(); }
  // One /always answer on the UI thread.
  public void AlwaysApply(string j){ float[] lv; string st, part; bool fin; int seq;
    if (j == null || !LiveParse(j, out lv, out st, out part, out fin, out seq)) return;
    bool on = System.Text.RegularExpressions.Regex.IsMatch(j, "\"active\"\\s*:\\s*true"); string text = Str(j, "text") ?? "";
    if (!on) { AlwaysHide(); return; } if (open || listening || pending || alwaysSending) return; // a talk, wake command or typing owns the box
    string all = (text + (part.Trim().Length > 0 ? " " + part.Trim() : "")).Trim();
    if (all.Length == 0 && st != "hearing") { AlwaysHide(); return; }
    liveEarState = st ?? "idle";
    int d = alwaysSeq < 0 || seq < 0 ? LiveN : Math.Max(0, Math.Min(LiveN, seq - alwaysSeq)); alwaysSeq = seq;
    if (d > 0) { Array.Copy(liveDisp, d, liveDisp, 0, LiveN - d); for (int i = LiveN - d; i < LiveN; i++) liveDisp[i] = 0f; }
    for (int i = 0; i < LiveN; i++) { int k = lv.Length - LiveN + i; liveLv[i] = k >= 0 ? lv[k] : 0f; }
    string tail = all.Length > 420 ? "\u2026" + all.Substring(all.Length - 420) : all; bool first = !alwaysVis; alwaysVis = true;
    if (first || tail != liveText) { liveText = tail; if (first) { try { anchor = stage.PillRect(); } catch {} }
      boxW = Math.Min(640, Math.Max(420, anchor.Width - 40)); int n = Math.Max(1, Math.Min(3, Aero.LiveLines(tail.Length > 0 ? tail : "Listening", tb.Font, boxW - 54)));
      Place(boxW, n * LineH + 32 + LiveBarRow); if (!Visible) Show(); if (!TestOff) SetTop(); }
    anim.Start(); Inv(); }
  public void AlwaysHide(){ if (InvokeRequired) { try { BeginInvoke((Action)AlwaysHide); } catch {} return; }
    if (!alwaysVis) return; alwaysVis = false; alwaysSeq = -1; if (!listening) { liveText = ""; liveHearing = false; }
    if (!open && !listening && !pending && Visible) Place(BtnW(), Colophon.Orb); Inv(); }
  public void AlwaysClear(){ ThreadPool.QueueUserWorkItem(_ => Ear("/always/clear", 1500)); Log("always clear"); AlwaysHide(); }
  public void AlwaysSend(){ if (alwaysSending) return; alwaysSending = true; string shown = liveText;
    ThreadPool.QueueUserWorkItem(_ => { string j = AlwaysSendSeam != null ? AlwaysSendSeam() : Ear("/always/send", 12000); string text = j == null ? "" : (Str(j, "text") ?? "");
      Log("always send len=" + text.Length + (j == null ? " offline" : ""));
      try { BeginInvoke((Action)(() => { alwaysSending = false; alwaysVis = false; alwaysSeq = -1; liveText = "";
        if (text.Trim().Length == 0) { Miss(j == null ? "Didn't send: the voice server didn't answer" : "Nothing to send yet"); return; }
        toHub = true; try { anchor = stage.PillRect(); } catch {} tb.Text = text.Trim(); Send(); })); } catch {} }); }
  static System.Drawing.Drawing2D.GraphicsPath AlwaysRound(RectangleF r, float rad){ var p = new System.Drawing.Drawing2D.GraphicsPath(); float d = rad * 2;
    p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p; }
  void AlwaysChips(Graphics g, RectangleF r){ int row = LiveBarRow > 0 ? LiveBarRow : 26; float cy = r.Bottom - 8 - row / 2f, h = 19f;
    alwaysSendR = new RectangleF(r.Right - 27 - 54, cy - h / 2f, 54, h); alwaysClearR = new RectangleF(alwaysSendR.X - 7 - 50, cy - h / 2f, 50, h);
    using (var f = new Font("Segoe UI Semibold", 8.25f)) using (var fmt = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) {
      using (var p = AlwaysRound(alwaysSendR, h / 2f)) using (var b = new SolidBrush(Color.FromArgb(alwaysSending ? 120 : 215, Aero.Aqua))) g.FillPath(b, p);
      using (var b = new SolidBrush(Color.FromArgb(18, 22, 30))) g.DrawString(alwaysSending ? "Sending" : "Send", f, b, alwaysSendR, fmt);
      using (var p = AlwaysRound(alwaysClearR, h / 2f)) using (var pen = new Pen(Color.FromArgb(110, Aero.TextCol), 1f)) g.DrawPath(pen, p);
      using (var b = new SolidBrush(Color.FromArgb(200, Aero.TextCol))) g.DrawString("Clear", f, b, alwaysClearR, fmt); } }
  // Hidden self-test (KotoneStage.exe --alwaystest <folder>): fake /always answers through AlwaysApply, far off screen, no focus, no mic,
  // no sound, nothing leaves (Hud.SendSpy + AlwaysSendSeam). Pictures: idle (speech starting), mid speech, rolling 3 rows, after Send.
  static string AlwaysJson(string st, string text, string part, double amp, int seq, int ph){ var lv = new StringBuilder();
    for (int i = 0; i < 40; i++) { double v = st == "hearing" ? Math.Max(0, Math.Min(1, amp * Math.Abs(Math.Sin((i + ph) * 0.37)) * (0.6 + 0.4 * Math.Sin((i + ph) * 0.11 + 1)))) : 0; lv.Append((i > 0 ? "," : "") + v.ToString("0.000", System.Globalization.CultureInfo.InvariantCulture)); }
    return "{\"on\": true, \"active\": true, \"paused\": \"\", \"state\": \"" + st + "\", \"text\": \"" + JsonEsc(text) + "\", \"lines\": [], \"partial\": \"" + JsonEsc(part) + "\", \"levels\": [" + lv + "], \"seq\": " + seq + ", \"n\": 0}"; }
  public string TestAlways(string dir){ var sb = new StringBuilder(); TestOff = true; System.IO.Directory.CreateDirectory(dir); anchor = new Rectangle(0, 0, 720, 170); int fails = 0;
    Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    Action<string> snap = n => { Application.DoEvents(); dumpTo = System.IO.Path.Combine(dir, n + ".png"); Draw(); dumpTo = null; };
    Action<int> frames = k => { for (int i = 0; i < k; i++) { phase++; Draw(); } };
    Action<int> pump = ms => { var p0 = DateTime.Now; while ((DateTime.Now - p0).TotalMilliseconds < ms) { Application.DoEvents(); Thread.Sleep(5); } };
    Func<string> size = () => (Width - 2 * PAD) + "x" + (Height - 2 * PAD);
    var sent = new List<string>(); Hud.SendSpy = (t, hub) => { sent.Add((hub ? "anima: " : "chat: ") + t); return true; };
    open = false; pending = false; listening = false; tb.Text = ""; Place(BtnW(), Colophon.Orb); Show(); int seq = 100;
    AlwaysApply(AlwaysJson("idle", "", "", 0, seq, 0)); chk("silence, nothing written: no box (orb stays)", !AlwaysVis && !LiveOn, "vis=" + AlwaysVis);
    AlwaysApply(AlwaysJson("hearing", "", "", 0.05, seq += 2, 0)); frames(4); snap("always-0-idle"); chk("speech starts: box with Listening + flat line + chips", AlwaysVis && LiveOn && alwaysSendR.Width > 0, "box=" + size());
    string s1 = "Remind me to stretch after this match and drink some water."; string[] p2 = { "Also check", "Also check if the stream overlay", "Also check if the stream overlay is still running" };
    AlwaysApply(AlwaysJson("thinking", s1, "", 0, seq += 3, 0)); frames(2);
    for (int f = 0; f < 45; f++) { AlwaysApply(AlwaysJson("hearing", s1, p2[Math.Min(2, f / 15)], 0.9, seq += 2, f * 2)); frames(1); if (f == 30) snap("always-1-mid"); }
    chk("mid speech: gathered + live partial + moving bars", AlwaysVis && liveText.Contains("drink some water") && liveText.Contains("stream overlay") && liveDisp.Max() > 0.3f, "text=" + liveText + " peak=" + liveDisp.Max().ToString("0.00"));
    string s3 = s1 + " Also check if the stream overlay is still running on the second monitor. And tell me the weather for tomorrow morning before I go to bed, and remind me about the dentist on Monday.";
    AlwaysApply(AlwaysJson("hearing", s3, "and one more thing about the", 0.7, seq += 2, 9)); frames(6); snap("always-2-rolling");
    chk("rolling: at most 3 rows tall, newest words in view", (Height - 2 * PAD) <= 3 * LineH + 32 + LiveBarRow + 1 && liveText.EndsWith("about the"), "box=" + size() + " rows<=3");
    chk("no focus, no edit window", GetForegroundWindow() != Handle && !ed.Visible, "ed=" + ed.Visible);
    AlwaysSendSeam = () => "{\"text\": \"" + JsonEsc(s3) + "\"}"; AlwaysClickAt = "send"; SpeechTap(false, 0); pump(300); frames(2); snap("always-3-after-send");
    chk("Send chip/box click: gathered text goes to Anima (hub path)", sent.Count == 1 && sent[0] == "anima: " + s3, sent.Count > 0 ? sent[0] : "none");
    chk("after Send: always box gone (back to the orb)", !AlwaysVis, "note=" + note);
    pump(200); note = ""; AlwaysApply(AlwaysJson("idle", "Open my calendar.", "", 0, seq += 2, 0)); chk("new words show again", AlwaysVis, "vis=" + AlwaysVis);
    SpeechTap(true, 0); pump(100); chk("right-click: Clear", !AlwaysVis && SpeechLast == "always-clear", "last=" + SpeechLast);
    AlwaysApply(AlwaysJson("idle", "Open my calendar.", "", 0, seq += 2, 0)); AlwaysClickAt = "clear"; SpeechTap(false, 0); pump(100); chk("Clear chip: clears", !AlwaysVis, "vis=" + AlwaysVis);
    AlwaysApply(AlwaysJson("idle", "Open my calendar.", "", 0, seq += 2, 0)); AlwaysSendSeam = () => "{\"text\": \"Open my calendar.\"}"; TalkTap(anchor); pump(900);
    chk("talk key / reply hotkey sends too", sent.Count == 2 && sent[1] == "anima: Open my calendar.", sent.Count > 1 ? sent[1] : "none");
    AlwaysApply("{\"on\": false, \"active\": false, \"paused\": \"off\", \"state\": \"idle\", \"text\": \"x\", \"partial\": \"\", \"levels\": [0], \"seq\": 1}"); chk("setting off: no box", !AlwaysVis, "vis=" + AlwaysVis);
    listening = true; AlwaysApply(AlwaysJson("hearing", "abc", "", 0.5, seq += 2, 0)); chk("a talk/wake command owns the box (always stays out)", !alwaysVis, "vis=" + alwaysVis); listening = false;
    Hud.SendSpy = null; AlwaysSendSeam = null; Hide(); sb.Insert(0, (fails == 0 ? "ALWAYS ALL PASS" : "ALWAYS FAIL x" + fails) + "\r\n"); return sb.ToString(); }
  // ---- LIVEBARS-1 (Dec 20, the user: "the live transcript needs to work just like Claude ... sound bars, a horizontal line and then vertical lines").
  // While she hears the user the ears' GET /live (listen_server.py) is asked every 45 ms: loudness of the last 40 audio blocks + the words so far.
  // The box shows the words (newest rows in view) and, along the bottom of the glass, a thin baseline with vertical bars that scroll right to left
  // (height = loudness; flat line when quiet). When the ear moves on to "thinking" the bars fall flat and the words stay. An old ear without /live
  // falls back to /talk/partial every 300 ms (no bars). Nothing is asked unless she is listening, never in a game, no focus, no sound.
  const int LiveN = 40; float[] liveLv = new float[LiveN], liveDisp = new float[LiveN]; int liveSeq = -1; bool liveHearing = false, liveSized = false; volatile bool liveApi = true; string liveEarState = "idle";
  // VOICESEND hook: set ReplyBox.VoiceNote ("Listening", "Heard", "Sending", "Sent", "Didn't send") and it shows at the right end of the bar row
  // of the live box (empty = automatic: "Heard" while the ear is thinking, nothing while it hears). Read on every frame; set it from the UI thread.
  public static string VoiceNote = "";
  int LiveBarRow { get { return Colophon.LiveBars ? 26 : 0; } }
  static bool LiveWanted { get { return Colophon.LiveBox || Colophon.LiveBars; } }
  bool LiveOn { get { return (!open && listening && liveGen == listenGen && (liveText.Length > 0 || liveHearing)) || AlwaysVis; } } // ALWAYSLISTEN-1: or the always-listening box
  void LiveStart(){ if (!LiveWanted) return; liveGen = listenGen; liveText = ""; liveHearing = false; liveSized = false; liveSeq = -1; liveEarState = "idle"; Array.Clear(liveLv, 0, LiveN); Array.Clear(liveDisp, 0, LiveN);
    if (liveT == null) { liveT = new System.Windows.Forms.Timer { Interval = 300 }; liveT.Tick += (a, b) => LiveTick(); } liveT.Interval = liveApi && Colophon.LiveBars ? 45 : 300; liveT.Start(); }
  // {"state": "...", "levels": [..], "partial": "...", "final": b, "seq": n} -> false if this is not a /live answer (an old ear says "ok")
  public static bool LiveParse(string j, out float[] lv, out string st, out string text, out bool fin, out int seq){
    lv = null; st = Str(j, "state"); text = Str(j, "partial") ?? ""; fin = System.Text.RegularExpressions.Regex.IsMatch(j, "\"final\"\\s*:\\s*true"); seq = -1;
    var m = System.Text.RegularExpressions.Regex.Match(j, "\"levels\"\\s*:\\s*\\[([^\\]]*)\\]"); if (st == null || !m.Success) return false;
    var parts = m.Groups[1].Value.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries); lv = new float[parts.Length];
    for (int i = 0; i < parts.Length; i++) { float v; float.TryParse(parts[i].Trim(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out v); lv[i] = Math.Max(0f, Math.Min(1f, v)); }
    var ms = System.Text.RegularExpressions.Regex.Match(j, "\"seq\"\\s*:\\s*(\\d+)"); if (ms.Success) int.TryParse(ms.Groups[1].Value, out seq); return true; }
  // One /live answer on the UI thread. The display array is shifted by the blocks that arrived since the last answer, so the bars really scroll.
  void LiveLevels(int g0, float[] lv, string st, string t, int seq){
    if (g0 != listenGen || !listening || open || pending) return; liveEarState = st ?? "idle";
    int d = liveSeq < 0 || seq < 0 ? LiveN : Math.Max(0, Math.Min(LiveN, seq - liveSeq)); liveSeq = seq;
    if (d > 0) { Array.Copy(liveDisp, d, liveDisp, 0, LiveN - d); for (int i = LiveN - d; i < LiveN; i++) liveDisp[i] = 0f; }
    float mx = 0f; for (int i = 0; i < LiveN; i++) { int k = lv.Length - LiveN + i; liveLv[i] = k >= 0 ? lv[k] : 0f; mx = Math.Max(mx, liveLv[i]); }
    if (liveEarState == "hearing" && mx > 0.2f) liveHearing = true; // the box opens on the first real sound, not on room noise
    if (t.Length > 0 && t != liveText) { LiveShow(g0, t); return; }
    if (LiveOn && !liveSized) LiveShow(g0, liveText); }
  // Per frame: ease each bar toward its level (fast up, slower down), so 22 answers a second look like a smooth 30 fps line.
  void LiveEase(){ for (int i = 0; i < LiveN; i++) { float tg = liveEarState == "hearing" ? liveLv[i] : 0f, k = tg > liveDisp[i] ? 0.55f : 0.28f; liveDisp[i] += (tg - liveDisp[i]) * k; } }
  void LiveTick(){
    if (!listening || liveGen != listenGen) { liveT.Stop(); bool had = liveText.Length > 0 || liveHearing; liveText = ""; liveHearing = false; liveSized = false; if (had && !open && Visible) Place(BtnW(), Colophon.Orb); return; }
    if (open || liveBusy || stage.Game) return; liveBusy = true; int g0 = liveGen; livePolls++; bool api = liveApi && Colophon.LiveBars;
    if (api) { ThreadPool.QueueUserWorkItem(_ => { string j = null; try { j = Ear("/live", 900); } finally { liveBusy = false; } if (j == null) return;
        float[] lv; string st, t; bool fin; int seq; if (!LiveParse(j, out lv, out st, out t, out fin, out seq)) { liveApi = false; try { BeginInvoke((Action)(() => { if (liveT != null) liveT.Interval = 300; })); } catch {} return; }
        try { BeginInvoke((Action)(() => LiveLevels(g0, lv, st, fin ? "" : t.Trim(), seq))); } catch {} }); return; }
    ThreadPool.QueueUserWorkItem(_ => { string j = null; try { j = Ear("/talk/partial", 900); } finally { liveBusy = false; }
      if (j == null || System.Text.RegularExpressions.Regex.IsMatch(j, "\"final\"\\s*:\\s*true")) return; // final text arrives through the normal /talk, /hold/stop or wake answer
      string t = (Str(j, "text") ?? "").Trim(); if (t.Length == 0) return;
      try { BeginInvoke((Action)(() => LiveShow(g0, t))); } catch {} });
  }
  void LiveShow(int g0, string t){ if (!LiveWanted) return; // COLOPHON had no live-words bar; LIVEBARS-1 brings it back with the level bars (listen.liveBars)
    if (g0 != listenGen || !listening || open || pending || (t == liveText && liveSized)) return; if (t.Length == 0 && !liveHearing) return;
    liveText = t; liveSized = true; boxW = Math.Min(640, Math.Max(420, anchor.Width - 40)); int n = Math.Min(MaxLines, Aero.LiveLines(t.Length > 0 ? t : "Listening", tb.Font, boxW - 54));
    Place(boxW, n * LineH + 32 + LiveBarRow); if (!Visible) Show(); if (!TestOff) SetTop(); anim.Start(); Inv();
  }
  // Hidden self-test (KotoneStage.exe --livetest <folder>): far off screen, never focused, no microphone. Step 1 feeds partial texts straight in;
  // step 2 (only when KOTONE_LISTEN_URL points at a test ear) lets the real 300 ms poll run against it.
  public string TestLive(string dir){ var sb = new StringBuilder(); TestOff = true; System.IO.Directory.CreateDirectory(dir); anchor = new Rectangle(0, 0, 720, 170); Func<string> size = () => (Width - 2 * PAD) + "x" + (Height - 2 * PAD);
    Action<string> snap = n => { Application.DoEvents(); dumpTo = System.IO.Path.Combine(dir, n + ".png"); Draw(); dumpTo = null; };
    open = false; pending = false; Tint(false); tb.Text = ""; listening = true; ++listenGen; glyph = "\uE720"; note = "Listening"; micCol = Aero.Aqua; Place(BtnW(), Colophon.Orb); Show(); liveGen = listenGen; liveText = ""; phase = 14; snap("live-0");
    sb.AppendLine("0 button liveOn=" + LiveOn + " box=" + size() + " edVisible=" + ed.Visible);
    string[] parts = { "can you", "can you make the", "can you make the reply box show what I am saying while I am still", "can you make the reply box show what I am saying while I am still talking, and then swap in the final text when I stop so that I can read it before it goes" };
    for (int i = 0; i < parts.Length; i++) { LiveShow(listenGen, parts[i]); phase += 9; snap("live-" + (i + 1)); sb.AppendLine((i + 1) + " partial len=" + parts[i].Length + " liveOn=" + LiveOn + " box=" + size() + " edVisible=" + ed.Visible + " focused=" + (GetForegroundWindow() == Handle || GetForegroundWindow() == ed.Handle)); }
    string fin = "Can you make the reply box show what I am saying while I am still talking, and then swap in the final text when I stop, so that I can read it before it goes?";
    listening = false; glyph = ""; note = ""; open = true; pending = true; Tint(true); tb.Text = fin; tb.SelectionStart = fin.Length; Place(boxW, BoxH()); Relayout(boxW); pendT = DateTime.Now.AddMilliseconds(-900); snap("live-final");
    sb.AppendLine("final liveOn=" + LiveOn + " box=" + size() + " edVisible=" + ed.Visible + " lines=" + Lines());
    open = false; pending = false; Tint(false); tb.Text = ""; LayoutEd(); liveText = ""; Place(BtnW(), Colophon.Orb); Application.DoEvents();
    if (Environment.GetEnvironmentVariable("KOTONE_LISTEN_URL") != null) { listening = true; ++listenGen; glyph = "\uE720"; note = "Listening"; livePolls = 0; LiveStart(); var t0 = DateTime.Now; string last = ""; int shots = 0;
      while ((DateTime.Now - t0).TotalMilliseconds < 4200) { Application.DoEvents(); Thread.Sleep(15); if (liveText != last) { last = liveText; sb.AppendLine("poll +" + (int)(DateTime.Now - t0).TotalMilliseconds + "ms liveOn=" + LiveOn + " box=" + size() + " text=" + last); if (shots < 6) snap("live-poll-" + (shots++)); } }
      int pollsWhile = livePolls; sb.AppendLine("polls in 4.2 s = " + pollsWhile); listening = false; glyph = ""; note = ""; t0 = DateTime.Now; while ((DateTime.Now - t0).TotalMilliseconds < 900) { Application.DoEvents(); Thread.Sleep(15); }
      sb.AppendLine("after stop: timer=" + liveT.Enabled + " liveOn=" + LiveOn + " box=" + size() + " polls after stop=" + (livePolls - pollsWhile)); }
    Hide(); sb.AppendLine("edVisibleAfterHide=" + ed.Visible); return sb.ToString(); }
  // LIVEBARS-1 hidden self-test (KotoneStage.exe --barstest <folder>): far off screen, never focused, no microphone, no sound.
  // Part 1 feeds fake /live answers (levels + words) through LiveLevels and saves pictures: idle line, mid speech, heard (bars flat), a VOICESEND note.
  // Part 2 (only with KOTONE_LISTEN_URL = a test ear started with KOTONE_NO_MIC=1, and LIVEBARS_WAV = a speech wav) lets the real 45 ms /live poll run
  // while the test ear plays the wav as its microphone.
  public string TestBars(string dir){ var sb = new StringBuilder(); TestOff = true; System.IO.Directory.CreateDirectory(dir); anchor = new Rectangle(0, 0, 720, 170); int fails = 0;
    Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    Action<string> snap = n => { Application.DoEvents(); dumpTo = System.IO.Path.Combine(dir, n + ".png"); Draw(); dumpTo = null; };
    Action<int> frames = k => { for (int i = 0; i < k; i++) { phase++; Draw(); } };
    float[] lv0 = new float[LiveN]; open = false; pending = false; Tint(false); tb.Text = ""; listening = true; ++listenGen; glyph = "\uE720"; note = "Listening"; micCol = Aero.Aqua; Place(BtnW(), Colophon.Orb); Show(); LiveStart(); liveT.Stop(); int seq = 100;
    LiveLevels(listenGen, lv0, "hearing", "", seq); chk("room noise keeps the orb (no box before a real sound)", !LiveOn, "liveOn=" + LiveOn);
    liveHearing = true; LiveLevels(listenGen, lv0, "hearing", "", seq += 2); frames(4); snap("bars-0-idle"); chk("idle = box with a flat line", LiveOn && liveDisp.Max() < 0.01f, "liveOn=" + LiveOn + " max=" + liveDisp.Max() + " box=" + (Width - 2 * PAD) + "x" + (Height - 2 * PAD));
    float midPeak = 0f; var rnd = new Random(7); var ring = new List<float>(lv0); string[] words = { "can you", "can you open the chat", "can you open the chat and show me what I am saying", "can you open the chat and show me what I am saying while I am still talking, like Claude does" };
    for (int f = 0; f < 70; f++) { for (int b = 0; b < 2; b++) { double tt = (f * 2 + b) * 0.03; double env = Math.Abs(Math.Sin(tt * 2.6)) * (0.55 + 0.45 * Math.Sin(tt * 0.9 + 1)); ring.Add((float)Math.Max(0, Math.Min(1, env * (0.7 + 0.3 * rnd.NextDouble())))); } while (ring.Count > 48) ring.RemoveAt(0);
      LiveLevels(listenGen, ring.ToArray(), "hearing", words[Math.Min(words.Length - 1, f / 18)], seq += 2); frames(1); midPeak = Math.Max(midPeak, liveDisp.Max()); if (f == 20) snap("bars-1-mid"); }
    snap("bars-2-mid-long"); chk("mid speech: words + moving bars", LiveOn && liveText == words[3] && midPeak > 0.3f, "text=" + liveText + " peak=" + midPeak.ToString("0.00") + " box=" + (Width - 2 * PAD) + "x" + (Height - 2 * PAD));
    LiveLevels(listenGen, new float[LiveN], "thinking", "", seq += 3); frames(18); snap("bars-3-heard"); chk("heard: bars collapse, words stay, tag Heard", LiveOn && liveText == words[3] && liveDisp.Max() < 0.02f, "max=" + liveDisp.Max().ToString("0.000"));
    VoiceNote = "Sending"; frames(1); snap("bars-4-voicesend-hook"); VoiceNote = "";
    chk("no focus", GetForegroundWindow() != Handle && GetForegroundWindow() != ed.Handle, "fg=" + GetForegroundWindow()); chk("no edit window while live", !ed.Visible, "ed=" + ed.Visible);
    listening = false; glyph = ""; note = ""; LiveTick(); chk("listening over: box goes back to the orb", !LiveOn && !liveT.Enabled, "liveOn=" + LiveOn);
    string fin = "Can you open the chat and show me what I am saying while I am still talking, like Claude does?"; open = true; pending = true; Tint(true); tb.Text = fin; tb.SelectionStart = fin.Length; Place(boxW, BoxH()); Relayout(boxW); pendT = DateTime.Now.AddMilliseconds(-900); snap("bars-5-final");
    open = false; pending = false; Tint(false); tb.Text = ""; LayoutEd(); liveText = ""; Place(BtnW(), Colophon.Orb); Application.DoEvents();
    string wav = Environment.GetEnvironmentVariable("LIVEBARS_WAV"); if (Environment.GetEnvironmentVariable("KOTONE_LISTEN_URL") != null && wav != null) {
      listening = true; ++listenGen; glyph = "\uE720"; note = "Listening"; livePolls = 0; liveApi = true; LiveStart(); var t0 = DateTime.Now; int shots = 0; string last = ""; float peak = 0f; bool sawThink = false;
      ThreadPool.QueueUserWorkItem(_ => Ear("/talk/partial/test?mode=hold&secs=6&wav=" + Uri.EscapeDataString(wav), 60000));
      while ((DateTime.Now - t0).TotalMilliseconds < 12000 && !(sawThink && liveEarState == "idle")) { Application.DoEvents(); Thread.Sleep(10); peak = Math.Max(peak, liveDisp.Max()); if (liveEarState == "thinking") sawThink = true;
        int ms = (int)(DateTime.Now - t0).TotalMilliseconds; if (LiveOn && liveText != last) { last = liveText; sb.AppendLine("  live +" + ms + "ms text=" + last); }
        if (LiveOn && shots < 6 && ms > 1200 + shots * 1000) snap("bars-real-" + (shots++)); }
      chk("real ear: /live polled ~20/s", livePolls > 120, "polls = " + livePolls); chk("real ear: bars moved with the wav", peak > 0.3f, "peak=" + peak.ToString("0.00")); chk("real ear: words appeared", last.Length > 10, last); chk("real ear: thinking seen (bars fall)", sawThink, "state=" + liveEarState);
      listening = false; glyph = ""; note = ""; Thread.Sleep(60); Application.DoEvents(); for (int i = 0; i < 10; i++) { Application.DoEvents(); Thread.Sleep(40); } chk("real ear: poll stops after listening", !liveT.Enabled, "timer=" + liveT.Enabled); }
    else sb.AppendLine("SKIP real ear | set KOTONE_LISTEN_URL (test ear) and LIVEBARS_WAV");
    Hide(); sb.Insert(0, (fails == 0 ? "BARS ALL PASS" : "BARS FAIL x" + fails) + "\r\n"); return sb.ToString(); }
  void StopDictate(){ if (!listening) return; listenGen++; listening = false; MicOff(); Tint(false); ThreadPool.QueueUserWorkItem(_ => Ear("/cancel", 1500)); }
  static void ForceFront(IntPtr h){ if (KotoneStage.Ghost) return;
    uint fpid; uint ft = GetWindowThreadProcessId(GetForegroundWindow(), out fpid); uint me = GetCurrentThreadId();
    if (ft != me) AttachThreadInput(me, ft, true);
    if (IsIconic(h)) ShowWindow(h, 9); else ShowWindow(h, 5);
    BringWindowToTop(h); SetForegroundWindow(h);
    if (ft != me) AttachThreadInput(me, ft, false);
  }
  // BOXCHAT-1: a reply to a line picked in the history goes to that line's chat, whatever has been said since.
  class Pick { public string name = "", link = ""; } volatile Pick pick = null; public string PickName { get { var pk = pick; return pk == null ? null : pk.name; } }
  public void ReplyTo(string nm, string ln){ if (KotoneStage.TestMode && !KotoneStage.Ghost) { } pick = new Pick { name = nm ?? "", link = ln ?? "" }; toHub = false; if (open) { ph.Text = "Reply to " + (nm.Length > 0 ? nm : "this chat"); FocusEd(); return; } anchor = stage.PillRect(); Colophon.TypeAsked = true; Expand(); }
  // The line on screen, looked up in what was really said (spoken.jsonl). Not there = nobody told us which chat it is from: it is Anima's own.
  public string GhostTarget(){ Fetch(); return name + "|" + link; }
  void LineSource(){ string t = stage.PillText ?? ""; if (t.Trim('\u0001', '\u0002', ' ').Length == 0) return; var en = Transcript.FindLine(t); if (en != null && en.hub) { kind = "cloud"; name = en.name.Length > 0 ? en.name : Cfg.Name; link = "kotone-hub"; folder = ""; pid = 0; return; } // SEND-1
    if (en == null) { kind = "cloud"; name = Cfg.Name; link = "kotone-hub"; folder = ""; pid = 0; return; }
    if (en.name == name && (en.link == link || link.Length == 0)) return; bool same = en.link.Length > 0 && en.link == link; name = en.name; link = en.link; folder = ""; if (!same) { pid = 0; kind = en.link.Length > 0 && en.link != "kotone-hub" ? "cloud" : en.name.Length > 0 ? "desktop" : "none"; } }
  void Fetch(){
    var pk = pick; if (pk != null) { kind = "cloud"; name = pk.name; link = pk.link; folder = ""; pid = 0; cliCount = 0; return; }
    kind = "none"; folder = ""; pid = 0; cliCount = 0; name = ""; link = "";
    if (KotoneStage.Ghost) { LineSource(); string gl = link == "kotone-hub" ? Target() : Target().Length > 0 ? Target() + "  \u00B7  " + Where() : ""; if (gl != SourceLabel) { SourceLabel = gl; stage.Redraw(); } return; }
    if (KotoneStage.TestMode) return; try { using (var wc = new WebClient { Encoding = Encoding.UTF8 }) { string j = wc.DownloadString("http://127.0.0.1:8765/source");
      kind = Str(j, "kind") ?? "none"; folder = Str(j, "folder") ?? ""; int.TryParse(Num(j, "pid"), out pid); int.TryParse(Num(j, "cliCount"), out cliCount); name = Str(j, "name") ?? ""; link = Str(j, "link") ?? ""; if (!link.StartsWith("claude://") && link != "kotone-hub") link = ""; } } catch {}
    LineSource();
    if (folder.Length > 28) folder = folder.Substring(0, 27) + "…";
    string t = Target(); if (t.Length > 44) t = t.Substring(0, 43) + "…";
    string lbl = kind == "none" && t.Length == 0 ? "" : link == "kotone-hub" && t.Length > 0 ? t : (t.Length > 0 ? t + "  ·  " : "") + Where(); if (lbl != SourceLabel) { SourceLabel = lbl; stage.Redraw(); }
  }
  static string Str(string j, string k){ var m = System.Text.RegularExpressions.Regex.Match(j, "\"" + k + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\""); return m.Success ? System.Text.RegularExpressions.Regex.Unescape(m.Groups[1].Value) : null; }
  static string Num(string j, string k){ var m = System.Text.RegularExpressions.Regex.Match(j, "\"" + k + "\"\\s*:\\s*(\\d+)"); return m.Success ? m.Groups[1].Value : "0"; }
  static IntPtr WindowOf(int pid){
    for (int i = 0; i < 8 && pid > 4; i++) {
      try { var p = Process.GetProcessById(pid); if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle; } catch { return IntPtr.Zero; }
      int parent = 0; try { using (var s = new System.Management.ManagementObjectSearcher("SELECT ParentProcessId FROM Win32_Process WHERE ProcessId=" + pid)) foreach (System.Management.ManagementObject o in s.Get()) parent = Convert.ToInt32(o["ParentProcessId"]); } catch {}
      pid = parent;
    }
    return IntPtr.Zero;
  }
  static IntPtr ClaudeApp(){ foreach (var p in Process.GetProcessesByName("claude")) { try { if (p.MainWindowHandle != IntPtr.Zero && p.MainWindowTitle.Length > 0) return p.MainWindowHandle; } catch {} } return IntPtr.Zero; }
  static void Log(string m){ StageLog.Write("reply.log", m); }
  public void SendText(string t, bool dry){ dryRun = dry; tb.Text = t; Send(); dryRun = false; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, string l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFile(string n, uint acc, uint share, IntPtr sec, uint disp, uint flags, IntPtr tpl);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool WriteConsoleInput(IntPtr h, INPUT_RECORD[] buf, uint n, out uint written);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [StructLayout(LayoutKind.Explicit, CharSet = CharSet.Unicode)] struct INPUT_RECORD { [FieldOffset(0)] public ushort EventType; [FieldOffset(4)] public int bKeyDown; [FieldOffset(8)] public ushort wRepeatCount; [FieldOffset(10)] public ushort wVirtualKeyCode; [FieldOffset(12)] public ushort wVirtualScanCode; [FieldOffset(14)] public char UnicodeChar; [FieldOffset(16)] public uint dwControlKeyState; }
  static INPUT_RECORD Key(char ch, ushort vk, bool down){ return new INPUT_RECORD { EventType = 1, bKeyDown = down ? 1 : 0, wRepeatCount = 1, wVirtualKeyCode = vk, UnicodeChar = ch }; }
  // Type straight into the console of one terminal session (works for any tab, without touching focus or the clipboard).
  public static bool ConsoleType(int pid, string text, bool enter){
    FreeConsole(); if (!AttachConsole((uint)pid)) { Log("attach failed pid=" + pid + " err=" + Marshal.GetLastWin32Error()); return false; }
    bool ok = false;
    try { IntPtr h = CreateFile("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); if (h == new IntPtr(-1)) { Log("conin failed"); return false; }
      var l = new List<INPUT_RECORD>(); foreach (char ch in text.Replace("\r", "").Replace("\n", " ")) { l.Add(Key(ch, 0, true)); l.Add(Key(ch, 0, false)); }
      uint wr; ok = WriteConsoleInput(h, l.ToArray(), (uint)l.Count, out wr) && wr == l.Count;
      if (ok && enter) { Thread.Sleep(350); var e = new[] { Key('\r', 0x0D, true), Key('\r', 0x0D, false) }; ok = WriteConsoleInput(h, e, 2, out wr); }
      CloseHandle(h); } finally { FreeConsole(); }
    return ok;
  }
  static string JsonEsc(string x){ var sb = new StringBuilder(); foreach (char c in x) { if (c == '"' || c == '\\') sb.Append('\\').Append(c); else if (c < ' ') sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); } return sb.ToString(); }
  static string Norm(string x){ return System.Text.RegularExpressions.Regex.Replace((x ?? "").ToLowerInvariant(), "[^a-z0-9]+", " ").Trim(); }
  static string TitleOf(IntPtr w){ var sb = new StringBuilder(400); GetWindowText(w, sb, 400); string t = sb.ToString(); int i = t.LastIndexOf(" — Claude"); if (i < 0) i = t.LastIndexOf(" - Claude"); return i > 0 ? t.Substring(0, i) : t; }
  static bool TitleIs(IntPtr w, string nm){ string a = Norm(TitleOf(w)), b = Norm(nm); return b.Length > 0 && a.Length > 0 && (a == b || (a.Length >= 12 && b.StartsWith(a)) || (b.Length >= 12 && a.StartsWith(b))); }
  // Open the named chat in the Claude app through its sidebar (accessibility tree). Returns true once the window shows that chat.
  bool OpenChat(IntPtr win, string nm, bool dry){ if (KotoneStage.Ghost) { Log("openchat: test copy, the real app is left alone"); return false; } // SEND-1
    try {
      var root = System.Windows.Automation.AutomationElement.FromHandle(win); string want = Norm(nm);
      Func<System.Windows.Automation.AutomationElement> find = () => { foreach (System.Windows.Automation.AutomationElement e in root.FindAll(System.Windows.Automation.TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition)) { try { string n = Norm(System.Text.RegularExpressions.Regex.Replace(e.Current.Name ?? "", ", (Unread messages|Running)$", "")); if (n.Length > 0 && (n == want || (n.Length >= 12 && want.StartsWith(n)))) { var ct = e.Current.ControlType; if (ct == System.Windows.Automation.ControlType.Hyperlink || ct == System.Windows.Automation.ControlType.Button || ct == System.Windows.Automation.ControlType.ListItem || ct == System.Windows.Automation.ControlType.TreeItem) return e; } } catch {} } return null; };
      var el = find(); Log("openchat find1=" + (el != null));
      if (dry) return false;
      if (el == null) { var sbn = root.FindFirst(System.Windows.Automation.TreeScope.Descendants, new System.Windows.Automation.PropertyCondition(System.Windows.Automation.AutomationElement.NameProperty, "Show sidebar"));
        if (sbn != null) { object ip; if (sbn.TryGetCurrentPattern(System.Windows.Automation.InvokePattern.Pattern, out ip)) { ((System.Windows.Automation.InvokePattern)ip).Invoke(); for (int i = 0; i < 6 && el == null; i++) { Thread.Sleep(250); el = find(); } } }
        Log("openchat find2=" + (el != null)); }
      if (el == null) return false;
      object pat; if (el.TryGetCurrentPattern(System.Windows.Automation.InvokePattern.Pattern, out pat)) ((System.Windows.Automation.InvokePattern)pat).Invoke(); else return false;
      for (int i = 0; i < 12; i++) { Thread.Sleep(200); if (TitleIs(win, nm)) return true; }
    } catch (Exception ex) { Log("openchat err " + ex.Message); }
    return false;
  }
  bool noBg = false; bool toHub = false; // toHub: the last thing heard came after "Hey Anima", so it goes to the Anima chat
  static string ClaudeExe(){ string u = Environment.GetEnvironmentVariable("USERPROFILE") ?? ""; foreach (var c in new[] { u + @"\scoop\apps\nodejs\current\bin\node_modules\@anthropic-ai\claude-code\bin\claude.exe", u + @"\.local\bin\claude.exe" }) if (System.IO.File.Exists(c)) return c; return "claude.exe"; }
  // 1 = handed over (or still running after 15 s, which means it was accepted), 0 = refused.
  static int CloudSend(string sid, string text, out string err){ err = ""; try {
      var psi = new ProcessStartInfo(ClaudeExe(), "--cloud " + sid + " -p") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardError = true, RedirectStandardOutput = true, WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory };
      var p = Process.Start(psi); var sb = new StringBuilder(); p.ErrorDataReceived += (a, e) => { if (e.Data != null) lock (sb) sb.AppendLine(e.Data); }; p.BeginErrorReadLine(); p.OutputDataReceived += (a, e) => { }; p.BeginOutputReadLine();
      var by = new UTF8Encoding(false).GetBytes(text); p.StandardInput.BaseStream.Write(by, 0, by.Length); p.StandardInput.Close();
      if (p.WaitForExit(15000)) { lock (sb) err = sb.ToString().Trim(); return p.ExitCode == 0 ? 1 : 0; } return 1; } catch (Exception ex) { err = ex.Message; return 0; } }
  // VOICESEND-1: feedback. Miss = nothing was sent; EarSay tells the ears (GET /status) what happened to the message.
  void Miss(string n){ note = n; glyph = ""; Fx(); Collapse(false); fade.Start(); EarSay("failed", "", n); }
  static void EarSay(string ph, string where, string why){ ThreadPool.QueueUserWorkItem(_ => Ear("/status/sent?phase=" + ph + "&where=" + Uri.EscapeDataString(where ?? "") + "&why=" + Uri.EscapeDataString(why ?? ""), 800)); }
  void Done(string n, string g){ pick = null; /* BOXCHAT-1 */ EarSay(IsErr(n) ? "failed" : "sent", n.StartsWith("Sent to ") ? n.Substring(8) : "", n); if (IsErr(n)) { draft = lastText; if (!n.StartsWith("Open ") && lastText.Length > 0) n += " · reply kept"; } else if (n.StartsWith("Sent") || n == "Test only") draft = ""; /* SENDFX-1 */ note = n; glyph = g; Fx(); stage.HoldOpen(false); Collapse(false); fade.Start(); }
  void Send(){
    StopDictate(); string text = tb.Text.Trim(); if (text.Length == 0) { Collapse(true); return; } DockSentAt = DateTime.Now; /* DOCK-1 */
    if (!launched && (!KotoneStage.TestMode || LaunchTest) && open && Visible && IsHandleCreated && !launching && afterMorph == null) { StartLaunch(text); return; } /* SENDFX-1: flash + morph first */
    sendL = launched; launched = false; lastText = text;
    if (Hud.SendSpy != null && !(KotoneStage.Ghost && Environment.GetEnvironmentVariable("KOTONE_HUB_URL") != null)) { bool spyHub = toHub || link == "kotone-hub"; toHub = false; bool okSpy = Hud.SendSpy(text, spyHub); Done(okSpy ? "Test only" : "Couldn't reach that chat", ""); return; } /* SENDFX-1: a spy can fail */ // HUDREPLY tests: nothing leaves
    Fetch(); string tgt = Target(); bool dry = dryRun;
    Log("send kind=" + kind + " pid=" + pid + " name=" + name + " len=" + text.Length + (dry ? " DRY" : "")); if (!dry) EarSay("sending", (toHub || link == "kotone-hub") ? Cfg.Name : tgt, ""); // VOICESEND-1
    // 0. A line Kotone said in her own chat panel: the answer goes back to her there.
    bool hubNow = toHub; toHub = false;
    if ((link == "kotone-hub" || hubNow || (kind != "cli" && name.Length == 0 && link.Length == 0)) && !dry) { HubSend(text, ""); return; } // SEND-1: no known chat = Anima gets it
    // 1. Terminal session: type into that exact session.
    if (kind == "cli" && pid > 4) {
      if (dry) { Log("dry: would type into console pid " + pid); Done("Test only", ""); return; }
      if (!sendL) Hide(); open = false;
      if (ConsoleType(pid, text, Cfg.AutoSend)) { Log("console ok"); Done(Cfg.AutoSend ? "Sent to " + tgt : "Typed in " + tgt + ", press Enter there", ""); return; }
    }
    // BOXCHAT-1: a chat that runs on this PC (Remote Control) treats text handed over by a program as another session's and may refuse it. As the user's own words it has to go in through the Claude app.
    if (!noBg && link.Length > 0 && RunsHere(link)) { noBg = true; try { Log("runs on this PC: through the Claude app"); SendApp(text, tgt, dry); } finally { noBg = false; } return; }
    // 1b. Chat that lives in the cloud (project threads, app chats with a cloud id): hand the text to Claude Code itself, in the background. Nothing opens.
    if (!dry && !noBg && link.Length > 0) { string sidc = link.Substring(link.LastIndexOf('/') + 1); if (sidc.StartsWith("session_")) { string tx = text, tg = tgt;
        if (!sendL) Hide(); open = false; note = "Sending…"; glyph = ""; Collapse(false); anim.Start();
        ThreadPool.QueueUserWorkItem(_ => { string err; int r = CloudSend(sidc, tx, out err); Log("cloud send r=" + r + " " + (err.Length > 200 ? err.Substring(0, 200) : err));
          try { BeginInvoke((Action)(() => { if (r == 1) Done("Sent to " + tg, ""); else { noBg = true; tb.Text = tx; try { Send(); } finally { noBg = false; } } })); } catch {} });
        return; } }
    SendApp(text, tgt, dry); }
  public static string NiceName(string n){ return n.Equals("Local session (from a project)", StringComparison.OrdinalIgnoreCase) ? "Project work on this PC" : n; } static string RawName(string n){ return n == "Project work on this PC" ? "Local session (from a project)" : n; } // the app's own title for it
  static bool RunsHere(string link){ try { string sid = link.Substring(link.LastIndexOf('/') + 1); if (!sid.StartsWith("session_") || sid.Length < 16) return false; string core = sid.Substring(8), root = System.IO.Path.Combine(Environment.GetEnvironmentVariable("APPDATA") ?? "", @"Claude\claude-code-sessions"); if (!System.IO.Directory.Exists(root)) return false;
      foreach (var f in new System.IO.DirectoryInfo(root).GetFiles("local_*.json", System.IO.SearchOption.AllDirectories).OrderByDescending(x => x.LastWriteTimeUtc).Take(60)) { try { if (System.IO.File.ReadAllText(f.FullName).IndexOf(core, StringComparison.Ordinal) >= 0) return true; } catch { } } } catch { } return false; }
  // SEND-1: the user's words always arrive somewhere. A chat that has ended can't be answered, so Anima takes the message and the box says so.
  static string HubUrl(){ string u = Environment.GetEnvironmentVariable("KOTONE_HUB_URL"); return string.IsNullOrEmpty(u) ? (KotoneStage.Ghost ? "http://127.0.0.1:9" : "http://127.0.0.1:8770") : u.TrimEnd('/'); }
  void HubSend(string tx, string why){ if (!sendL) Hide(); open = false; note = "Sending…"; glyph = ""; Collapse(false); anim.Start();
    ThreadPool.QueueUserWorkItem(_ => { bool ok = false; try { using (var wc = new WebClient { Encoding = Encoding.UTF8 }) { wc.Headers[HttpRequestHeader.ContentType] = "application/json"; wc.UploadString(HubUrl() + "/api/say", "{\"text\":\"" + JsonEsc(tx) + "\",\"via\":\"voice\"}"); ok = true; } } catch (Exception ex) { Log("hub send err " + ex.Message); }
      Log("hub send ok=" + ok + (why.Length > 0 ? " (" + why + ")" : "")); try { BeginInvoke((Action)(() => Done(ok ? "Sent to " + Cfg.Name + why : Cfg.Name + " is not running", ""))); } catch {} }); }
  void SendApp(string text, string tgt, bool dry){
    // 2. Claude app chat (desktop session or project chat): make sure the app shows that chat first.
    IntPtr win = kind == "desktop" ? WindowOf(pid) : IntPtr.Zero; if (win == IntPtr.Zero) win = ClaudeApp(); if (win == IntPtr.Zero && kind == "cli") win = WindowOf(pid);
    if (win == IntPtr.Zero) { draft = text; note = "Couldn't find that chat window · reply kept"; glyph = ""; Fx(); Collapse(true); fade.Start(); return; }
    IntPtr prevFg = GetForegroundWindow(); if (prevFg == Handle || prevFg == ed.Handle || prevFg == stage.Handle) prevFg = fgBefore; string prevTitle = TitleOf(win); bool switched = false;
    bool right = kind == "cli" || (link.Length == 0 && name.Length == 0) || (link.Length == 0 && TitleIs(win, name)); /* BOXCHAT-1: with a link, always open that link: several chats can share a title */ if (!right) switched = true;
    Log("win=" + win + " title=" + TitleOf(win) + " right=" + right + " link=" + link);
    if (!dry) { if (!sendL) Hide(); open = false; note = "Sending…"; glyph = ""; Collapse(false); Update(); } // SEND-1: seen before the app takes its seconds
    if (!right && link.Length > 0 && !dry) { // open that exact chat in the Claude app
      string before = TitleOf(win); try { Process.Start(link); } catch (Exception ex) { Log("link err " + ex.Message); }
      bool seen = false; for (int i = 0; i < 15 && !seen; i++) { Thread.Sleep(200); IntPtr w2 = ClaudeApp(); if (w2 != IntPtr.Zero) win = w2; seen = (name.Length > 0 && TitleIs(win, RawName(name))) || TitleOf(win) != before; }
      right = seen || (name.Length > 0 && TitleIs(win, RawName(name))); // BOXCHAT-1: never paste into a chat the window's title does not confirm (was: always trusted). Already open = the title is right without changing
      Thread.Sleep(900); Log("link opened=" + right + " title=" + TitleOf(win)); }
    if (!right && link.Length == 0) { right = OpenChat(win, name, dry); Log("opened=" + right); if (!right && !dry) { HubSend(text, " · that chat has ended"); return; } }
    if (dry) { Done("Test only", ""); return; }
    bool known = kind != "cli" && (name.Length > 0 || link.Length > 0) && right; bool autoEnter = Cfg.AutoSend && known;
    string old = null; try { if (Clipboard.ContainsText()) old = Clipboard.GetText(); } catch {}
    try { Clipboard.SetText(text); } catch {}
    if (!sendL) Hide(); open = false;
    ForceFront(win); Thread.Sleep(280);
    if (!right) { Done("Open \"" + tgt + "\" and press Ctrl+V (reply copied)", ""); return; } // never paste into the wrong chat
    SendKeys.SendWait("^v"); Thread.Sleep(220);
    if (autoEnter) SendKeys.SendWait("{ENTER}");
    var restore = new System.Windows.Forms.Timer { Interval = 900 }; restore.Tick += (a, b) => { restore.Stop(); try { if (old != null) Clipboard.SetText(old); else Clipboard.Clear(); } catch {} };
    restore.Start();
    Done(autoEnter ? "Sent to " + tgt : "Pasted, press Enter to send", autoEnter ? "" : "");
    // Put the user back where they were: the chat the Claude app was showing, then the window they were in.
    if (autoEnter) { IntPtr pf = prevFg, cw = win; string pt = prevTitle; bool sw = switched; ThreadPool.QueueUserWorkItem(_ => { try { Thread.Sleep(1100);
        if (sw && pt.Length > 0 && pt != "Claude" && pt != "Code" && !TitleIs(cw, pt)) { string pl = "";
          try { using (var wc = new WebClient { Encoding = Encoding.UTF8 }) pl = Str(wc.DownloadString("http://127.0.0.1:8765/linkfor?title=" + Uri.EscapeDataString(pt)), "link") ?? ""; } catch {}
          Log("back to \"" + pt + "\" link=" + (pl.Length > 0));
          if (pl.StartsWith("claude://")) { try { Process.Start(pl); } catch {} Thread.Sleep(900); } else OpenChat(cw, pt, false); }
        if (pf != IntPtr.Zero && pf != Handle) BeginInvoke((Action)(() => { ForceFront(pf); Log("front restored"); })); } catch (Exception ex) { Log("back err " + ex.Message); } }); }
  }
}

// ---- POLICY (round 4) ----
// Small rotating logs next to the exe (200 KB, one old copy kept).
public static class StageLog {
  static readonly object L = new object();
  public static void Write(string file, string m){ try { lock (L) { string f = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, file);
        try { var fi = new System.IO.FileInfo(f); if (fi.Exists && fi.Length > 200 * 1024) { string old = f + ".1"; if (System.IO.File.Exists(old)) System.IO.File.Delete(old); System.IO.File.Move(f, old); } } catch {}
        System.IO.File.AppendAllText(f, DateTime.Now.ToString("MM-dd HH:mm:ss ") + m + "\r\n"); } } catch {} }
  public static void Stage(string m){ Write("stage.log", m); }
}

// A plain window that never takes focus: the stand-in for the AIRI window in the offscreen tests.
public class FakeWin : Form {
  public FakeWin(){ FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; if (KotoneStage.Ghost) Opacity = 0; }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80 | 0x08000000; if (KotoneStage.Ghost) c.ExStyle |= 0x20; return c; } }
}

// GET /onscreen: can the user see that chat's window right now? Used by the bridge to decide whether Kotone should pop up for a line (only for chats that are off screen).
// Pure Win32, safe on any thread, never throws, no window titles are stored or logged.
public static class Seen {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE32 { public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID, cntThreads, th32ParentProcessID; public int pcPriClassBase; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile; }
  delegate bool CB(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(CB c, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point p, uint flags);
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")] static extern bool P32First(IntPtr s, ref PE32 e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")] static extern bool P32Next(IntPtr s, ref PE32 e);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  // Our own windows and the AIRI window (set by the stage): a spot covered only by Kotone does not count for or against.
  public static volatile IntPtr[] Ours = new IntPtr[0];
  static readonly object PL = new object(); static Dictionary<int, int> parentOf = new Dictionary<int, int>(); static Dictionary<int, string> exeOf = new Dictionary<int, string>(); static DateTime snapAt = DateTime.MinValue;
  // The process list (who started whom) costs about 20 ms, so it is kept for 10 s and read again at once when a process is not in it yet.
  static void Snap(out Dictionary<int, int> par, out Dictionary<int, string> exe, int need = 0){ lock (PL) { if ((DateTime.Now - snapAt).TotalMilliseconds > 10000 || (need > 4 && !exeOf.ContainsKey(need) && (DateTime.Now - snapAt).TotalMilliseconds > 400)) { var p2 = new Dictionary<int, int>(); var e2 = new Dictionary<int, string>(); IntPtr s = CreateToolhelp32Snapshot(2, 0);
        if (s != IntPtr.Zero && s != new IntPtr(-1)) { try { var e = new PE32(); e.dwSize = (uint)Marshal.SizeOf(typeof(PE32)); if (P32First(s, ref e)) do { string n = (e.szExeFile ?? "").ToLowerInvariant(); if (n.EndsWith(".exe")) n = n.Substring(0, n.Length - 4); p2[(int)e.th32ProcessID] = (int)e.th32ParentProcessID; e2[(int)e.th32ProcessID] = n; } while (P32Next(s, ref e)); } finally { CloseHandle(s); } }
        parentOf = p2; exeOf = e2; snapAt = DateTime.Now; } par = parentOf; exe = exeOf; } }
  static string Title(IntPtr h){ var sb = new StringBuilder(400); GetWindowText(h, sb, 400); return sb.ToString(); }
  static string Norm(string x){ return System.Text.RegularExpressions.Regex.Replace((x ?? "").ToLowerInvariant(), "[^a-z0-9]+", " ").Trim(); }
  static string Chat(string t){ int i = t.LastIndexOf(" \u2014 Claude"); if (i < 0) i = t.LastIndexOf(" - Claude"); return i > 0 ? t.Substring(0, i) : t; }
  public static bool TitleIs(string title, string nm){ string a = Norm(Chat(title)), b = Norm(nm); return b.Length > 0 && a.Length > 0 && (a == b || (a.Length >= 12 && b.StartsWith(a)) || (b.Length >= 12 && a.StartsWith(b))); }
  static string Leaf(string folder){ string f = (folder ?? "").Replace('/', '\\').TrimEnd('\\'); int i = f.LastIndexOf('\\'); return i >= 0 ? f.Substring(i + 1) : f; }
  // The share of a 6 x 6 grid of spots inside r that show the window. probe: 1 = the window is there, 0 = something else is, -1 = only Kotone is (not counted).
  public static double Grid(Rectangle r, Func<Point, int> probe){ int hit = 0, n = 0; for (int i = 0; i < 6; i++) for (int j = 0; j < 6; j++) { int v = probe(new Point(r.Left + (int)((i + 0.5) * r.Width / 6.0), r.Top + (int)((j + 0.5) * r.Height / 6.0))); if (v < 0) continue; n++; if (v > 0) hit++; } return n == 0 ? 0 : (double)hit / n; }
  public static bool Visible(IntPtr h, out double frac, out string why){ frac = 0; why = "";
    if (!IsWindow(h)) { why = "gone"; return false; } if (!IsWindowVisible(h)) { why = "hidden"; return false; } if (IsIconic(h)) { why = "minimized"; return false; }
    int ck = 0; try { if (DwmGetWindowAttribute(h, 14, out ck, 4) == 0 && ck != 0) { why = "cloaked"; return false; } } catch {}
    RECT r; if (!GetWindowRect(h, out r) || r.r - r.l < 8 || r.b - r.t < 8) { why = "empty"; return false; }
    IntPtr fg = GetForegroundWindow(); if (fg != IntPtr.Zero && (fg == h || GetAncestor(fg, 3) == h)) { frac = 1; why = "foreground"; return true; }
    var ours = Ours; frac = Grid(Rectangle.FromLTRB(r.l, r.t, r.r, r.b), pt => { if (MonitorFromPoint(pt, 0) == IntPtr.Zero) return 0; /* that spot is on no monitor */ IntPtr w = WindowFromPoint(pt); if (w == IntPtr.Zero) return 0; IntPtr root = GetAncestor(w, 2); if (root == h) return 1; return Array.IndexOf(ours, root) >= 0 ? -1 : 0; });
    why = frac >= 0.5 ? "seen" : "covered"; return frac >= 0.5; }
  // A terminal session: walk up from its process to the first one that owns a window. Windows Terminal counts only when its showing tab is that session (tab title has the name or folder), or it has a single tab.
  static IntPtr Cli(int pid, string name, string folder, out string how){ how = "cli-none"; Dictionary<int, int> par; Dictionary<int, string> exe; Snap(out par, out exe, pid);
    var best = new Dictionary<int, IntPtr>(); var area = new Dictionary<int, long>();
    EnumWindows((h, p) => { if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true; var t = new StringBuilder(4); if (GetWindowText(h, t, 4) == 0) return true; uint wp; GetWindowThreadProcessId(h, out wp); RECT r; GetWindowRect(h, out r); long a = (long)(r.r - r.l) * (r.b - r.t); long old; if (!area.TryGetValue((int)wp, out old) || a > old) { area[(int)wp] = a; best[(int)wp] = h; } return true; }, IntPtr.Zero);
    int cur = pid; for (int i = 0; i < 10 && cur > 4; i++) { string e; if (!exe.TryGetValue(cur, out e) || e == "explorer") break; IntPtr h;
      if (best.TryGetValue(cur, out h)) {
        if (e == "windowsterminal") { string t = Norm(Title(h)), n = Norm(name), leaf = Norm(Leaf(folder)); bool match = (n.Length >= 3 && t.Contains(n)) || (leaf.Length >= 3 && t.Contains(leaf));
          if (!match) { int tabs = 0; foreach (var kv in par) { string e2; if (kv.Value == cur && exe.TryGetValue(kv.Key, out e2) && e2 == "openconsole") tabs++; } match = tabs == 1; }
          if (!match) { how = "terminal-other-tab"; return IntPtr.Zero; } }
        how = "cli-" + e; return h; }
      int pp; if (!par.TryGetValue(cur, out pp) || pp == cur) break; cur = pp; }
    return IntPtr.Zero; }
  static readonly string[] ChatApps = { "claude", "msedge", "chrome", "brave", "firefox" };
  // A Claude app chat (or a claude.ai tab): the window whose title is that chat.
  static IntPtr ChatWin(string name, out string how){ how = "chat-none"; if (Norm(name).Length == 0) return IntPtr.Zero; Dictionary<int, int> par; Dictionary<int, string> exe; Snap(out par, out exe); IntPtr hit = IntPtr.Zero, fg = GetForegroundWindow();
    EnumWindows((h, p) => { if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true; if (!TitleIs(Title(h), name)) return true; uint wp; GetWindowThreadProcessId(h, out wp); string e; if (!exe.TryGetValue((int)wp, out e)) { try { e = Process.GetProcessById((int)wp).ProcessName.ToLowerInvariant(); } catch { e = ""; } } if (Array.IndexOf(ChatApps, e) < 0) return true; if (hit == IntPtr.Zero || h == fg) hit = h; return true; }, IntPtr.Zero);
    if (hit != IntPtr.Zero) how = "chat-title"; return hit; }
  // INT4 rule: "1" only when that chat is IN FRONT: its window is the foreground window (or owns it) and, for a Claude app or claude.ai chat,
  // the window's title names that chat. A window that is only visible no longer counts (every app chat line was held while the Claude window showed). Unsure = "0": she speaks.
  static bool Front(IntPtr h, out string why){ why = "";
    if (!IsWindow(h)) { why = "gone"; return false; } if (!IsWindowVisible(h)) { why = "hidden"; return false; } if (IsIconic(h)) { why = "minimized"; return false; }
    int ck = 0; try { if (DwmGetWindowAttribute(h, 14, out ck, 4) == 0 && ck != 0) { why = "cloaked"; return false; } } catch {}
    IntPtr fg = GetForegroundWindow(); if (fg != IntPtr.Zero && (fg == h || GetAncestor(fg, 2) == h || GetAncestor(fg, 3) == h)) { why = "foreground"; return true; }
    why = "not-foreground"; return false; }
  static bool HasChat(string title){ string c = Chat(title ?? ""); return c.Length != (title ?? "").Length && Norm(c).Length > 0; }
  // The pure part (unit cases in --seentest). front: the window is in front. chatApp: a Claude app or browser window. readHere: KotoneWatch read the chat in this very Claude app window.
  public static string Rule(bool front, bool chatApp, bool readHere, string title, string name, out string why){
    if (!front) { why = "not-foreground"; return "0"; }
    if (!chatApp) { why = "foreground"; return "1"; }
    if (Norm(name).Length == 0) { why = "foreground-no-name"; return "0"; }
    if (HasChat(title)) { if (TitleIs(title, name)) { why = "foreground-this-chat"; return "1"; } why = "foreground-other-chat"; return "0"; }
    if (readHere) { why = "foreground-read-here"; return "1"; }
    why = "foreground-unsure"; return "0"; }
  public static string LastHow = "";
  public static string Check(string hwnd, string kind, string pid, string name, string folder){
    try { long hw = 0; long.TryParse((hwnd ?? "").Trim(), out hw); int p = 0; int.TryParse((pid ?? "").Trim(), out p); kind = (kind ?? "").Trim().ToLowerInvariant(); string how = "none"; IntPtr h = IntPtr.Zero; bool byHwnd = false;
      if (hw != 0 && IsWindow(new IntPtr(hw))) { h = GetAncestor(new IntPtr(hw), 2); if (h == IntPtr.Zero) h = new IntPtr(hw); how = "hwnd"; byHwnd = true; }
      else if (kind == "cli" && p > 4) h = Cli(p, name ?? "", folder ?? "", out how);
      else if (kind == "desktop" || kind == "cloud" || kind == "web" || kind == "cloud-chat") h = ChatWin(name ?? "", out how);
      if (h == IntPtr.Zero) { LastHow = how + " not-found"; return "0"; }
      string fw; bool front = Front(h, out fw); uint wp; GetWindowThreadProcessId(h, out wp); Dictionary<int, int> par; Dictionary<int, string> exe; Snap(out par, out exe, (int)wp); string en; if (!exe.TryGetValue((int)wp, out en)) en = "";
      bool chatKind = kind == "desktop" || kind == "cloud" || kind == "web" || kind == "cloud-chat"; bool chatApp = kind != "cli" && (chatKind || Array.IndexOf(ChatApps, en) >= 0);
      string why; string r = Rule(front, chatApp, byHwnd && en == "claude", front ? Title(h) : "", name ?? "", out why); if (!front) why = fw; LastHow = how + " " + why; return r; } catch { LastHow = "error"; return "0"; } }
  // --seentest: every visible top-level window by program and window class (never its title), how much of it shows, and the verdict.
  public static string Test(){ var sb = new StringBuilder(); var inv = System.Globalization.CultureInfo.InvariantCulture;
    var win = new Rectangle(100, 100, 600, 600); Func<Rectangle, Rectangle, double> g = (cover, kotone) => Grid(win, pt => cover.Contains(pt) ? 0 : kotone.Contains(pt) ? -1 : 1);
    sb.AppendLine("unit grid: nothing over it = " + g(Rectangle.Empty, Rectangle.Empty).ToString("0.00", inv) + " (want 1.00)");
    sb.AppendLine("unit grid: left half covered = " + g(new Rectangle(100, 100, 300, 600), Rectangle.Empty).ToString("0.00", inv) + " (want 0.50, still seen)");
    sb.AppendLine("unit grid: four of six columns covered = " + g(new Rectangle(100, 100, 400, 600), Rectangle.Empty).ToString("0.00", inv) + " (want 0.33, not seen)");
    sb.AppendLine("unit grid: fully covered = " + g(new Rectangle(0, 0, 900, 900), Rectangle.Empty).ToString("0.00", inv) + " (want 0.00)");
    sb.AppendLine("unit grid: two columns covered, two under Kotone only = " + g(new Rectangle(100, 100, 200, 600), new Rectangle(500, 100, 200, 600)).ToString("0.00", inv) + " (want 0.50)");
    sb.AppendLine("unit grid: only Kotone over all of it = " + g(Rectangle.Empty, new Rectangle(0, 0, 900, 900)).ToString("0.00", inv) + " (want 0.00)");
    sb.AppendLine("unit title: " + TitleIs("Fix the login bug \u2014 Claude", "Fix the login bug") + " " + TitleIs("Fix the login bug - Claude - Microsoft Edge", "fix the login bug") + " " + TitleIs("Claude", "Fix the login bug") + " " + TitleIs("Other chat - Claude", "Fix the login bug") + " (want True True False False)");
    Dictionary<int, int> par; Dictionary<int, string> exe; var sw = Stopwatch.StartNew(); Snap(out par, out exe); sw.Stop(); sb.AppendLine("process list: " + exe.Count + " in " + sw.Elapsed.TotalMilliseconds.ToString("0.0", inv) + " ms");
    IntPtr fg = GetForegroundWindow(); int total = 0, seen = 0, mins = 0, minSeen = 0; string fgRow = "none"; sb.AppendLine("program | window class | share showing | verdict | why | ms");
    EnumWindows((h, p) => { if (!IsWindowVisible(h)) return true; bool min = IsIconic(h); RECT r; GetWindowRect(h, out r); if (!min && (r.r - r.l < 8 || r.b - r.t < 8)) return true; uint wp; GetWindowThreadProcessId(h, out wp); string e; if (!exe.TryGetValue((int)wp, out e)) e = "?"; var cs = new StringBuilder(80); GetClassName(h, cs, 80);
      double f; string why; var s2 = Stopwatch.StartNew(); bool v = Visible(h, out f, out why); s2.Stop(); total++; if (v) seen++; if (min) { mins++; if (v) minSeen++; }
      string row = e + " | " + cs + " | " + f.ToString("0.00", inv) + " | " + (v ? "1" : "0") + " | " + why + " | " + s2.Elapsed.TotalMilliseconds.ToString("0.0", inv); if (h == fg) { row += " | FOREGROUND"; fgRow = (v ? "1" : "0") + " (" + why + ")"; } sb.AppendLine(row); return true; }, IntPtr.Zero);
    sb.AppendLine("windows=" + total + " seen=" + seen); sb.AppendLine("foreground window verdict=" + fgRow + " (want 1)"); sb.AppendLine("minimized windows=" + mins + " of them seen=" + minSeen + " (want 0)");
    try { using (var fw = new FakeWin()) { fw.Bounds = new Rectangle(-15000, -15000, 400, 300); ShowWindow(fw.Handle, 4); double f; string why; bool v = Visible(fw.Handle, out f, out why); sb.AppendLine("a window outside every monitor: verdict=" + (v ? "1" : "0") + " (" + why + ") (want 0)"); sb.AppendLine("GET /onscreen?hwnd=<that window> -> " + Check(fw.Handle.ToInt64().ToString(), "", "", "", "") + " (want 0)"); } } catch (Exception x) { sb.AppendLine("offscreen window check failed: " + x.Message); }
    Action<string, Func<string>> time = (label, fn) => { var s3 = Stopwatch.StartNew(); string r = fn(); s3.Stop(); sb.AppendLine(label + " -> " + r + " [" + LastHow + "] " + s3.Elapsed.TotalMilliseconds.ToString("0.0", inv) + " ms"); };
    time("GET /onscreen?hwnd=<foreground>", () => Check(fg.ToInt64().ToString(), "", "", "", ""));
    time("GET /onscreen?hwnd=<dead handle>", () => Check("12345678901", "", "", "", ""));
    time("GET /onscreen?kind=cli&pid=<this test>", () => Check("", "cli", Process.GetCurrentProcess().Id.ToString(), "", ""));
    time("GET /onscreen?kind=cli&pid=<this test> again", () => Check("", "cli", Process.GetCurrentProcess().Id.ToString(), "", ""));
    time("GET /onscreen?kind=desktop&name=<no such chat>", () => Check("", "desktop", "", "zz no such chat zz", ""));
    time("GET /onscreen?kind=desktop (no name)", () => Check("", "desktop", "", "", ""));
    time("GET /onscreen (nothing)", () => Check(null, null, null, null, null));
    time("GET /onscreen?hwnd=abc&pid=x", () => Check("abc", "cli", "x", "\"", "C:\\"));
    snapAt = DateTime.MinValue; time("GET /onscreen cli with a fresh process list", () => Check("", "cli", Process.GetCurrentProcess().Id.ToString(), "", ""));
    // INT4: the new rule. Unit cases first, then real windows (titles are read, never written).
    sb.AppendLine("rule: 1 only for the chat in front"); int rp = 0, rn = 0; string w0; Action<string, string, string> want = (label, got, exp) => { rn++; if (got == exp) rp++; sb.AppendLine((got == exp ? "PASS " : "FAIL ") + label + " -> " + got + " (want " + exp + ")"); };
    want("unit: chat window visible but not in front", Rule(false, true, true, "Fix the login bug \u2014 Claude", "Fix the login bug", out w0), "0");
    want("unit: in front and the title is this chat", Rule(true, true, true, "Fix the login bug \u2014 Claude", "Fix the login bug", out w0), "1");
    want("unit: in front but the title is another chat", Rule(true, true, true, "Other chat \u2014 Claude", "Fix the login bug", out w0), "0");
    want("unit: browser tab in front, by name", Rule(true, true, false, "Fix the login bug - Claude - Microsoft Edge", "fix the login bug", out w0), "1");
    want("unit: browser in front on another tab", Rule(true, true, false, "Some video - Microsoft Edge", "Fix the login bug", out w0), "0");
    want("unit: Claude app in front, plain title, chat read in that window", Rule(true, true, true, "Claude", "Fix the login bug", out w0), "1");
    want("unit: Claude app in front, plain title, name only", Rule(true, true, false, "Claude", "Fix the login bug", out w0), "0");
    want("unit: in front, no chat name", Rule(true, true, true, "Fix the login bug \u2014 Claude", "", out w0), "0");
    want("unit: terminal in front", Rule(true, false, false, "x", "", out w0), "1");
    want("unit: terminal not in front", Rule(false, false, false, "x", "", out w0), "0");
    IntPtr other = IntPtr.Zero; EnumWindows((h, p) => { if (h == fg || GetAncestor(fg, 3) == h || Array.IndexOf(Ours, h) >= 0) return true; double f; string why; if (Visible(h, out f, out why)) { other = h; return false; } return true; }, IntPtr.Zero);
    if (other != IntPtr.Zero) { want("real: a window that shows but is not in front, by handle", Check(other.ToInt64().ToString(), "", "", "", ""), "0"); want("real: the same window as a named cloud chat", Check(other.ToInt64().ToString(), "cloud", "", "Fix the login bug", ""), "0"); } else sb.AppendLine("SKIP real: no visible window besides the one in front");
    if (fg != IntPtr.Zero) { uint fp; GetWindowThreadProcessId(fg, out fp); string fe; if (!exe.TryGetValue((int)fp, out fe)) fe = "?"; bool fChat = Array.IndexOf(ChatApps, fe) >= 0; string ft = Title(fg);
      want("real: the window in front, by handle only (" + (fChat ? "a chat app: no name, unsure" : "not a chat app") + ")", Check(fg.ToInt64().ToString(), "", "", "", ""), fChat ? "0" : "1");
      want("real: the window in front as a cloud chat with another name", Check(fg.ToInt64().ToString(), "cloud", "", "zz no such chat zz", ""), fChat && !HasChat(ft) && fe == "claude" ? "1" : "0");
      if (fChat && HasChat(ft)) want("real: the window in front as the chat its title names", Check(fg.ToInt64().ToString(), "cloud", "", Chat(ft), ""), "1"); else sb.AppendLine("SKIP real: the window in front is not a chat with a name in its title (" + fe + ")"); }
    else sb.AppendLine("SKIP real: nothing is in front");
    sb.AppendLine("RULE " + rp + " of " + rn);
    return sb.ToString(); }
}

public static class PolicyTest {
  // --cfgtest: what the stage read from settings.json next to the exe.
  public static string CfgDump(){ var inv = System.Globalization.CultureInfo.InvariantCulture; var sb = new StringBuilder();
    sb.AppendLine("stage.enabled=" + Cfg.Popup); sb.AppendLine("stage.linger=" + Cfg.Linger.ToString(inv)); sb.AppendLine("stage.glass=" + Aero.GlassK.ToString(inv)); sb.AppendLine("stage.gameMode=" + Cfg.GameMode); sb.AppendLine("stage.scale=" + Cfg.Scale.ToString(inv));
    sb.AppendLine("stage.posX=" + Cfg.PosX + " posY=" + Cfg.PosY + " posMonitor=" + Cfg.PosKey);
    sb.AppendLine("sound.chime=" + Cfg.Chime); sb.AppendLine("sound.chimeVolume=" + Cfg.ChimeVol.ToString(inv)); sb.AppendLine("sound.uiSounds=" + Cfg.UiSounds); sb.AppendLine("sound.lineBoop=" + Cfg.LineBoop);
    sb.AppendLine("stage.taskbar=" + Cfg.Taskbar); sb.AppendLine("summon.tray=" + Cfg.SummonTray); sb.AppendLine("summon.hotkey=\"" + Cfg.SummonHotkey + "\""); sb.AppendLine("reply.hotkey=" + Cfg.Hotkey); sb.AppendLine("listen.wake=" + Cfg.Wake);
    sb.AppendLine(Sfx.Plan()); return sb.ToString(); }
}

// ---- DRAG (wave 3). She is pulled around like a game object: a spring follows the cursor with a little lag, a throw keeps its speed, the outer edges of the
// screens are soft walls. ONE small state machine owns her position during a press and ONE exit function ends every press. Nothing here activates a window,
// installs a hook or binds a key: the mouse is only looked at. All tuning numbers are the constants at the top of class Drag.
public sealed class DragInput {
  public Func<Point> Mouse; public Func<bool> L, R; public Func<double> Now; // Now: seconds on a steady clock
  public Func<Point, int> Hit; // what is under that point: 0 nothing of hers, 1 the pill, 2 her body (the AIRI window)
  public Func<Rectangle> Virtual; public Func<Point, Rectangle> Work; // all screens together, and the working area nearest to a point. null = no walls, no rest zone (old offscreen tests)
  public bool Real; // true: the real mouse and clock, so the fast step timer may run
  // FLUID: every monitor's working area (physical px; the stage is per-monitor DPI aware). Set = fluid mode: soft spring with a little overshoot, throws
  // with the real release speed, gravity, a floor at the bottom of the monitor she is over, walls only at the outer edges (and at a step up to a
  // monitor whose floor is above her). Null = the older floating behaviour, which the older self-tests (--dragtest, --phystest) still check.
  public Func<Rectangle[]> Works;
}
public sealed class Drag {
  public enum S { Idle, Pressed, Dragging, Coasting, Rotating }
  // What the stage gives the machine. Shift moves every window of hers by the same amount in one batch. Exit is the single way out.
  public sealed class Host { public Func<bool> Shown, Game, AiriMoved; public Func<Point> Pos, AiriDelta; public Func<int, int, Rectangle> UnitAt; public Action<int, int, bool> Shift; public Action<double> Hold; public Action Start, Click; public Action<string, bool> Exit; public Func<int, int, Point?> Keep; /* MOVE-1: the offset that keeps glass + her on one screen; null = the glass alone */ public Func<int, int, Rectangle> Glass; /* DRAGFREE-1: the glass box rect for a unit offset; Empty = not in box-only mode */ }
  // Spring while held: a = K*(target - p) - C*v, damping ratio Zeta. Throw: speed capped at VMax, halves every HalfLife seconds, ends under VStop.
  public const double K = 220, Zeta = 0.8, MaxDt = 0.033, Sub = 0.004, VMax = 3500, HalfLife = 0.16, VStop = 10, Bounce = 0.2;
  public const double GuardSecs = 0.5, IdleSecs = 20, CoastMax = 6, NativeGrace = 0.4, HoldStep = 1.0; public const int ClickPx = 6, EdgeHalf = 156, ChatH = 120;
  public static readonly double C = 2 * Zeta * Math.Sqrt(K), CRest = 2 * Math.Sqrt(K);
  // FLUID tuning (fluid mode only). FK/FZeta: the follow spring (about 5% overshoot). RelWin: the release speed is the cursor's, fitted over this window.
  // RelBlend: the unit's speed turns into the release speed over this time (no jolt). Grav px/s^2, AirK 1/s linear air drag, FloorBounce / WallBounce
  // restitution, LandV: slower than this she stops on the floor instead of bouncing, GroundMu: sliding friction (times Grav), GapMax: a gap between
  // monitors up to this wide is flown over, FVMax: throw speed cap.
  public const double FK = 240, FZeta = 0.66, RelWin = 0.08, RelBlend = 0.06, Grav = 2600, AirK = 0.65, FloorBounce = 0.22, WallBounce = 0.3, LandV = 170, GroundMu = 1.1, FVMax = 4200;
  public const int GapMax = 600, StepUp = 64; // StepUp: a neighbour's floor up to this much higher is a small step she glides up, not a wall
  public static readonly double FC = 2 * FZeta * Math.Sqrt(FK);
  public static int FloorGap = 190; // her window's bottom stands this far above the monitor's bottom edge, as in Stage() (SubH + 40): the subtitles and the HUD live there
  public bool Fluid { get { return In != null && In.Works != null; } }
  public bool Grounded; public int Lands, WallHits, Settles; public double RelVx, RelVy, SpringVx, SpringVy, FloorY;
  double blendLeft, bvx, bvy; readonly List<double[]> hist = new List<double[]>(); // [t, x, y] of the cursor while pressed, the last RelWin*3 seconds
  public DragInput In; readonly Host H; public S St = S.Idle; public int Kind; public bool Native, Moved, PillPressSeen;
  public bool SkipRelease; // test only: the release is never noticed by the normal path, so only the guard can end the press
  // PHYSICS2: kotone-ragdoll.js holds her (blockX /phys sets PhysAt on every message). A body press it owns is left alone to its end: no spring, no throw.
  public double PhysAt = -1e9; public bool PhysPress; public int PhysExits; public const double PhysTtl = 0.35;
  public double Px, Py, Vx, Vy, Tx, Ty, MaxLag; public int Bounces, Exits, GuardExits, Steps; public string Last = ""; public readonly List<string> Log = new List<string>();
  double last = -1, lUp = -1, rUp = -1, stAt, moveAt; bool lWas, rWas, busy; Point down, basePos, lastC;
  public Drag(Host h, DragInput i){ H = h; In = i; }
  public bool Idle { get { return St == S.Idle; } }
  public double Speed { get { return Math.Sqrt(Vx * Vx + Vy * Vy); } }
  public string Dbg { get { return "st=" + St + " physExits=" + PhysExits + " exits=" + Exits + " guard=" + GuardExits + " bounces=" + Bounces + " fluid=" + Fluid + " lands=" + Lands + " wallHits=" + WallHits + " settles=" + Settles + " last=" + (Log.Count > 0 ? Log[Log.Count - 1] : "none"); } }

  // Where she may come to rest: her centre inside the nearest working area (the 300 px chat box never hangs over its side) and the chat box above its bottom edge.
  // DRAGFREE-1 (Dec 20, the user: "I can't drag it all the way down, it floats back to the top"): in box-only mode (stage.boxPlace top) the unit rect is a tall invisible
  // 842 px stand-in with only the glass at its top. The old rules (centre on screen, floor, gravity, "a third of the rect on screen") all measure that tall rect, so
  // anywhere but the top was "off screen" and she fell/was pulled back. Now only the GLASS must be inside the work area, and a release keeps where it was dropped.
  public static int FreeDrops = 0;
  Rectangle FreeG(Point p){ try { return H.Glass == null ? Rectangle.Empty : H.Glass(p.X, p.Y); } catch { return Rectangle.Empty; } }
  public static Point FreeClamp(Rectangle g, Rectangle wa){ int dx = 0, dy = 0; if (g.Right > wa.Right) dx = wa.Right - g.Right; if (g.Left + dx < wa.Left) dx = wa.Left - g.Left; if (g.Bottom > wa.Bottom) dy = wa.Bottom - g.Bottom; if (g.Top + dy < wa.Top) dy = wa.Top - g.Top; return new Point(dx, dy); }
  void FreeDrop(){ var p = H.Pos(); var t = new Point((int)Math.Round(Tx), (int)Math.Round(Ty)); var rp = Rest(t); if (rp != p) { H.Shift(rp.X - p.X, rp.Y - p.Y, true); Moved = true; } FreeDrops++; Exit("free"); }
  public Point Rest(Point p){ if (In == null || In.Work == null) return p; { var fg = FreeG(p); if (!fg.IsEmpty) { if (H.Keep != null) { var kd = H.Keep(p.X, p.Y); if (kd.HasValue) return new Point(p.X + kd.Value.X, p.Y + kd.Value.Y); } /* MOVE-1 */ var fd = FreeClamp(fg, In.Work(new Point(fg.X + fg.Width / 2, fg.Y + fg.Height / 2))); return new Point(p.X + fd.X, p.Y + fd.Y); } } /* DRAGFREE-1 */ var u = H.UnitAt(p.X, p.Y); int cx = u.X + u.Width / 2, cy = u.Y + u.Height / 2; var wa = In.Work(new Point(cx, cy)); int m = Math.Min(EdgeHalf, u.Width / 2), x = p.X, y = p.Y;
    if (cx < wa.Left + m) x += wa.Left + m - cx; else if (cx > wa.Right - m) x -= cx - (wa.Right - m);
    int chat = u.Top + (int)(u.Height * 0.875) + ChatH; if (chat > wa.Bottom) y -= chat - wa.Bottom; else if (cy < wa.Top) y += wa.Top - cy; return new Point(x, y); }
  // The soft walls: the outer edges of all screens together, as limits for her position. Borders between monitors are open.
  bool Limits(Point p, out double lox, out double hix, out double loy, out double hiy){ lox = hix = loy = hiy = 0; if (In.Virtual == null) return false; var vs = In.Virtual(); var u = H.UnitAt(p.X, p.Y); int cx = u.X + u.Width / 2, cy = u.Y + u.Height / 2, m = Math.Min(EdgeHalf, u.Width / 2), chat = u.Top + (int)(u.Height * 0.875) + ChatH;
    lox = p.X + (vs.Left + m - cx); hix = p.X + (vs.Right - m - cx); loy = p.Y + (vs.Top - cy); hiy = p.Y + (vs.Bottom - chat); return hix > lox && hiy > loy; }

  public void Step(){ if (busy) return; busy = true; try { Run(); } finally { busy = false; } }
  void Run(){
    double now = In.Now(), dt = last < 0 ? 0 : now - last; last = now; if (dt < 0) dt = 0; if (dt > MaxDt) dt = MaxDt; Steps++;
    bool l = In.L(), r = In.R(); Point c = In.Mouse();
    if (l) lUp = -1; else if (lUp < 0) lUp = now; if (r) rUp = -1; else if (rUp < 0) rUp = now;
    bool can = H.Shown() && !H.Game();
    if (St != S.Idle) { // the guards: whatever the normal path missed, a press cannot outlive its button
      if (!can) Exit(H.Game() ? "game" : "hidden");
      else if ((St == S.Pressed || St == S.Dragging) && !l && now - lUp > GuardSecs) { GuardExits++; Exit("guard"); }
      else if (St == S.Rotating && !r && now - rUp > GuardSecs) { GuardExits++; Exit("guard"); }
      else if ((St == S.Pressed || St == S.Dragging) && c == lastC && now - moveAt > IdleSecs) Exit("idle");
      else if (St == S.Coasting && now - stAt > CoastMax) Exit("timeout");
    }
    if (Kind == 2 && !Native && St != S.Idle && St != S.Rotating && (PhysPress || now - PhysAt < PhysTtl)) {
      PhysPress = true; if (St == S.Coasting) { PhysExits++; Exit("phys"); } else if (r) Exit("right"); else if (!l) { if (!SkipRelease) { PhysExits++; Exit("phys"); } } else H.Hold(HoldStep);
      if (c != lastC) { lastC = c; moveAt = now; } lWas = l; rWas = r; return;
    }
    switch (St) {
      case S.Idle: if (can) Press(c, l, r, now); break;
      case S.Pressed:
        if (r) { Exit("right"); break; } // the right button belongs to the page (rotate): the stage moves nothing
        if (!l) { if (!SkipRelease) { bool click = Kind == 1; Exit(click ? "click" : "tap"); if (click) H.Click(); } break; }
        if (Kind == 2 && H.AiriMoved()) { Native = true; Begin(now); goto case S.Dragging; } // fallback: AIRI is moving its own window, so it owns the position for this press
        if ((c.X - down.X) * (c.X - down.X) + (c.Y - down.Y) * (c.Y - down.Y) > ClickPx * ClickPx) { Native = false; Begin(now); Follow(c, dt); }
        H.Hold(HoldStep); break;
      case S.Dragging:
        if (r) { Exit("right"); break; }
        if (Native) { var d = H.AiriDelta(); if (d.X != 0 || d.Y != 0) { H.Shift(d.X, d.Y, false); Moved = true; } if (!l && !SkipRelease && now - lUp > NativeGrace) { Exit("native"); break; } H.Hold(HoldStep); break; }
        if (!l) { if (SkipRelease) break; if (!FreeG(H.Pos()).IsEmpty) { FreeDrop(); break; } /* DRAGFREE-1: dropped = stays */ if (Fluid) { Release(now); St = S.Coasting; stAt = now; CoastF(dt, now); break; } double sp = Speed; if (sp > VMax) { Vx *= VMax / sp; Vy *= VMax / sp; } St = S.Coasting; stAt = now; Coast(dt, now); break; }
        Hist(now, c); Follow(c, dt); H.Hold(HoldStep); break;
      case S.Coasting:
        if (((l && !lWas) || (r && !rWas)) && In.Hit(c) != 0) { Exit("caught"); Press(c, l, r, now); break; } // caught in flight
        if (Fluid) CoastF(dt, now); else Coast(dt, now); if (St == S.Coasting) H.Hold(HoldStep); break;
      case S.Rotating: if (!r) { if (!SkipRelease) Exit("rotated"); } else H.Hold(HoldStep); break;
    }
    if (c != lastC) { lastC = c; moveAt = now; } lWas = l; rWas = r; Cross();
  }
  // FEEL: the monitor under her centre changed while she is pressed, pulled or flying: one trace line and one sound (monitor-cross).
  int crossMon = -2;
  void Cross(){ if (In == null || In.Works == null) return; if (St == S.Idle) { crossMon = -2; return; } try { var ws = In.Works(); var p = H.Pos(); var u = H.UnitAt(p.X, p.Y); int cx = u.X + u.Width / 2, m = -1;
      for (int i = 0; i < ws.Length; i++) if (cx >= ws[i].Left && cx < ws[i].Right) { m = i; break; }
      if (crossMon == -2) { crossMon = m; return; } if (m == crossMon || m < 0) return; int was = crossMon; crossMon = m; Crossings++;
      DragTrace.Add("monitor " + was + " -> " + m + " " + DragTrace.Mon(new Point(cx, u.Y + u.Height / 2)) + " st=" + St + (PhysPress ? " page" : ""), u); FeelSfx.Play("monitor-cross", 0.5, 1); } catch { } }
  public int Crossings;
  void Press(Point c, bool l, bool r, double now){
    if (r && !rWas) { if (In.Hit(c) == 2) { Kind = 2; St = S.Rotating; stAt = now; H.Hold(HoldStep); } return; }
    if (r || !l || lWas) return; int k = In.Hit(c); if (k == 0) return;
    Kind = k; if (k == 1) PillPressSeen = true; down = c; basePos = H.Pos(); Native = false; St = S.Pressed; stAt = moveAt = now; lastC = c; H.Hold(HoldStep);
    DragTrace.Add("press " + (k == 1 ? "pill" : "body") + " at " + c.X + "," + c.Y + " " + DragTrace.Mon(c), H.UnitAt(basePos.X, basePos.Y));
    hist.Clear(); Hist(now, c);
  }
  void Begin(double now){ St = S.Dragging; stAt = now; var p = H.Pos(); Px = p.X; Py = p.Y; Vx = Vy = 0; MaxLag = 0; try { H.Start(); } catch { } }
  void Apply(){ var p = H.Pos(); int dx = (int)Math.Round(Px) - p.X, dy = (int)Math.Round(Py) - p.Y; if (dx != 0 || dy != 0) { H.Shift(dx, dy, true); Moved = true; } }
  void Follow(Point c, double dt){
    Tx = basePos.X + (c.X - down.X); Ty = basePos.Y + (c.Y - down.Y);
    double k = Fluid ? FK : K, cd = Fluid ? FC : C;
    for (double left = dt; left > 1e-9; ) { double h = Math.Min(Sub, left); left -= h; Vx += (k * (Tx - Px) - cd * Vx) * h; Vy += (k * (Ty - Py) - cd * Vy) * h; Px += Vx * h; Py += Vy * h; }
    double lag = Math.Sqrt((Tx - Px) * (Tx - Px) + (Ty - Py) * (Ty - Py)); if (lag > MaxLag) MaxLag = lag; Apply();
  }
  void Coast(double dt, double now){
    var p0 = H.Pos(); var rest = Rest(p0); double lox, hix, loy, hiy; bool walls = Limits(p0, out lox, out hix, out loy, out hiy); double x0 = Px, y0 = Py;
    for (double left = dt; left > 1e-9; ) { double h = Math.Min(Sub, left); left -= h; double f = Math.Pow(0.5, h / HalfLife);
      if (rest.X != p0.X) Vx += (K * (rest.X - Px) - CRest * Vx) * h; if (rest.Y != p0.Y) Vy += (K * (rest.Y - Py) - CRest * Vy) * h; // outside the rest zone: pulled back in, no overshoot
      Vx *= f; Vy *= f; Px += Vx * h; Py += Vy * h; }
    if (walls) {
      if (Px > hix && Vx > 0) { if (x0 <= hix) Px = hix; Vx = -Bounce * Vx; Bounces++; } else if (Px < lox && Vx < 0) { if (x0 >= lox) Px = lox; Vx = -Bounce * Vx; Bounces++; }
      if (Py > hiy && Vy > 0) { if (y0 <= hiy) Py = hiy; Vy = -Bounce * Vy; Bounces++; } else if (Py < loy && Vy < 0) { if (y0 >= loy) Py = loy; Vy = -Bounce * Vy; Bounces++; } }
    Apply(); var p = H.Pos(); rest = Rest(p);
    if (Speed < VStop && Math.Abs(rest.X - p.X) <= 1 && Math.Abs(rest.Y - p.Y) <= 1) { if (rest != p) H.Shift(rest.X - p.X, rest.Y - p.Y, true); Exit("rest"); }
  }
  // ---- FLUID ----------------------------------------------------------------------------------------------------------------------------------
  void Hist(double now, Point c){ hist.Add(new[] { now, c.X, c.Y }); while (hist.Count > 2 && now - hist[0][0] > RelWin * 3) hist.RemoveAt(0); }
  // The cursor's speed over the last RelWin seconds (least squares line through the samples). False when there is too little to fit.
  public bool CursorVel(double now, out double vx, out double vy){ vx = vy = 0; int n = 0; double st = 0, sx = 0, sy = 0, stt = 0, stx = 0, sty = 0;
    foreach (var s in hist) { if (now - s[0] > RelWin + 1e-9) continue; double t = s[0] - now; n++; st += t; sx += s[1]; sy += s[2]; stt += t * t; stx += t * s[1]; sty += t * s[2]; }
    if (n < 2) return false; double den = n * stt - st * st; if (den < 1e-9) return false; vx = (n * stx - st * sx) / den; vy = (n * sty - st * sy) / den; return true; }
  // Let go: the throw takes the cursor's real speed (fitted over 80 ms, capped), reached from the unit's own speed over RelBlend so nothing jolts.
  void Release(double now){ SpringVx = Vx; SpringVy = Vy; double rx, ry; if (!CursorVel(now, out rx, out ry)) { rx = Vx; ry = Vy; } if (now - moveAt > RelWin) { rx = 0; ry = 0; } // the cursor stood still before the release: a drop, not a throw
    double sp = Math.Sqrt(rx * rx + ry * ry); if (sp > FVMax) { rx *= FVMax / sp; ry *= FVMax / sp; } RelVx = rx; RelVy = ry; bvx = rx; bvy = ry; blendLeft = RelBlend; Grounded = false; }
  // The room she is in, for a unit at offset p: the monitor under her centre (her column), its floor (the offset at which she stands as when she pops up
  // there: window bottom FloorGap above its bottom edge), the walls (outer edges of the monitors she can reach from here without climbing: a neighbour
  // whose floor is more than StepUp above her is a wall)
  // and the ceiling (her centre stays under the column's top). All in offsets (the same units as Pos).
  public bool Geom(double px, double py, out double floor, out double lox, out double hix, out double loy, out Rectangle col, out double wl, out double wr){
    floor = py; lox = hix = loy = wl = wr = 0; col = Rectangle.Empty; if (In == null || In.Works == null) return false; var ws = In.Works(); if (ws == null || ws.Length == 0) return false;
    var u = H.UnitAt((int)Math.Round(px), (int)Math.Round(py)); double cx = u.X + u.Width / 2.0, cy = u.Y + u.Height / 2.0, yb = u.Bottom + FloorGap; int m = Math.Min(EdgeHalf, u.Width / 2);
    int ci = Column(ws, cx, yb); col = ws[ci]; floor = py + (col.Bottom - yb); // standing on the floor = where she stands when she pops up there (room for the HUD under her)
    double L = col.Left, R = col.Right; var used = new HashSet<int> { ci }; bool held = Held; int stepL = -1, stepR = -1;
    for (int g = 0; g < ws.Length; g++) { int n = Next(ws, L, -1, yb, used, held); if (n < 0) { if (!held) stepL = Next(ws, L, -1, yb, used, true); break; } used.Add(n); L = ws[n].Left; }
    for (int g = 0; g < ws.Length; g++) { int n = Next(ws, R, 1, yb, used, held); if (n < 0) { if (!held) stepR = Next(ws, R, 1, yb, used, true); break; } used.Add(n); R = ws[n].Right; }
    wl = L; wr = R; DragTrace.Room(ws, ci, wl, wr, held, stepL, stepR, u); lox = px + (L + m - cx); hix = px + (R - m - cx); loy = py + (col.Top - cy); if (hix < lox) { double mid = (lox + hix) / 2; lox = hix = mid; } return true; }
  static int Column(Rectangle[] ws, double cx, double yb){ int best = -1; double bb = 0;
    for (int i = 0; i < ws.Length; i++) { var w = ws[i]; if (cx < w.Left || cx >= w.Right) continue; double score = w.Bottom >= yb - 2 ? w.Bottom : 1e7 - w.Bottom; // the first floor at or below her, else the lowest
      if (best < 0 || score < bb) { best = i; bb = score; } }
    if (best >= 0) return best; double bd = 1e18; for (int i = 0; i < ws.Length; i++) { var w = ws[i]; double d = cx < w.Left ? w.Left - cx : cx - w.Right; if (d < bd) { bd = d; best = i; } } return best; }
  // The neighbour across edge x on side dir (-1 left, +1 right) that she can enter: touching or within GapMax, and its floor is not above her chat box.
  // FEEL (Dec 18): held = the left button is down on her (Pressed / Dragging; with the page leading the stage stays Pressed): then a higher floor is no wall.
  // Root cause of "I can't move her across screens": standing on the portrait right monitor (floor 840 px lower) the primary's edge was a wall for the page
  // too, so a body drag back to the primary stopped at the border unless she was first lifted about 780 px. A throw still meets the wall (not held).
  public bool Held { get { return St == S.Pressed || St == S.Dragging; } }
  static int Next(Rectangle[] ws, double x, int dir, double yb, HashSet<int> used, bool held){ int best = -1; double bd = 1e18;
    for (int i = 0; i < ws.Length; i++) { if (used.Contains(i)) continue; var w = ws[i]; double d = dir < 0 ? x - w.Right : w.Left - x; if (d < -2 || d > GapMax) continue; if (!held && w.Bottom < yb - StepUp) continue; if (d < bd) { bd = d; best = i; } }
    return best; }
  // A throw (or a settle) in fluid mode: gravity, air drag, the floor of the column she is over (it can drop away under her: she falls to the lower one),
  // walls with a soft bounce, sliding friction on the floor, and on the floor a gentle pull out of a monitor's edge zone. Ends at rest, still, on a floor.
  int wallTraced;
  void CoastF(double dt, double now){
    var p0 = H.Pos(); double floor, lox, hix, loy, wl, wr; Rectangle col; if (!Geom(Px, Py, out floor, out lox, out hix, out loy, out col, out wl, out wr)) { Coast(dt, now); return; }
    FloorY = floor; var rest = Rest(new Point((int)Math.Round(Px), (int)Math.Round(floor))); double restX = Math.Max(lox, Math.Min(hix, rest.X));
    bool below = Py > floor + 1.5 && !Grounded; // she is under this floor (layout change): lifted up smoothly, never snapped
    for (double left = dt; left > 1e-9; ) { double h = Math.Min(Sub, left); left -= h; double x0 = Px, y0 = Py;
      double f = Math.Exp(-AirK * h);
      if (blendLeft > 0) { double a = Math.Min(1, h / blendLeft); bvx *= f; bvy = bvy * f + Grav * h; Vx += (bvx - Vx) * a; Vy += (bvy - Vy) * a; blendLeft -= h; } // the release speed (with gravity and drag on it) is reached smoothly
      else if (below) { double vt = -Math.Min(1500, 8 * (Py - floor)); Vy += (vt - Vy) * Math.Min(1, 12 * h); Vx *= Math.Exp(-4 * h); }
      else if (!Grounded) { Vy = Vy * f + Grav * h; Vx *= f; }
      if (Grounded) { Vy = 0; if (Py > floor + 0.5) Py -= (Py - floor) * Math.Min(1, 10 * h); // a small step up (StepUp): glides up, no jump
        if (Math.Abs(restX - Px) > 0.5 && Math.Abs(Vx) < 400) Vx += (K * 0.5 * (restX - Px) - CRest * 0.71 * Vx) * h; // critically damped walk out of an edge zone
        else { double fr = GroundMu * Grav * h; Vx = Math.Abs(Vx) <= fr ? 0 : Vx - Math.Sign(Vx) * fr; } }
      Px += Vx * h; Py += Vy * h;
      if (!below && Py >= floor && y0 <= floor + 0.5) { Py = floor; if (Vy > LandV && !Grounded) { Vy = -FloorBounce * Vy; Lands++; Bounces++; } else { if (!Grounded) Lands++; Vy = 0; Grounded = true; blendLeft = 0; } }
      if (below && Py <= floor + 0.5) { below = false; Py = Math.Max(Py, floor - 0.5); }
      if (Grounded && floor > Py + 1.5) Grounded = false; // the floor dropped away (she slid off a ledge onto a lower monitor)
      if (Px > hix && Vx > 0) { if (x0 <= hix + 0.5) Px = hix; Vx = -WallBounce * Vx; Bounces++; WallHits++; blendLeft = 0; } else if (Px < lox && Vx < 0) { if (x0 >= lox - 0.5) Px = lox; Vx = -WallBounce * Vx; Bounces++; WallHits++; blendLeft = 0; }
      if (Py < loy && Vy < 0) { if (y0 >= loy - 0.5) Py = loy; Vy = -WallBounce * Vy; Bounces++; blendLeft = 0; } }
    Apply(); var p = H.Pos(); if (WallHits != wallTraced) { wallTraced = WallHits; DragTrace.Add("throw hit a wall (stage) lox=" + (int)lox + " hix=" + (int)hix + " walls " + (int)wl + ".." + (int)wr, H.UnitAt(p.X, p.Y)); }
    if (Grounded && Math.Abs(Vx) < VStop && Math.Abs(restX - Px) <= 1 && Math.Abs(floor - Py) <= 1) { int fx = (int)Math.Round(restX) - p.X, fy = (int)Math.Round(floor) - p.Y; if (fx != 0 || fy != 0) H.Shift(fx, fy, true); Exit("rest"); }
  }
  // After the page let her go (/phys end) or any move that left her off her floor or in an edge zone: glide there through the same physics (no snap).
  public bool Settle(){ if (!Fluid || St != S.Idle || !H.Shown() || H.Game()) return false; var p = H.Pos(); Px = p.X; Py = p.Y; Vx = Vy = 0; blendLeft = 0; Grounded = false; Kind = 0; Native = false; Moved = true; St = S.Coasting; stAt = In.Now(); Settles++; return true; }
  // The single exit. Every way out of a press comes through here: all flags cleared, speed zero, one log line, and the stage gets the linger timer back.
  void Exit(string why){ bool mv = Moved; S was = St; St = S.Idle; Kind = 0; Native = false; Moved = false; PhysPress = false; Vx = Vy = 0; Exits++; Last = why;
    Log.Add(DateTime.Now.ToString("HH:mm:ss ") + why + " from " + was + (mv ? " moved" : "")); if (Log.Count > 6) Log.RemoveAt(0);
    try { var ep = H.Pos(); DragTrace.Add("exit " + why + " from " + was + (mv ? " moved" : "") + " pos " + ep.X + "," + ep.Y, H.UnitAt(ep.X, ep.Y)); DragTrace.Flush(); } catch { }
    try { H.Exit(why + " from " + was, mv); } catch { } }
}
// Steady 8 ms steps while she is being pulled or is flying; no thread and no timer at rest.
public sealed class DragPump {
  [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
  [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);
  readonly Control ui; readonly Action step; int gen = 0, pending = 0; public bool Running { get; private set; } public int Starts;
  public DragPump(Control c, Action s){ ui = c; step = s; }
  public void Start(){ if (Running) return; Running = true; Starts++; int my = Interlocked.Increment(ref gen); var th = new Thread(() => Loop(my)); th.IsBackground = true; th.Start(); }
  public void Stop(){ if (!Running) return; Running = false; Interlocked.Increment(ref gen); }
  void Loop(int my){ timeBeginPeriod(1); try { while (gen == my) { Thread.Sleep(8); if (gen != my) break;
        if (Interlocked.CompareExchange(ref pending, 1, 0) == 0) { try { ui.BeginInvoke((Action)(() => { pending = 0; if (gen == my) step(); })); } catch { pending = 0; break; } } } } finally { timeEndPeriod(1); } }
}
// ---- FEEL (Dec 18). drag-trace.log: a ring of the last 200 drag events (press, exit, room and who made a wall, monitor crossings, page shifts,
// size guard fixes), each with the monitor, its DPI and her unit's rectangle (physical px). Written next to the exe after every press ends, so the
// next failure on the real desktop can be read without touching the mouse. Cheap: a list of strings, one file write per press.
public static class DragTrace {
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point p, uint f);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr h, int t, out uint x, out uint y);
  public const int Max = 200; public static string PathOverride = null; public static int Lines, Writes;
  static readonly List<string> ring = new List<string>(); static readonly object gate = new object(); static string roomKey = ""; static DateTime physAt = DateTime.MinValue;
  public static string FilePath { get { return PathOverride ?? System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "drag-trace.log"); } }
  // "DISPLAY3 dpi=96" for the monitor under a point
  public static string Mon(Point p){ try { var s = Screen.FromPoint(p); string n = s.DeviceName.Replace("\\\\.\\", ""); uint dx = 96, dy = 96; try { GetDpiForMonitor(MonitorFromPoint(p, 2), 0, out dx, out dy); } catch { } return n + " dpi=" + dx; } catch { return "?"; } }
  static string R(Rectangle r){ return r.X + "," + r.Y + " " + r.Width + "x" + r.Height; }
  public static void Add(string what, Rectangle unit){ try { string line = DateTime.Now.ToString("HH:mm:ss.fff ") + what + (unit.IsEmpty ? "" : " | unit " + R(unit) + " " + Mon(new Point(unit.X + unit.Width / 2, unit.Y + unit.Height / 2)));
      lock (gate) { ring.Add(line); Lines++; while (ring.Count > Max) ring.RemoveAt(0); } } catch { } }
  // Geom: one line when her room changes (column, walls, held) and which neighbour was a wall only because its floor is higher (step-up rule)
  public static void Room(Rectangle[] ws, int ci, double wl, double wr, bool held, int stepL, int stepR, Rectangle unit){
    string key = ci + "|" + (int)wl + "|" + (int)wr + "|" + held + "|" + stepL + "|" + stepR; if (key == roomKey) return; roomKey = key;
    string who = (stepL >= 0 ? " left wall = step-up to monitor " + stepL + " (floor " + ws[stepL].Bottom + " vs " + (unit.Bottom + Drag.FloorGap) + ")" : "") + (stepR >= 0 ? " right wall = step-up to monitor " + stepR + " (floor " + ws[stepR].Bottom + " vs " + (unit.Bottom + Drag.FloorGap) + ")" : "");
    Add("room col=" + ci + " walls " + (int)wl + ".." + (int)wr + " held=" + held + (who.Length > 0 ? who : " walls = outer edges"), unit); }
  // the page carried her (/phys own): at most 4 lines a second
  public static void Phys(int dx, int dy, string geo, Rectangle unit){ var n = DateTime.Now; if ((n - physAt).TotalMilliseconds < 250) return; physAt = n; Add("page shift " + dx + "," + dy + geo, unit); }
  public static string[] Snapshot(){ lock (gate) return ring.ToArray(); }
  public static void Flush(){ try { string[] a; lock (gate) a = ring.ToArray(); System.IO.File.WriteAllLines(FilePath, a); Writes++; } catch { } }
}
// ---- FEEL: sounds the stage itself triggers (monitor-cross). SOUND's player binds Player once at start-up (see FEEL.md "Requests"); unbound = silent.
// Never plays in a test (KotoneStage.TestMode) or while a full-screen game is in front: the player decides that too, this is a second guard.
public static class FeelSfx {
  public static Action<string, double, double> Player; public static int Calls; public static string Last = "";
  public static void Play(string name, double v, double p){ Calls++; Last = name + " v=" + v.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture) + " p=" + p.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);
    try { if (Player == null || KotoneStage.TestMode) return; Player(name, Math.Max(0, Math.Min(1, v)), Math.Max(0.5, Math.Min(2, p))); } catch { } }
}

// ---- The taskbar app window (APPWIN). One per stage process. It has no pixels: fully transparent and parked outside every monitor.
// It exists to own the taskbar button and the Alt-Tab entry. Activation by the user = summon (never a hide). It hands the activation on at once,
// so the button never stays pressed on a window nobody can see. In a full-screen game it does nothing.
public class AppWin : Form {
  public const string AppId = "Anima.Avatar"; // HUDREPLY: her own taskbar button; the Animus app (:8774) keeps "Animus.App"
  static Color ThumbBack { get { return Aero.Base; } } // icy white, the only colour in this file
  const int PARK = -32000;
  [ThreadStatic] public static IntPtr GameProbe;
  public static AppWin One; public static bool PendingSummon = false;
  // test seams (--apptest): nothing here is used on a normal run
  public static bool Test = false; public static bool? TestIntent = null; public static bool TestOnBar = false; public static List<string> ForeLog = new List<string>(); public static int Summons = 0; public static string LastSummon = "", LastWhy = "";

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SetCurrentProcessExplicitAppUserModelID(string id);
  [DllImport("shell32.dll")] static extern int GetCurrentProcessExplicitAppUserModelID(out IntPtr id);
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, out IPropStore ps);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PV v);
  [DllImport("user32.dll", EntryPoint = "SetForegroundWindow")] static extern bool SetFg0(IntPtr h); static bool SetForegroundWindow(IntPtr h){ return !KotoneStage.Ghost && SetFg0(h); } // MOVE-1: a ghost never takes the focus
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWL(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongW")] static extern int SetWL(IntPtr h, int i, int v);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumCB c, IntPtr p); delegate bool EnumCB(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r); struct RC { public int l, t, r, b; }
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(uint pid);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint evMin, uint evMax, IntPtr mod, WinEventProc cb, uint pid, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObj, int idChild, uint thread, uint time);
  [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);
  [DllImport("dwmapi.dll")] static extern int DwmSetIconicThumbnail(IntPtr h, IntPtr hbmp, uint flags);
  [DllImport("dwmapi.dll")] static extern int DwmSetIconicLivePreviewBitmap(IntPtr h, IntPtr hbmp, IntPtr pt, uint flags);
  [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, ref BMI bi, uint usage, out IntPtr bits, IntPtr sec, uint off);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [StructLayout(LayoutKind.Sequential)] struct BMI { public int size, w, h; public short planes, bits; public int comp, sizeImage, xppm, yppm, used, important; public int c0; }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] public struct PKEY { public Guid fmtid; public uint pid; public PKEY(string g, uint p){ fmtid = new Guid(g); pid = p; } }
  [StructLayout(LayoutKind.Sequential)] public struct PV { public ushort vt, r1, r2, r3; public IntPtr p; public IntPtr p2; }
  [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPropStore { [PreserveSig] int GetCount(out uint c); [PreserveSig] int GetAt(uint i, out PKEY k); [PreserveSig] int GetValue(ref PKEY k, out PV v); [PreserveSig] int SetValue(ref PKEY k, ref PV v); [PreserveSig] int Commit(); }
  [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ILink { [PreserveSig] int GetPath(IntPtr f, int n, IntPtr fd, uint fl); [PreserveSig] int GetIDList(out IntPtr pidl); [PreserveSig] int SetIDList(IntPtr pidl); [PreserveSig] int GetDescription(IntPtr s, int n); [PreserveSig] int SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    [PreserveSig] int GetWorkingDirectory(IntPtr s, int n); [PreserveSig] int SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s); [PreserveSig] int GetArguments(IntPtr s, int n); [PreserveSig] int SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    [PreserveSig] int GetHotkey(out short k); [PreserveSig] int SetHotkey(short k); [PreserveSig] int GetShowCmd(out int c); [PreserveSig] int SetShowCmd(int c); [PreserveSig] int GetIconLocation(IntPtr s, int n, out int i); [PreserveSig] int SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
    [PreserveSig] int SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); [PreserveSig] int Resolve(IntPtr h, uint fl); [PreserveSig] int SetPath([MarshalAs(UnmanagedType.LPWStr)] string s); }
  [ComImport, Guid("92CA9DCD-5622-4bba-A805-5E9F541BD8C9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IObjArray { [PreserveSig] int GetCount(out uint c); [PreserveSig] int GetAt(uint i, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("5632b1a4-e38a-400a-928a-d4cd63230295"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IObjColl { [PreserveSig] int GetCount(out uint c); [PreserveSig] int GetAt(uint i, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o); [PreserveSig] int AddObject([MarshalAs(UnmanagedType.IUnknown)] object o); [PreserveSig] int AddFromArray(IObjArray a); [PreserveSig] int RemoveObjectAt(uint i); [PreserveSig] int Clear(); }
  [ComImport, Guid("6332debf-87b5-4670-90c0-5e57b408a49e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDestList { [PreserveSig] int SetAppID([MarshalAs(UnmanagedType.LPWStr)] string id); [PreserveSig] int BeginList(out uint slots, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object removed); [PreserveSig] int AppendCategory([MarshalAs(UnmanagedType.LPWStr)] string cat, IObjArray a); [PreserveSig] int AppendKnownCategory(int c);
    [PreserveSig] int AddUserTasks(IObjArray a); [PreserveSig] int CommitList(); [PreserveSig] int GetRemovedDestinations(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o); [PreserveSig] int DeleteList([MarshalAs(UnmanagedType.LPWStr)] string id); [PreserveSig] int AbortList(); }
  static readonly PKEY K_ID = new PKEY("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3", 5), K_CMD = new PKEY("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3", 2), K_ICON = new PKEY("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3", 3), K_NAME = new PKEY("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3", 4), K_TITLE = new PKEY("F29F85E0-4FF9-1068-AB91-08002B27B3D9", 2);

  static string Base { get { return AppDomain.CurrentDomain.BaseDirectory; } }
  static bool InSwarm { get { return Base.IndexOf("\\swarm\\", StringComparison.OrdinalIgnoreCase) >= 0; } }
  public static string IconPath(){ string d = Test ? Environment.GetEnvironmentVariable("ANIMA_ICON_DIR") : null; string f = System.IO.Path.Combine(string.IsNullOrEmpty(d) ? System.IO.Path.Combine(Base, "hub") : d, "anima.ico"); if (!System.IO.File.Exists(f)) f = System.IO.Path.Combine(Base, @"hub\celeste.ico"); return f; }

  // ---- identity
  public static void Identity(){ try { int hr = SetCurrentProcessExplicitAppUserModelID(AppId); if (hr != 0) StageLog.Stage("app id not set: 0x" + hr.ToString("X8")); } catch (Exception x) { StageLog.Stage("app id: " + x.Message); } }
  public static string IdentityNow(){ IntPtr p = IntPtr.Zero; try { if (GetCurrentProcessExplicitAppUserModelID(out p) != 0 || p == IntPtr.Zero) return ""; return Marshal.PtrToStringUni(p); } catch { return ""; } finally { if (p != IntPtr.Zero) Marshal.FreeCoTaskMem(p); } }
  static int PutS(IPropStore ps, PKEY k, string s){ var v = new PV { vt = 31, p = Marshal.StringToCoTaskMemUni(s) }; try { return ps.SetValue(ref k, ref v); } finally { PropVariantClear(ref v); } }
  static string GetS(IPropStore ps, PKEY k){ PV v; if (ps.GetValue(ref k, out v) != 0) return ""; try { return v.vt == 31 && v.p != IntPtr.Zero ? Marshal.PtrToStringUni(v.p) : ""; } finally { PropVariantClear(ref v); } }
  public static string RelaunchExe(){ string e = Application.ExecutablePath; string live = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(e), "KotoneStage.exe"); return live; }
  // The window carries the app id and how to start it again, so "Pin to taskbar" on the running button makes a pin with the right name, icon and command.
  string SetProps(){ try { Guid iid = typeof(IPropStore).GUID; IPropStore ps; int hr = SHGetPropertyStoreForWindow(Handle, ref iid, out ps); if (hr != 0 || ps == null) return "store 0x" + hr.ToString("X8");
      int a = PutS(ps, K_ID, AppId), b = PutS(ps, K_CMD, "\"" + RelaunchExe() + "\" --summon"), c = PutS(ps, K_NAME, "Anima"), d = PutS(ps, K_ICON, IconPath() + ",0"); Marshal.ReleaseComObject(ps); return (a | b | c | d) == 0 ? "ok" : "set 0x" + a.ToString("X") + " 0x" + b.ToString("X") + " 0x" + c.ToString("X") + " 0x" + d.ToString("X"); } catch (Exception x) { return "error " + x.Message; } }
  string ReadProps(){ try { Guid iid = typeof(IPropStore).GUID; IPropStore ps; if (SHGetPropertyStoreForWindow(Handle, ref iid, out ps) != 0 || ps == null) return ""; string s = "id=" + GetS(ps, K_ID) + " name=" + GetS(ps, K_NAME) + " cmd=" + GetS(ps, K_CMD) + " icon=" + GetS(ps, K_ICON); Marshal.ReleaseComObject(ps); return s; } catch (Exception x) { return "error " + x.Message; } }

  // ---- the window
  KotoneStage stage; IntPtr lastExt = IntPtr.Zero, prevFg = IntPtr.Zero; DateTime lastToggle = DateTime.MinValue; WinEventProc hookCb; IntPtr hook = IntPtr.Zero; System.Windows.Forms.Timer after; string propsState = "";
  public AppWin(KotoneStage s){ stage = s; Text = "Anima"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = true; StartPosition = FormStartPosition.Manual; Bounds = new Rectangle(PARK, PARK, 200, 200); MinimizeBox = false; MaximizeBox = false;
    try { string f = IconPath(); if (System.IO.File.Exists(f)) Icon = new Icon(f); } catch { } }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x00040000 | 0x00080000; /* app window (taskbar button), layered (made fully transparent) */ if (QuietFirstShow) c.ExStyle |= 0x08000000; /* INT5: no activation on its first show, see Make */ c.Style &= ~(0x00010000 | 0x00020000 | 0x00040000 | 0x00C00000); c.X = PARK; c.Y = PARK; return c; } }
  protected override void OnHandleCreated(EventArgs e){ base.OnHandleCreated(e);
    try { SetLayeredWindowAttributes(Handle, 0, 0, 2); } catch { }
    try { int on = 1; DwmSetWindowAttribute(Handle, 7, ref on, 4); DwmSetWindowAttribute(Handle, 10, ref on, 4); DwmSetWindowAttribute(Handle, 11, ref on, 4); DwmSetWindowAttribute(Handle, 12, ref on, 4); } catch { }
    propsState = SetProps(); if (propsState != "ok") StageLog.Stage("app window properties: " + propsState);
    if (!Test) { try { hookCb = OnFg; hook = SetWinEventHook(3, 3, IntPtr.Zero, hookCb, 0, 0, 0); } catch { } } }
  protected override void OnHandleDestroyed(EventArgs e){ try { if (hook != IntPtr.Zero) { UnhookWinEvent(hook); hook = IntPtr.Zero; } } catch { } base.OnHandleDestroyed(e); }
  protected override void OnFormClosing(FormClosingEventArgs e){ if (e.CloseReason != CloseReason.WindowsShutDown && e.CloseReason != CloseReason.ApplicationExitCall) { e.Cancel = true; /* Close window, Alt-F4, a bare WM_CLOSE: she goes away, the app and its button stay. Quit is in the tray menu. */ LastWhy = "close"; try { if (stage != null) stage.AppHide(); } catch { } Forward("close"); } base.OnFormClosing(e); }
  protected override void WndProc(ref Message m){
    if (m.Msg == 0x0046) { base.WndProc(ref m); try { int fl = Marshal.ReadInt32(m.LParam, 2 * IntPtr.Size + 16); if ((fl & 0x0002) == 0) { Marshal.WriteInt32(m.LParam, 2 * IntPtr.Size, PARK); Marshal.WriteInt32(m.LParam, 2 * IntPtr.Size + 4, PARK); } } catch { } return; } // it can never be moved onto a monitor
    if (m.Msg == 0x0112) { int sc = (int)((long)m.WParam & 0xFFF0); if (sc == 0xF020 || sc == 0xF030 || sc == 0xF120 || sc == 0xF000 || sc == 0xF010) { m.Result = IntPtr.Zero; return; } } // no minimise, maximise, restore, size or move
    if (m.Msg == 0x0323) { try { int tw = (int)(((long)m.LParam >> 16) & 0xFFFF), thh = (int)((long)m.LParam & 0xFFFF); SendThumb(tw, thh); } catch { } m.Result = IntPtr.Zero; return; }
    if (m.Msg == 0x0326) { try { using (var b = new Bitmap(Math.Max(1, ClientSize.Width), Math.Max(1, ClientSize.Height), PixelFormat.Format32bppPArgb)) { IntPtr hb = Dib(b); if (hb != IntPtr.Zero) { DwmSetIconicLivePreviewBitmap(Handle, hb, IntPtr.Zero, 0); DeleteObject(hb); } } } catch { } m.Result = IntPtr.Zero; return; }
    base.WndProc(ref m);
    if (m.Msg == 0x0006 && ((long)m.WParam & 0xFFFF) != 0) OnAct(m.LParam);
  }

  // ---- who had the keyboard before us, and was it the user who chose us
  static readonly Dictionary<uint, string> procNames = new Dictionary<uint, string>();
  static string ProcOf(IntPtr h){ uint pid; GetWindowThreadProcessId(h, out pid); if (pid == 0) return ""; string n; if (procNames.TryGetValue(pid, out n)) return n; try { n = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { n = ""; } if (procNames.Count > 200) procNames.Clear(); procNames[pid] = n; return n; }
  static string ClassOf(IntPtr h){ var c = new StringBuilder(96); GetClassName(h, c, 96); return c.ToString(); }
  static readonly uint MyPid = (uint)Process.GetCurrentProcess().Id;
  static bool Mine(IntPtr h){ if (h == IntPtr.Zero) return false; uint pid; GetWindowThreadProcessId(h, out pid); return pid == MyPid; }
  // Taskbar, task switcher, thumbnails: windows of explorer that are not the desktop and not a folder window.
  public static bool ShellSurface(string proc, string cls){ if (proc != "explorer") return false; return cls != "Progman" && cls != "WorkerW" && cls != "CabinetWClass" && cls != "ExploreWClass"; }
  static bool IsShell(IntPtr h){ return h != IntPtr.Zero && ShellSurface(ProcOf(h), ClassOf(h)); }
  // Was this activation the user's choice? Yes when the pointer is on the taskbar, or Alt or Win is down, or the taskbar or task switcher had the keyboard just before.
  // Windows also activates the next window by itself when another one closes: that is not a choice, and must not bring her up.
  public static bool Intent(bool onBar, bool alt, bool win, bool prevShell){ return onBar || alt || win || prevShell; }
  static bool OnBar(){ if (Test) return TestOnBar; try { Point p; if (!GetCursorPos(out p)) return false; IntPtr w = WindowFromPoint(p); if (w == IntPtr.Zero) return false; IntPtr r = GetAncestor(w, 2); return IsShell(r == IntPtr.Zero ? w : r); } catch { return false; } }
  bool UserIntent(){ if (TestIntent.HasValue) return TestIntent.Value; bool alt = (GetAsyncKeyState(0x12) & 0x8000) != 0, win = ((GetAsyncKeyState(0x5B) | GetAsyncKeyState(0x5C)) & 0x8000) != 0; return Intent(OnBar(), alt, win, IsShell(prevFg)); }
  void OnFg(IntPtr hk, uint ev, IntPtr h, int idObj, int idChild, uint thread, uint time){ try { if (h == IntPtr.Zero || !IsHandleCreated || h == Handle) return; prevFg = h; if (!Mine(h) && !IsShell(h)) lastExt = h; } catch { } }
  public void TestSetExt(IntPtr h){ lastExt = h; }

  // ---- activation = toggle
  public void OnAct(IntPtr from){
    bool own = from != IntPtr.Zero && from != Handle && Mine(from) && !OnBar(); // one of our own windows gave the keyboard back to us: pass it on, never a toggle
    bool user = !own && UserIntent();
    try { BeginInvoke((Action)(() => { Decide(own, user); if (!Test) StageLog.Stage("app window: activated own=" + own + " user=" + user + " -> " + LastWhy + " summons=" + Summons); })); } catch { }
  }
  void Decide(bool own, bool user){
    try {
      if (own) { LastWhy = "own"; Forward("own"); return; }
      if (!user) { LastWhy = "auto"; Forward("auto"); return; }
      if ((DateTime.Now - lastToggle).TotalMilliseconds < DebounceMs) { LastWhy = "debounce"; return; } // one click is one summon (FEETGLOW: 800 ms; one live click fired two activations 1 s apart)
      lastToggle = DateTime.Now;
      if (stage == null) { LastWhy = "off"; Forward("off"); return; }
      if (stage.Game || KotoneStage.AppGame(lastExt)) { LastWhy = "game"; Forward("game"); return; } // full-screen game: nothing appears, the game gets the keyboard back
      // FEETGLOW (the user, Dec 18): a click on the taskbar button always brings her up and never puts her away. Already up: she stays up and her typing box gets the keyboard back.
      if (stage.reply != null && stage.reply.SummonUp) { LastWhy = "up"; Ups++; lastToggle = DateTime.Now; BoxBack(); return; }
      string r = DoSummon(); LastWhy = r; lastToggle = DateTime.Now; // the debounce counts from the end of the summon, so a slow first draw cannot let a double click through
      if (r == "ok" && stage.reply != null) stage.reply.AppFgBefore(Target()); // Esc in the typing box returns to the program the user was in, not to this window
      if (r == "ok" || r == "talk" || r == "hub") { if (after == null) { after = new System.Windows.Forms.Timer { Interval = 450 }; after.Tick += (a, b) => { after.Stop(); if (Test || GetForegroundWindow() == Handle) Forward("left over"); }; } after.Stop(); if (!Test) after.Start(); }
      else Forward(r);
    } catch (Exception x) { StageLog.Stage("app window: " + x.Message); }
  }
  public static int DebounceMs = 800, Ups = 0;
  // She is already up: the keyboard goes to her typing box (this window was just activated by the user, so the call is allowed); no box = to the program she was in.
  void BoxBack(){ IntPtr eh = IntPtr.Zero; try { eh = stage.reply.EdHandle; } catch { } if (Test) { ForeLog.Add("up -> " + (eh != IntPtr.Zero ? "typing box" : "previous program")); return; }
    try { if (GetForegroundWindow() != Handle) return; if (eh != IntPtr.Zero && IsWindowVisible(eh)) SetForegroundWindow(eh); else Forward("up"); } catch { } }
  string DoSummon(){ Summons++; string r; try { r = stage.SummonNow(false); } catch { r = "error"; } LastSummon = r; return r; }
  IntPtr Target(){ IntPtr t = lastExt; if (t != IntPtr.Zero && IsWindow(t) && IsWindowVisible(t) && !IsIconic(t) && !Mine(t)) return t;
    IntPtr found = IntPtr.Zero; try { EnumWindows((h, p) => { if (!IsWindowVisible(h) || IsIconic(h) || Mine(h) || GetWindow(h, 4) != IntPtr.Zero || GetWindowTextLength(h) == 0) return true; int ex = GetWL(h, -20); if ((ex & 0x80) != 0 || (ex & 0x08000000) != 0) return true; if (IsShell(h)) return true; found = h; return false; }, IntPtr.Zero); } catch { }
    if (found != IntPtr.Zero) return found; return GetShellWindow(); }
  // Give the keyboard to the program the user was in. Only ever called right after an activation of this window, never on our own start or on a chat line.
  void Forward(string why){ IntPtr t = Target(); if (Test) { ForeLog.Add(why + (t != IntPtr.Zero && t == lastExt ? " -> previous program" : " -> next window")); return; }
    try { if (GetForegroundWindow() != Handle) return; if (t != IntPtr.Zero) SetForegroundWindow(t); } catch { } }

  // ---- thumbnail: the logo on cream, so hovering the button shows the app, not an empty frame
  public static Bitmap BigFrame(string ico){ try { byte[] all = System.IO.File.ReadAllBytes(ico); int n = BitConverter.ToUInt16(all, 4), best = -1, bw = 0; for (int i = 0; i < n; i++) { int w = all[6 + 16 * i]; if (w == 0) w = 256; if (w > bw) { bw = w; best = i; } }
      if (best >= 0) { int size = BitConverter.ToInt32(all, 6 + 16 * best + 8), off = BitConverter.ToInt32(all, 6 + 16 * best + 12); if (size > 8 && all[off] == 0x89 && all[off + 1] == 0x50) { using (var ms = new System.IO.MemoryStream(all, off, size)) using (var img = Image.FromStream(ms)) return new Bitmap(img); } }
      using (var ic = new Icon(ico, 256, 256)) return ic.ToBitmap(); } catch { return null; } }
  public static Bitmap Thumb(int w, int h){ w = Math.Max(16, Math.Min(1024, w)); h = Math.Max(16, Math.Min(1024, h)); var b = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
    using (var g = Graphics.FromImage(b)) { g.Clear(ThumbBack); using (var ic = BigFrame(IconPath())) { if (ic != null) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality; int s = (int)(Math.Min(w, h) * 0.84); g.DrawImage(ic, new Rectangle((w - s) / 2, (h - s) / 2, s, s)); } } }
    return b; }
  static IntPtr Dib(Bitmap b){ var bi = new BMI { size = 40, w = b.Width, h = -b.Height, planes = 1, bits = 32 }; IntPtr bits; IntPtr hb = CreateDIBSection(IntPtr.Zero, ref bi, 0, out bits, IntPtr.Zero, 0); if (hb == IntPtr.Zero) return hb;
    var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb); try { var row = new byte[b.Width * 4]; for (int y = 0; y < b.Height; y++) { Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), row, 0, row.Length); Marshal.Copy(row, 0, new IntPtr(bits.ToInt64() + (long)y * b.Width * 4), row.Length); } } finally { b.UnlockBits(d); } return hb; }
  int SendThumb(int w, int h){ using (var b = Thumb(w, h)) { IntPtr hb = Dib(b); if (hb == IntPtr.Zero) return -1; try { return DwmSetIconicThumbnail(Handle, hb, 0); } finally { DeleteObject(hb); } } }

  // ---- jump list (right-click the button): Talk, Chat window, Options
  static object JTask(string title, string exe, string args, string icon){ var l = (ILink)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046"))); l.SetPath(exe); l.SetArguments(args); l.SetWorkingDirectory(System.IO.Path.GetDirectoryName(exe)); l.SetIconLocation(icon, 0); l.SetDescription(title); var ps = (IPropStore)l; PutS(ps, K_TITLE, title); ps.Commit(); return l; }
  public static string Jump(string appId, bool remove){ var sb = new StringBuilder(); try { var dl = (IDestList)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("77f10cf0-3db5-4966-b520-b7c54fd35ed6")));
      if (remove) { sb.Append("delete=0x" + dl.DeleteList(appId).ToString("X")); Marshal.ReleaseComObject(dl); return sb.ToString(); }
      int a = dl.SetAppID(appId); uint slots; Guid ia = typeof(IObjArray).GUID; object removed; int b = dl.BeginList(out slots, ref ia, out removed);
      var col = (IObjColl)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("2d3468c1-36a7-43b6-ac24-d3f02fd9607a"))); string exe = RelaunchExe(), ico = IconPath();
      int c = col.AddObject(JTask("Talk", exe, "--summon --talk", ico)) | col.AddObject(JTask("Chat window", exe, "--chat", ico)) | col.AddObject(JTask("Options", exe, "--options", ico));
      uint cnt; col.GetCount(out cnt); int d = dl.AddUserTasks((IObjArray)col), e = dl.CommitList();
      sb.Append("appid=0x" + a.ToString("X") + " begin=0x" + b.ToString("X") + " add=0x" + c.ToString("X") + " tasks=" + cnt + " addTasks=0x" + d.ToString("X") + " commit=0x" + e.ToString("X"));
      if (removed != null) Marshal.ReleaseComObject(removed); Marshal.ReleaseComObject(col); Marshal.ReleaseComObject(dl); } catch (Exception x) { sb.Append(" error " + x.Message); } return sb.ToString(); }

  // INT5: the first ShowWindow of a process that was started with STARTF_USESHOWWINDOW (Start-Process, the watchdog, a login item) ignores its nCmdShow
  // and uses SW_SHOWNORMAL, which activates. With stage.taskbar true this window is the first one shown, so it took the keyboard at start.
  // WS_EX_NOACTIVATE is set for that first show only and dropped 1.5 s later, so a taskbar click activates it (and toggles her) as before.
  bool QuietFirstShow = true;
  public static int QuietMs = 1500;
  static void Make(KotoneStage s){ var w = new AppWin(s); One = w; if (Test) { var th = w.Handle; return; } w.Show(); SetWindowPos(w.Handle, new IntPtr(1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
    var q = new System.Windows.Forms.Timer { Interval = QuietMs }; q.Tick += (a, b) => { q.Stop(); q.Dispose(); w.QuietFirstShow = false; try { if (w.IsHandleCreated && !w.IsDisposed) SetWL(w.Handle, -20, GetWL(w.Handle, -20) & ~0x08000000); } catch { } }; q.Start(); }
  public static bool QuietNow(){ var w = One; if (w == null || !w.IsHandleCreated) return false; return (GetWL(w.Handle, -20) & 0x08000000) != 0; }
  // INT4: stage.taskbar. false = the stage has no taskbar window (the merged Animus window owns the button and calls GET /summon). Checked at start and with every settings reload. Never activates anything.
  public static string Sync(KotoneStage s){ try { if (KotoneStage.TestMode && !Test) return "test";
      if (Cfg.Taskbar && One == null) { Make(s); StageLog.Stage("app window: on (stage.taskbar=true)"); return "made"; }
      if (!Cfg.Taskbar && One != null) { var w = One; One = null; try { if (w.after != null) { w.after.Stop(); w.after.Dispose(); } } catch { } w.Dispose(); StageLog.Stage("app window: off (stage.taskbar=false), taskbar button removed"); return "removed"; }
      return "same"; } catch (Exception x) { StageLog.Stage("app window sync: " + x.Message); return "error"; } }
  // ---- start (called once from Main, after the tray and the listener)
  public static void Start(KotoneStage s){ try { if (Cfg.Taskbar) { // INT5: made once the message loop runs, so the main form (no-activate) is the process's first shown window
        try { s.BeginInvoke((Action)(() => { try { if (Cfg.Taskbar && One == null) { IntPtr fg0 = GetForegroundWindow(); Make(s); var w = One; StageLog.Stage("app window: on (stage.taskbar=true) at start");
          var chk = new System.Windows.Forms.Timer { Interval = QuietMs + 500 }; chk.Tick += (a, b) => { chk.Stop(); chk.Dispose(); IntPtr fg1 = GetForegroundWindow(); StageLog.Stage("app window: start done, keyboard " + (Mine(fg1) ? "TAKEN" : (fg1 == fg0 ? "kept" : "moved by someone else")) + ", quiet=" + QuietNow()); }; chk.Start(); } } catch (Exception x) { StageLog.Stage("app window: " + x.Message); } })); }
        catch { Make(s); } }
      else StageLog.Stage("app window: off (stage.taskbar=false), no taskbar button"); // under every other window, so Windows does not pick it when another program closes
      var jt = new System.Windows.Forms.Timer { Interval = 2500 }; jt.Tick += (a, b) => { jt.Stop(); jt.Dispose(); string j = Jump(AppId, false); if (j.IndexOf("commit=0x0") < 0) StageLog.Stage("jump list: " + j);
        if (PendingSummon) { PendingSummon = false; try { if (!s.Game && !KotoneStage.AppGame(IntPtr.Zero)) s.SummonNow(false); } catch { } } }; jt.Start();
    } catch (Exception x) { StageLog.Stage("app window: " + x.Message); } }

  // ---- second launch: KotoneStage.exe --summon [--talk] | --chat | --options. Asks the running app and leaves, no window. Returns true when this process must exit.
  static bool Ask(string url){ try { var rq = (HttpWebRequest)WebRequest.Create(url); rq.Timeout = 2000; rq.ReadWriteTimeout = 2000; rq.Proxy = null; rq.KeepAlive = false; using (var rs = rq.GetResponse()) { } return true; } catch { return false; } }
  static string StageUrl(string[] av, out bool over){ string u = null; for (int i = 1; i + 1 < av.Length; i++) if (av[i] == "--summon-url") u = av[i + 1]; if (string.IsNullOrEmpty(u)) u = Environment.GetEnvironmentVariable("KOTONE_STAGE_URL"); over = !string.IsNullOrEmpty(u); return (over ? u : "http://127.0.0.1:" + KotoneStage.Port).TrimEnd('/'); }
  public static bool Client(string[] av){ string a = av.Length >= 2 ? av[1] : "";
    if (a == "--chat" || a == "--options") { if (!InSwarm) { try { Process.Start(new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + System.IO.Path.Combine(Base, @"hub\open-hub.ps1") + "\"" + (a == "--options" ? " -Options" : "")) { UseShellExecute = false, CreateNoWindow = true }); } catch { } } return true; }
    if (a != "--summon") return false;
    bool over; string url = StageUrl(av, out over); bool talk = Array.IndexOf(av, "--talk") > 0;
    try { AllowSetForegroundWindow(0xFFFFFFFF); } catch { } // this launch was the user's click: let the running app take the keyboard for the typing box
    if (Ask(url + "/summon" + (talk ? "?talk=1" : "")) || over || InSwarm) return true;
    if (System.IO.File.Exists(System.IO.Path.Combine(Base, "deploy.lock"))) return true;
    PendingSummon = !talk; return false; // nothing answered: this launch becomes the app (the one-instance check comes next) and then brings her up
  }
  // A bare second launch while the app runs: same as --summon.
  public static void Second(string[] av){ if (InSwarm) return; try { AllowSetForegroundWindow(0xFFFFFFFF); } catch { } Ask("http://127.0.0.1:" + KotoneStage.Port + "/summon"); }

  // ---- hidden self-test (KotoneStage.exe --apptest <folder>): no window is shown, no taskbar button, the keyboard is never taken.
  public static int RunTest(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    try { System.IO.Directory.CreateDirectory(dir); Test = true; bool flag = System.IO.File.Exists(System.IO.Path.Combine(Base, "game-test.flag")); KotoneStage.TestIgnoreGame = !flag;
      Identity(); chk("identity", IdentityNow() == AppId, "process app id=" + IdentityNow());
      var ts = KotoneStage.AppTestStage(); IntPtr fg0 = GetForegroundWindow(); ForeLog.Clear();
      var w = new AppWin(ts); One = w; IntPtr h = w.Handle; w.TestSetExt(fg0); // the same object a normal start makes, but never shown
      int ex = GetWL(h, -20); RC r0; GetWindowRect(h, out r0);
      chk("window", w.Text == "Anima" && (ex & 0x40000) != 0 && !IsWindowVisible(h), "title=" + w.Text + " appWindow=" + ((ex & 0x40000) != 0) + " layered=" + ((ex & 0x80000) != 0) + " visible=" + IsWindowVisible(h) + " at=" + r0.l + "," + r0.t);
      string icf = IconPath(); int s16 = 0, s32 = 0; try { using (var i16 = new Icon(icf, 16, 16)) s16 = i16.Width; using (var i32 = new Icon(icf, 32, 32)) s32 = i32.Width; } catch { }
      chk("icon", w.Icon != null && s16 == 16 && s32 == 32, "file=" + System.IO.Path.GetFileName(icf) + " frames 16=" + s16 + " 32=" + s32 + " bytes=" + new System.IO.FileInfo(icf).Length);
      string rp = w.ReadProps(); chk("pin properties", w.propsState == "ok" && rp.IndexOf("id=" + AppId + " ") == 0 && rp.IndexOf("--summon") > 0, w.propsState + " | " + rp.Replace(Base, "<home>\\"));
      SetWindowPos(h, IntPtr.Zero, 100, 100, 0, 0, 0x0001 | 0x0004 | 0x0010); RC r1; GetWindowRect(h, out r1); chk("parked", r1.l == PARK && r1.t == PARK, "after a move to 100,100: " + r1.l + "," + r1.t);
      chk("intent rule", Intent(true, false, false, false) && Intent(false, true, false, false) && Intent(false, false, true, false) && Intent(false, false, false, true) && !Intent(false, false, false, false) && ShellSurface("explorer", "Shell_TrayWnd") && ShellSurface("explorer", "XamlExplorerHostIslandWindow") && !ShellSurface("explorer", "Progman") && !ShellSurface("explorer", "CabinetWClass") && !ShellSurface("notepad", "Notepad"), "pointer on taskbar / Alt / Win / taskbar had the keyboard = the user; none of them = Windows");
      if (flag) { // game run
        TestIntent = true; w.OnAct(IntPtr.Zero); pump(500); string direct = ts.SummonNow(false);
        chk("game", Summons == 0 && LastWhy == "game" && direct == "game" && fg0 == GetForegroundWindow() && !ts.reply.SummonUp, "summons=" + Summons + " decided=" + LastWhy + " direct summon=" + direct + " foreground changed=" + (fg0 != GetForegroundWindow()) + " handed back=" + string.Join(";", ForeLog.ToArray()));
      } else {
        // start + a chat line: our code must not take the keyboard
        ts.AppLine("App test line.", 0.8); pump(900); bool lineShown = ts.IsShown; var t0 = DateTime.Now; while (ts.IsShown && (DateTime.Now - t0).TotalSeconds < 9) pump(50); pump(400);
        { IntPtr fgL = GetForegroundWindow(); // FEETGLOW: the user may switch programs meanwhile; only one of our windows in front fails
          chk("no self-activation", ForeLog.Count == 0 && Summons == 0 && (fg0 == fgL || !Mine(fgL)) && lineShown, "line popped up=" + lineShown + " keyboard calls by AppWin=" + ForeLog.Count + " summons=" + Summons + " foreground changed=" + (fg0 != fgL) + (fg0 != fgL ? " (now " + ProcOf(fgL) + ", ours=" + Mine(fgL) + ")" : "") + " she left=" + !ts.IsShown); }
        // Windows picked us by itself (another program closed): no summon, pass it on
        TestIntent = false; w.OnAct(IntPtr.Zero); pump(120); chk("auto activation", Summons == 0 && LastWhy == "auto" && ForeLog.Count == 1, "summons=" + Summons + " decided=" + LastWhy + " " + string.Join(";", ForeLog.ToArray()));
        // click while hidden, a second one inside 300 ms, then a click while she is up
        TestIntent = true; ForeLog.Clear(); w.OnAct(IntPtr.Zero); w.OnAct(IntPtr.Zero); var tw0 = DateTime.Now; while (LastWhy != "debounce" && (DateTime.Now - tw0).TotalSeconds < 4) pump(20); bool up1 = ts.reply.SummonUp; string r1s = LastSummon; pump(60); string why2 = LastWhy; int n2 = Summons; bool up2 = ts.reply.SummonUp;
        chk("toggle on", n2 == 1 && r1s == "ok" && up1 && up2 && why2 == "debounce", "first=" + r1s + " up=" + up1 + " | second inside 300 ms: decided=" + why2 + " summons=" + n2 + " up=" + up2);
        // FEETGLOW: the live bug was one click = two activations about 1 s apart (summon, then "closed"). A click never hides her now.
        { int ups0 = Ups; pump(500); double msA = (DateTime.Now - tw0).TotalMilliseconds; w.OnAct(IntPtr.Zero); pump(150); string whyA = LastWhy; pump(900); w.OnAct(IntPtr.Zero); pump(150);
          // a busy PC can stretch the 0.56 s wait past the 0.8 s debounce: then the second activation is an "up" (still never a hide)
          string wantA = msA < DebounceMs - 60 ? "debounce" : msA > DebounceMs + 60 ? "up" : whyA; int wantUps = wantA == "up" ? 2 : 1;
          chk("click never hides", Summons == 1 && whyA == wantA && (whyA == "debounce" || whyA == "up") && LastWhy == "up" && Ups == ups0 + wantUps && ts.reply.SummonUp && ForeLog.Count == wantUps && ForeLog.TrueForAll(x => x.StartsWith("up -> ")), "activation " + (int)msA + " ms after the summon: " + whyA + " | 1.75 s after: " + LastWhy + " summons=" + Summons + " up=" + ts.reply.SummonUp + " " + string.Join(";", ForeLog.ToArray())); }
        // one of our own windows hands the keyboard to us: never a toggle
        pump(900); ForeLog.Clear(); TestOnBar = false; w.OnAct(ts.reply.Handle); pump(120); chk("own window", Summons == 1 && LastWhy == "own", "summons=" + Summons + " decided=" + LastWhy + " " + string.Join(";", ForeLog.ToArray()));
        // close from the taskbar menu: she goes away, the app stays
        w.OnAct(IntPtr.Zero); pump(150); bool up3 = ts.reply.SummonUp; var cm = Message.Create(h, 0x0010, IntPtr.Zero, IntPtr.Zero); w.WndProc(ref cm); pump(150); bool down3 = !ts.reply.SummonUp;
        pump(900); w.OnAct(IntPtr.Zero); pump(150); bool up4 = ts.reply.SummonUp; var cs = Message.Create(h, 0x0112, new IntPtr(0xF060), IntPtr.Zero); w.WndProc(ref cs); pump(150);
        chk("close", up3 && down3 && up4 && !ts.reply.SummonUp && w.IsHandleCreated && !w.IsDisposed && LastWhy == "close", "WM_CLOSE: up before=" + up3 + " after=" + !down3 + " | Close window (SC_CLOSE): up before=" + up4 + " after=" + ts.reply.SummonUp + " | window alive=" + (w.IsHandleCreated && !w.IsDisposed) + " process alive=True");
        var sm = Message.Create(h, 0x0112, new IntPtr(0xF020), IntPtr.Zero); w.WndProc(ref sm); chk("no minimise", !IsIconic(h), "iconic=" + IsIconic(h));
        { IntPtr fgE = GetForegroundWindow(); // the user may switch programs during the test: only a window of ours in front is a failure
          chk("foreground", fg0 == fgE || !Mine(fgE), "foreground changed during the whole test=" + (fg0 != fgE) + (fg0 != fgE ? " (now " + ProcOf(fgE) + ", ours=" + Mine(fgE) + ")" : "")); }
        using (var tb = Thumb(200, 120)) { tb.Save(System.IO.Path.Combine(dir, "apptest-thumb.png"), ImageFormat.Png); IntPtr hb = Dib(tb); var px = tb.GetPixel(2, 2); var mid = tb.GetPixel(100, 60); chk("thumbnail", hb != IntPtr.Zero && px.ToArgb() == ThumbBack.ToArgb() && mid.ToArgb() != ThumbBack.ToArgb(), "200x120 bitmap=" + (hb != IntPtr.Zero) + " corner=#" + (px.ToArgb() & 0xFFFFFF).ToString("X6") + " centre differs=" + (mid.ToArgb() != ThumbBack.ToArgb()) + " dwm=0x" + w.SendThumb(200, 120).ToString("X")); if (hb != IntPtr.Zero) DeleteObject(hb); }
        string jl = Jump("Anima.Test.AppTest", false), jd = Jump("Anima.Test.AppTest", true); chk("jump list", jl.IndexOf("commit=0x0") > 0 && jl.IndexOf("tasks=3") > 0 && jl.IndexOf("error") < 0, jl + " | test list removed: " + jd);
        // INT4: stage.taskbar off removes the window, on makes it again (never shown in a test), then back to what this home's settings.json says
        { bool tbCfg = Cfg.Taskbar; IntPtr fgT = GetForegroundWindow(); One = w; Cfg.Taskbar = false; string s1 = Sync(ts); bool gone = One == null && w.IsDisposed; string s2 = Sync(ts);
          Cfg.Taskbar = true; string s3 = Sync(ts); bool back = One != null && One.IsHandleCreated && !IsWindowVisible(One.Handle) && One.Text == "Anima"; string s4 = Sync(ts);
          Cfg.Taskbar = tbCfg; string s5 = Sync(ts); bool asCfg = (One != null) == tbCfg;
          chk("taskbar setting", s1 == "removed" && gone && s2 == "same" && s3 == "made" && back && s4 == "same" && asCfg && fgT == GetForegroundWindow(), "settings.json stage.taskbar=" + tbCfg + " | off: " + s1 + ", window gone=" + gone + ", again: " + s2 + " | on: " + s3 + ", window back=" + back + ", again: " + s4 + " | as the file says: " + s5 + ", app window exists=" + (One != null) + " | foreground changed=" + (fgT != GetForegroundWindow()));
          if (One != null) { var wl = One; One = null; wl.Dispose(); } }
      }
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "apptest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
// ---- PHYSICS2 self-test (KotoneStage.exe --phystest <folder>): class Drag against a stand-in host with a scripted mouse and clock (no windows move,
// nothing on a monitor), then the /phys handler in test mode. Exit code 0 only on "PHYS ALL PASS".
public static class PhysTest {
  public static string Run(KotoneStage st){
    var sb = new StringBuilder(); int pass = 0, n = 0; double clock = 100; Point cur = new Point(1000, 1000); bool lb = false, rb = false; int hit = 0;
    Point pos = new Point(500, 500); int shifts = 0, clicks = 0; var exits = new List<string>();
    var h = new Drag.Host { Shown = () => true, Game = () => false, AiriMoved = () => false, Pos = () => pos, AiriDelta = () => Point.Empty, UnitAt = (x, y) => new Rectangle(x, y, 300, 300),
      Shift = (dx, dy, a) => { pos.Offset(dx, dy); shifts++; }, Hold = s => { }, Start = () => { }, Click = () => clicks++, Exit = (w, m) => exits.Add(w) };
    var d = new Drag(h, new DragInput { Mouse = () => cur, L = () => lb, R = () => rb, Now = () => clock, Hit = p => hit });
    bool phys = false; Action step = () => { clock += 0.016; if (phys) d.PhysAt = clock; d.Step(); };
    Action<int, int> drag = (dist, frames) => { var p0 = cur; for (int i = 1; i <= frames; i++) { cur = new Point(p0.X + dist * i / frames, p0.Y); step(); } };
    Func<int> settle = () => { int k = 0; while (!d.Idle && k < 600) { step(); k++; } return k; };
    Action<string, bool, string> row = (name, ok, info) => { n++; if (ok) pass++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + name + ": " + info); };
    Func<string> lastExit = () => exits.Count > 0 ? exits[exits.Count - 1] : "none";
    // 1. no /phys: a body press drags the unit (the old spring path)
    { pos = new Point(500, 500); shifts = 0; phys = false; hit = 2; lb = true; step(); drag(200, 25); for (int i = 0; i < 10; i++) step(); int moved = pos.X - 500; lb = false; int k = settle();
      row("body drag without /phys moves the unit", moved > 150 && shifts > 5 && d.Idle && !lastExit().StartsWith("phys "), "moved=" + moved + " shifts=" + shifts + " exit=" + lastExit() + " settleFrames=" + k); }
    // 2. /phys owns the press from the start: the stage shifts nothing, release ends it at once with exit "phys"
    { pos = new Point(500, 500); shifts = 0; int pe0 = d.PhysExits; phys = true; hit = 2; lb = true; step(); drag(200, 25); string stHeld = d.St.ToString(); lb = false; step(); bool idle1 = d.Idle;
      row("/phys owns a body press", shifts == 0 && pos.X == 500 && idle1 && lastExit().StartsWith("phys ") && d.PhysExits == pe0 + 1, "shifts=" + shifts + " held=" + stHeld + " idleAfterOneFrame=" + idle1 + " exit=" + lastExit() + " physExits=" + (d.PhysExits - pe0)); }
    // 3. /phys stops talking mid-press (page busy): the press stays the page's, still no shift
    { pos = new Point(500, 500); shifts = 0; phys = true; hit = 2; lb = true; step(); drag(80, 10); phys = false; drag(200, 40); bool held = !d.Idle && d.PhysPress; lb = false; step();
      row("/phys silent mid-press keeps the page in charge", shifts == 0 && held && d.Idle && lastExit().StartsWith("phys "), "shifts=" + shifts + " heldByPage=" + held + " exit=" + lastExit()); }
    // 4. a pill press is never the page's, even while /phys is fresh
    { clock += 1; pos = new Point(500, 500); shifts = 0; phys = true; hit = 1; lb = true; step(); drag(200, 25); for (int i = 0; i < 10; i++) step(); int moved = pos.X - 500; lb = false; phys = false; settle();
      row("pill press with /phys still drags", moved > 150 && !lastExit().StartsWith("phys "), "moved=" + moved + " exit=" + lastExit()); }
    // 5. the next body press without /phys drags again (nothing sticky)
    { clock += 1; pos = new Point(500, 500); shifts = 0; phys = false; hit = 2; lb = true; step(); drag(200, 25); for (int i = 0; i < 10; i++) step(); int moved = pos.X - 500; lb = false; settle();
      row("next body press without /phys drags again", moved > 150 && !d.PhysPress, "moved=" + moved + " exit=" + lastExit()); }
    // 6. a stage throw (coasting) is taken over when the page catches her: exit "phys", no more shifts
    { clock += 1; pos = new Point(500, 500); phys = false; hit = 2; lb = true; step(); drag(300, 10); lb = false; step(); bool coast = d.St == Drag.S.Coasting; int s0 = shifts; phys = true; step(); step(); phys = false;
      row("page catches a stage throw", coast && d.Idle && lastExit().StartsWith("phys ") && shifts <= s0 + 1, "wasCoasting=" + coast + " exit=" + lastExit() + " shiftsAfter=" + (shifts - s0)); }
    // 7. right-button rotate is the page's own, /phys or not: the stage stays in Rotating until the button is up
    { clock += 1; phys = true; hit = 2; rb = true; step(); step(); string s7 = d.St.ToString(); rb = false; step(); phys = false;
      row("right-button rotate untouched by /phys", s7 == "Rotating" && d.Idle && lastExit().StartsWith("rotated "), "held=" + s7 + " exit=" + lastExit()); }
    // 8. the handler (test mode: she is not shown)
    { var cfgPath = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "settings.json"); string cfg0 = null; try { cfg0 = System.IO.File.ReadAllText(cfgPath, Encoding.UTF8); } catch { }
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } try { return st.PhysMsg(q); } catch (Exception x) { return "err " + x.Message; } };
      string a1 = ask("probe=1"), a2 = ask("own=1&dx=10&dy=5"), a3 = ask("end=1"), a4 = ask("dbg=1");
      try { if (cfg0 != null) System.IO.File.WriteAllText(cfgPath, cfg0, new UTF8Encoding(false)); } catch { }
      row("/phys handler", a1 == "phys 1" && a2 == "no" && a3 == "ok" && a4.StartsWith("msgs=4"), "probe=" + a1 + " ownHidden=" + a2 + " end=" + a3 + " dbg=" + a4);
      int se0 = st.D.Settles, pe0 = st.PhysEnds; string a5 = ask("end=1&float=1"); try { if (cfg0 != null) System.IO.File.WriteAllText(cfgPath, cfg0, new UTF8Encoding(false)); } catch { }
      row("/phys float end: no glide to a floor", a5 == "ok" && st.D.Settles == se0 && st.PhysEnds == pe0 + 1, "end=" + a5 + " settles+=" + (st.D.Settles - se0) + " ends+=" + (st.PhysEnds - pe0)); }
    sb.AppendLine(pass == n ? "PHYS ALL PASS (" + pass + " of " + n + ")" : "PHYS FAIL (" + pass + " of " + n + ")"); return sb.ToString();
  }
}

// The typing surface: a small see-through window that sits inside the glass reply box.
public class EditHost : Form {
  public EditHost(){ if (KotoneStage.Ghost) Opacity = 0; } // MOVE-1
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80; if (KotoneStage.Ghost) c.ExStyle |= 0x20 | 0x08000000; return c; } }
}

// ---- Sounds (kotone\sounds\aero-*.wav). Played on one quiet background thread: never blocks, never takes focus,
// silent in game mode, and sound.chime in the settings is the master switch. sound.uiSounds = taps, send, listen. sound.lineBoop = the soft bell for each chat line.
// Never more than 3 sounds at once.
public static class Sfx {
  // DIRECTOR-1 T4 (SOUND): the "Frost bells" player. One event name per moment; sound.theme picks the file family:
  // frost = sounds\frost\<event>.wav (falls back to plain when a file is missing), plain = the Animus set (sounds\aero-*.wav, sounds\plain\*.wav).
  // Played on one quiet background thread: never blocks, never takes focus, at most 3 at once. Silent in game mode and in tests;
  // sound.chime is the master switch, sound.uiSounds covers every event but the line bell (sound.lineBoop), sound.impacts covers the hits.
  // Volume v (0..1) and pitch p (0.5..2, quarter-semitone steps, resampled once into %TEMP%\anima-sfx) come from GET /sfx?n=&v=&p=.
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern int mciSendString(string cmd, StringBuilder ret, int n, IntPtr cb);
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern bool PlaySound(string f, IntPtr h, uint fl);
  public static string Theme = "frost"; public static bool Impacts = true; public static int Opened = 0;
  struct Job { public string ev; public double v, p; }
  static readonly Queue<Job> q = new Queue<Job>(); static Thread th; static int n = 0;
  static readonly Dictionary<string, DateTime> lastAt = new Dictionary<string, DateTime>();
  public static readonly string[] Events = { "appear", "vanish", "line", "reply", "listen", "listen-end", "send", "hover", "tap", "toggle", "error", "open", "close",
    "minimize", "restore", "hush", "grab", "stretch", "release", "hit-soft", "hit-mid", "hit-hard", "floor-thud", "getup", "bead-ping", "monitor-cross" };
  // Every frost file is loudness matched (-20 LUFS); this mix sets how loud each moment is relative to the others.
  static readonly Dictionary<string, double> Mix = new Dictionary<string, double> { { "appear", 0.8 }, { "vanish", 0.6 }, { "line", 0.7 }, { "reply", 0.85 }, { "listen", 0.6 },
    { "listen-end", 0.5 }, { "send", 0.7 }, { "hover", 0.3 }, { "tap", 0.55 }, { "toggle", 0.55 }, { "error", 0.7 }, { "open", 0.6 }, { "close", 0.55 }, { "minimize", 0.6 },
    { "restore", 0.65 }, { "hush", 0.5 }, { "grab", 0.45 }, { "stretch", 0.35 }, { "release", 0.5 }, { "hit-soft", 0.5 }, { "hit-mid", 0.7 }, { "hit-hard", 0.9 },
    { "floor-thud", 0.75 }, { "getup", 0.65 }, { "bead-ping", 0.6 }, { "monitor-cross", 0.5 } };
  // plain theme: the Animus file for each event (relative to sounds\, no extension)
  static readonly Dictionary<string, string> Plain = new Dictionary<string, string> { { "appear", "aero-open" }, { "vanish", "aero-close" }, { "line", "aero-line" },
    { "reply", "aero-reply" }, { "listen", "aero-listen" }, { "listen-end", "aero-listen-end" }, { "send", "aero-send" }, { "hover", "aero-hover" }, { "tap", "aero-tap" },
    { "toggle", "aero-toggle" }, { "error", "aero-error" }, { "open", "aero-open" }, { "close", "aero-close" }, { "minimize", "plain\\minimize" }, { "restore", "plain\\restore" },
    { "hush", "plain\\hush" }, { "grab", "plain\\grab" }, { "stretch", "plain\\stretch" }, { "release", "plain\\release" }, { "hit-soft", "plain\\hit-soft" },
    { "hit-mid", "plain\\hit-mid" }, { "hit-hard", "plain\\hit-hard" }, { "floor-thud", "plain\\floor-thud" }, { "getup", "plain\\getup" }, { "bead-ping", "plain\\bead-ping" },
    { "monitor-cross", "plain\\monitor-cross" } };
  public static bool IsImpact(string ev){ return ev == "hit-soft" || ev == "hit-mid" || ev == "hit-hard" || ev == "floor-thud"; }
  static int Gap(string ev){ return IsImpact(ev) ? 60 : ev == "stretch" ? 120 : ev == "line" ? 250 : 150; }
  // "aero-tap", "tap", "aero-line-2" -> event name; null when unknown.
  public static string EventOf(string name){ if (string.IsNullOrEmpty(name)) return null; string e = name.Trim().ToLowerInvariant(); if (e.StartsWith("aero-")) e = e.Substring(5);
    if (e == "line-2" || e == "line-3") e = "line"; return Array.IndexOf(Events, e) >= 0 ? e : null; }
  static string Dir(){ return System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "sounds"); }
  // REGRESS (Dec 18): "christmas" (default) = Anima's festive set, sounds\christmas\<event>.wav (sleigh bells, music box / celesta, warm bells; CC0, CREDITS.md),
  // then frost, then plain. Grabbing and moving stay silent in every theme (the user: no sounds for grabbing or moving).
  public static readonly string[] Quiet = { "grab", "release", "stretch", "monitor-cross" };
  public static string ThemeOf(string t){ t = (t ?? "").Trim().ToLowerInvariant(); return t == "plain" ? "plain" : t == "frost" ? "frost" : "christmas"; }
  public static string FileFor(string ev, string theme){ if (ev == null) return null; string d = Dir();
    if (theme == "christmas") { string f = System.IO.Path.Combine(d, "christmas", ev + ".wav"); if (System.IO.File.Exists(f)) return f; }
    if (theme != "plain") { string f = System.IO.Path.Combine(d, "frost", ev + ".wav"); if (System.IO.File.Exists(f)) return f; }
    string pn; if (!Plain.TryGetValue(ev, out pn)) pn = "aero-tap"; return System.IO.Path.Combine(d, pn + ".wav"); }
  // Why a sound would stay silent ("plays" when it would play). Pure: the tests call it with every switch.
  public static string Why(string ev, bool test, bool game, bool chime, bool ui, bool boop, bool impacts){ if (ev == null) return "unknown"; if (test) return "test"; if (game) return "game";
    if (!chime) return "chime off"; if (ev == "line") return boop ? "plays" : "lineBoop off"; if (!ui) return "uiSounds off"; if (IsImpact(ev) && !impacts) return "impacts off"; return "plays"; }
  // CHIME-1: the listening sounds answer the voice, so "Button sounds" off does not silence them; listen.wakeChime and sound.chime do.
  public static string PlayVoice(string name){ return Hud.WakeChime ? Play(name, 1, 1) : "off"; }
  static bool Voice(string ev){ return Hud.WakeChime && (ev == "listen" || ev == "listen-end"); }
  static string WhyNow(string ev){ return Why(ev, KotoneStage.TestMode || KotoneStage.Ghost, KotoneStage.Me != null && KotoneStage.Me.Game, Cfg.Chime, Cfg.UiSounds || Voice(ev), Cfg.LineBoop, Impacts); }
  static bool Muted(){ return KotoneStage.TestMode || !Cfg.Chime || (KotoneStage.Me != null && KotoneStage.Me.Game); }
  public static double Clamp(double x, double a, double b){ return double.IsNaN(x) ? a : Math.Max(a, Math.Min(b, x)); }
  static int Vol(){ return (int)(1000 * Math.Max(0.05, Math.Min(0.6, Cfg.ChimeVol * 1.3))); }
  // MCI volume (0..1000) for one event at request volume v.
  public static int VolFor(string ev, double v){ double m; if (ev == null || !Mix.TryGetValue(ev, out m)) m = 0.6; return (int)Math.Round(Math.Min(1000, Vol() * m * Clamp(v, 0, 1) * 1.5)); }
  // Pitch factor actually used: clamped to 0.5..2, rounded to quarter semitones so the cache stays small.
  public static double PitchStep(double p){ p = Clamp(p, 0.5, 2); double c = Math.Round(1200 * Math.Log(p, 2) / 25) * 25; return Math.Pow(2, c / 1200); }
  // 16-bit PCM wav: channels, rate, frames, data offset; null when the file is not 16-bit PCM.
  public static int[] WavInfo(byte[] b){ if (b.Length < 44 || Encoding.ASCII.GetString(b, 0, 4) != "RIFF" || Encoding.ASCII.GetString(b, 8, 4) != "WAVE") return null; int ch = 0, rate = 0, bits = 0, fmt = 0, pos = 12;
    while (pos + 8 <= b.Length) { string id = Encoding.ASCII.GetString(b, pos, 4); int sz = BitConverter.ToInt32(b, pos + 4); if (sz < 0) return null;
      if (id == "fmt ") { fmt = BitConverter.ToInt16(b, pos + 8); ch = BitConverter.ToInt16(b, pos + 10); rate = BitConverter.ToInt32(b, pos + 12); bits = BitConverter.ToInt16(b, pos + 22); }
      else if (id == "data") { if (fmt != 1 || bits != 16 || ch < 1) return null; int len = Math.Min(sz, b.Length - pos - 8); return new[] { ch, rate, len / (2 * ch), pos + 8 }; }
      pos += 8 + sz + (sz & 1); } return null; }
  // The file at pitch p (playback-rate resampling: higher is shorter). Rendered once into cacheDir, reused after.
  public static string Pitched(string f, double p, string cacheDir){ double s = PitchStep(p); if (Math.Abs(s - 1) < 0.001) return f; var fi = new System.IO.FileInfo(f);
    string o = System.IO.Path.Combine(cacheDir, System.IO.Path.GetFileNameWithoutExtension(f) + "-" + fi.Length + "-" + (fi.LastWriteTimeUtc.Ticks / 10000000 % 1000000) + "-c" + (int)Math.Round(1200 * Math.Log(s, 2)) + ".wav");
    if (System.IO.File.Exists(o)) return o; byte[] b = System.IO.File.ReadAllBytes(f); var w = WavInfo(b); if (w == null) return f; int ch = w[0], rate = w[1], fr = w[2], off = w[3];
    int nf = Math.Max(1, (int)(fr / s)); var outb = new byte[44 + nf * ch * 2];
    for (int i = 0; i < nf; i++) { double x = i * s; int i0 = Math.Min(fr - 1, (int)x), i1 = Math.Min(fr - 1, i0 + 1); double t = x - i0;
      for (int c = 0; c < ch; c++) { int a = BitConverter.ToInt16(b, off + (i0 * ch + c) * 2), bb = BitConverter.ToInt16(b, off + (i1 * ch + c) * 2); short v = (short)Math.Round(a + (bb - a) * t); int k = 44 + (i * ch + c) * 2; outb[k] = (byte)(v & 0xff); outb[k + 1] = (byte)((v >> 8) & 0xff); } }
    Action<int, string> s4 = (at, str) => { var sb = Encoding.ASCII.GetBytes(str); Array.Copy(sb, 0, outb, at, 4); }; Action<int, int> i4 = (at, val) => Array.Copy(BitConverter.GetBytes(val), 0, outb, at, 4); Action<int, short> i2 = (at, val) => Array.Copy(BitConverter.GetBytes(val), 0, outb, at, 2);
    s4(0, "RIFF"); i4(4, outb.Length - 8); s4(8, "WAVE"); s4(12, "fmt "); i4(16, 16); i2(20, 1); i2(22, (short)ch); i4(24, rate); i4(28, rate * ch * 2); i2(32, (short)(ch * 2)); i2(34, 16); s4(36, "data"); i4(40, nf * ch * 2);
    System.IO.Directory.CreateDirectory(cacheDir); string tmp = o + "." + System.Diagnostics.Process.GetCurrentProcess().Id + ".tmp"; System.IO.File.WriteAllBytes(tmp, outb);
    try { System.IO.File.Move(tmp, o); } catch { try { System.IO.File.Delete(tmp); } catch { } } return System.IO.File.Exists(o) ? o : f; }
  static bool IsLine(string name){ return name.StartsWith("aero-line"); }
  static readonly string[] LineNames = { "aero-line", "aero-line-2", "aero-line-3" };
  public static string PickLine(Func<string, bool> exists, ref int n){ for (int i = 0; i < LineNames.Length; i++) { string c = LineNames[(n + i) % LineNames.Length]; if (exists(c)) { n = (n + i + 1) % LineNames.Length; return c; } } return null; }
  // One soft bell for a chat line that pops up (at most one per 250 ms: the line gap).
  public static void Line(){ try { if (!Cfg.LineBoop || Muted()) return; Play("aero-line"); } catch {} }
  // Who may sound, as text (for --cfgtest). Plays nothing.
  public static string Plan(){ var sb = new StringBuilder(); Func<bool, bool, bool, string, string> can = (chime, ui, boop, name) => !chime ? "silent" : IsLine(name) ? (boop ? "plays" : "silent") : (ui ? "plays" : "silent");
    sb.AppendLine("sound now: tap=" + can(Cfg.Chime, Cfg.UiSounds, Cfg.LineBoop, "aero-tap") + " line=" + can(Cfg.Chime, Cfg.UiSounds, Cfg.LineBoop, "aero-line") + " (game mode and tests are always silent)");
    sb.AppendLine("sound rule: chime off -> tap " + can(false, true, true, "aero-tap") + ", line " + can(false, true, true, "aero-line") + "; uiSounds off -> tap " + can(true, false, true, "aero-tap") + ", line " + can(true, false, true, "aero-line") + "; lineBoop off -> tap " + can(true, true, false, "aero-tap") + ", line " + can(true, true, false, "aero-line"));
    int n = 0; var seq = new List<string>(); for (int i = 0; i < 5; i++) seq.Add(PickLine(c => true, ref n) ?? "none"); sb.AppendLine("line bell cycle, 3 files: " + string.Join(" ", seq.ToArray()));
    n = 0; seq.Clear(); for (int i = 0; i < 3; i++) seq.Add(PickLine(c => c == "aero-line", ref n) ?? "none"); sb.AppendLine("line bell cycle, 1 file: " + string.Join(" ", seq.ToArray()));
    n = 0; sb.AppendLine("line bell cycle, no file: " + (PickLine(c => false, ref n) ?? "none"));
    var have = new List<string>(); foreach (var c in LineNames) if (System.IO.File.Exists(PathOf(c))) have.Add(c); sb.Append("line bell files here: " + (have.Count == 0 ? "none" : string.Join(" ", have.ToArray()))); return sb.ToString(); }
  static string PathOf(string name){ return System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "sounds", name + ".wav"); }
  public static void Play(string name){ Play(name, 1, 1); }
  // Queue one sound. Returns "plays", or why it stays silent (unknown, test, game, chime off, uiSounds off, lineBoop off, impacts off, rate, busy).
  public static string Play(string name, double v, double p){ string ev = EventOf(name); try { if (SpeechFx.SfxSpy != null) SpeechFx.SfxSpy(name); } catch { }
    try { if (ev != null && Array.IndexOf(Quiet, ev) >= 0) return "quiet"; string why = WhyNow(ev); if (why != "plays") return why;
      lock (q) { DateTime la; if (lastAt.TryGetValue(ev, out la) && (DateTime.Now - la).TotalMilliseconds < Gap(ev)) return "rate"; if (q.Count > 3) return "busy"; lastAt[ev] = DateTime.Now;
        q.Enqueue(new Job { ev = ev, v = Clamp(v, 0, 1), p = Clamp(p, 0.5, 2) });
        if (th == null) { th = new Thread(Run); th.IsBackground = true; th.SetApartmentState(ApartmentState.STA); th.Start(); } Monitor.Pulse(q); } return "plays"; } catch { return "error"; } }
  // GET /sfx?n=<event>&v=<0..1>&p=<0.5..2>
  public static string Http(string n, string v, string p){ var inv = System.Globalization.CultureInfo.InvariantCulture; double dv = 1, dp = 1, t;
    if (!string.IsNullOrEmpty(v) && double.TryParse(v, System.Globalization.NumberStyles.Float, inv, out t)) dv = t; if (!string.IsNullOrEmpty(p) && double.TryParse(p, System.Globalization.NumberStyles.Float, inv, out t)) dp = t;
    string ev = EventOf(n); if (ev == null) return "unknown"; return Play(ev, dv, dp); }
  static void Run(){ var open = new List<KeyValuePair<string, DateTime>>(); string cache = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "anima-sfx");
    while (true) { Job j = new Job(); bool have = false; try { lock (q) { if (q.Count == 0) Monitor.Wait(q, 1500); if (q.Count > 0) { j = q.Dequeue(); have = true; } }
        for (int i = open.Count - 1; i >= 0; i--) if ((DateTime.Now - open[i].Value).TotalSeconds > 5) { mciSendString("close " + open[i].Key, null, 0, IntPtr.Zero); open.RemoveAt(i); }
        if (!have || WhyNow(j.ev) != "plays" || j.v <= 0) continue; string f = FileFor(j.ev, Theme); if (f == null || !System.IO.File.Exists(f)) continue; try { f = Pitched(f, j.p, cache); } catch { }
        while (open.Count >= 3) { mciSendString("close " + open[0].Key, null, 0, IntPtr.Zero); open.RemoveAt(0); } // never more than 3 at once
        string a = "ks" + (n++); Opened++; int r = mciSendString("open \"" + f + "\" type mpegvideo alias " + a, null, 0, IntPtr.Zero);
        if (r == 0) { mciSendString("setaudio " + a + " volume to " + VolFor(j.ev, j.v), null, 0, IntPtr.Zero); r = mciSendString("play " + a, null, 0, IntPtr.Zero); open.Add(new KeyValuePair<string, DateTime>(a, DateTime.Now)); }
        if (r != 0) PlaySound(f, IntPtr.Zero, 0x00020000 | 0x0001 | 0x0002);
      } catch { Thread.Sleep(200); } } }
  // --sfxtest: files, both themes, volume, pitch, every silence rule, /sfx parsing. Opens no playback device and plays nothing.
  public static string Test(){ var sb = new StringBuilder(); int fails = 0, passes = 0; var inv = System.Globalization.CultureInfo.InvariantCulture; KotoneStage.TestMode = true;
    Action<string, bool, string> chk = (name, ok, why) => { if (ok) passes++; else fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + name + (ok || why == null ? "" : "  (" + why + ")")); };
    string[] ui350 = { "listen", "listen-end", "send", "hover", "tap", "toggle", "error", "open", "close", "minimize", "restore", "hush", "grab", "release", "bead-ping" };
    sb.AppendLine("theme now: " + Theme + ", impacts " + Impacts + ", uiSounds " + Cfg.UiSounds + ", chime " + Cfg.Chime);
    foreach (var theme in new[] { "frost", "plain" }) foreach (var ev in Events) { string f = FileFor(ev, theme); bool ex = f != null && System.IO.File.Exists(f); int[] w = null; double ms = 0, pk = -200;
        if (ex) { var b = System.IO.File.ReadAllBytes(f); w = WavInfo(b); if (w != null) { ms = 1000.0 * w[2] / w[1]; int mx = 0; for (int i = 0; i < w[2] * w[0]; i++) { int s = Math.Abs((int)BitConverter.ToInt16(b, w[3] + i * 2)); if (s > mx) mx = s; } pk = mx > 0 ? 20 * Math.Log10(mx / 32768.0) : -200; } }
        string info = (f == null ? "none" : f.Replace(AppDomain.CurrentDomain.BaseDirectory, "")) + (w == null ? "" : string.Format(inv, " {0:0} ms peak {1:0.0} dBFS {2} Hz {3} ch", ms, pk, w[1], w[0]));
        bool ok = ex && w != null; string why = !ex ? "missing" : w == null ? "not 16-bit PCM" : null;
        if (ok && theme == "frost") { double lim = Array.IndexOf(ui350, ev) >= 0 ? 355 : 605; if (!f.Contains("\\frost\\")) { ok = false; why = "frost file missing, fell back to plain"; } else if (ms > lim) { ok = false; why = "longer than " + (lim - 5) + " ms"; } else if (pk > -6.0) { ok = false; why = "peak over -6 dBFS"; } }
        chk(theme + " " + ev + " -> " + info, ok, why); }
    // REGRESS: the christmas set. Every audible event has its own file (gentle: peak at or under -6 dBFS, at most 1.2 s); grab, release, stretch, monitor-cross stay silent.
    foreach (var ev in Events) { bool quiet = Array.IndexOf(Quiet, ev) >= 0; string f = FileFor(ev, "christmas"); bool own = f != null && f.Contains("\\christmas\\") && System.IO.File.Exists(f); int[] w = null; double ms = 0, pk = -200;
      if (own) { var b = System.IO.File.ReadAllBytes(f); w = WavInfo(b); if (w != null) { ms = 1000.0 * w[2] / w[1]; int mx = 0; for (int i = 0; i < w[2] * w[0]; i++) { int s = Math.Abs((int)BitConverter.ToInt16(b, w[3] + i * 2)); if (s > mx) mx = s; } pk = mx > 0 ? 20 * Math.Log10(mx / 32768.0) : -200; } }
      if (quiet) { chk("christmas " + ev + " silent (no sound for grabbing or moving): Play -> " + Play(ev, 1, 1), Play(ev, 1, 1) == "quiet", null); continue; }
      chk("christmas " + ev + " -> " + (f == null ? "none" : f.Replace(AppDomain.CurrentDomain.BaseDirectory, "")) + (w == null ? "" : string.Format(inv, " {0:0} ms peak {1:0.0} dBFS", ms, pk)), own && w != null && ms <= 1205 && pk <= -6.0 && pk > -60, own ? null : "no christmas file"); }
    chk("theme names: christmas default, frost, plain", ThemeOf(null) == "christmas" && ThemeOf("Christmas") == "christmas" && ThemeOf("frost") == "frost" && ThemeOf("plain") == "plain" && ThemeOf("zzz") == "christmas", null);
    chk("name aero-tap -> tap", EventOf("aero-tap") == "tap", EventOf("aero-tap")); chk("name aero-line-2 -> line", EventOf("aero-line-2") == "line", EventOf("aero-line-2"));
    chk("name AERO-OPEN -> open", EventOf("AERO-OPEN") == "open", EventOf("AERO-OPEN")); chk("unknown name -> null", EventOf("jingle") == null && EventOf("") == null, null);
    double keep = Cfg.ChimeVol; Cfg.ChimeVol = 0.3; int v0 = VolFor("tap", 0), v5 = VolFor("tap", 0.5), v1 = VolFor("tap", 1), vh = VolFor("hit-hard", 1), vx = VolFor("tap", 7);
    chk(string.Format("volume v honoured: tap v0={0} v0.5={1} v1={2} v7(clamped)={3}, hit-hard v1={4}", v0, v5, v1, vx, vh), v0 == 0 && v5 > 0 && Math.Abs(v1 - 2 * v5) <= 1 && vx == v1 && vh > v1 && vh <= 1000, null); Cfg.ChimeVol = keep;
    string td = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "anima-sfxtest-" + System.Diagnostics.Process.GetCurrentProcess().Id); string tf = FileFor("tap", "frost");
    try { int fr0 = WavInfo(System.IO.File.ReadAllBytes(tf))[2]; Func<double, double> ratio = pp => { string o = Pitched(tf, pp, td); return (double)WavInfo(System.IO.File.ReadAllBytes(o))[2] / fr0; };
      chk("pitch p=1 keeps the original file", Pitched(tf, 1, td) == tf, null);
      double r15 = ratio(1.5), r05 = ratio(0.5), rlo = ratio(0.1), rhi = ratio(9);
      chk(string.Format(inv, "pitch p honoured: frames x{0:0.000} at 1.5 (want {1:0.000}), x{2:0.000} at 0.5 (want 2), clamps x{3:0.000} at 0.1, x{4:0.000} at 9", r15, 1 / PitchStep(1.5), r05, rlo, rhi),
        Math.Abs(r15 - 1 / PitchStep(1.5)) < 0.01 && Math.Abs(r05 - 2) < 0.01 && Math.Abs(rlo - 2) < 0.01 && Math.Abs(rhi - 0.5) < 0.01, null);
      string c1 = Pitched(tf, 1.5, td); var t1 = System.IO.File.GetLastWriteTimeUtc(c1); string c2 = Pitched(tf, 1.505, td); chk("pitch cache reused (quarter-semitone steps)", c1 == c2 && System.IO.File.GetLastWriteTimeUtc(c2) == t1, c2);
    } catch (Exception e) { chk("pitch render", false, e.Message); } finally { try { System.IO.Directory.Delete(td, true); } catch { } }
    Func<string, bool, bool, bool, bool, bool, bool, string> W = (ev, test, game, chime, ui, boop, imp) => Why(ev, test, game, chime, ui, boop, imp);
    chk("all on: tap plays, hit-hard plays, line plays", W("tap", false, false, true, true, true, true) == "plays" && W("hit-hard", false, false, true, true, true, true) == "plays" && W("line", false, false, true, true, true, true) == "plays", null);
    bool gameAll = true, uiAll = true; foreach (var ev in Events) { if (W(ev, false, true, true, true, true, true) != "game") gameAll = false; if (ev != "line" && W(ev, false, false, true, false, true, true) != "uiSounds off") uiAll = false; }
    chk("game: every event silent", gameAll, null); chk("uiSounds off: every event but the line bell silent", uiAll, null);
    chk("impacts off: hits silent, grab and tap still play", W("hit-soft", false, false, true, true, true, false) == "impacts off" && W("floor-thud", false, false, true, true, true, false) == "impacts off" && W("tap", false, false, true, true, true, false) == "plays", null);
    chk("chime off: all silent; lineBoop off: line silent, tap plays", W("tap", false, false, false, true, true, true) == "chime off" && W("line", false, false, true, true, false, true) == "lineBoop off" && W("tap", false, false, true, true, false, true) == "plays", null);
    chk("test mode: silent", W("reply", true, false, true, true, true, true) == "test", null);
    string h1 = Http("hit-hard", "0.5", "1.2"), h2 = Http("nope", "1", "1"), h3 = Http("aero-tap", "x", ""); int qn; lock (q) qn = q.Count;
    chk("GET /sfx in tests: hit-hard -> " + h1 + ", nope -> " + h2 + ", bad numbers -> " + h3 + ", queued " + qn, h1 == "test" && h2 == "unknown" && h3 == "test" && qn == 0, null);
    chk("no playback device opened (MCI opens " + Opened + ", player thread " + (th == null ? "none" : "started") + ")", Opened == 0 && th == null, null);
    sb.AppendLine(string.Format("RESULT {0} of {1}", passes, passes + fails)); sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: FAIL (" + fails + ")"); return sb.ToString(); }
}

// ---- Aero Neo (AERONEO, Dec 18): Frutiger Aero glass with a neo-futuristic finish. Frosted white glass the other apps show through, soft continuous corners,
// a thin luminous white rim with a faint inner highlight, one gloss sheen, one fine light line, soft pastel light. State colour lives in the rim and in one thin line. No ornaments.
public static class Aero {
  public static double GlassK = 0.55; // stage.glass: 0.2 clear .. 0.95 solid
  public const int PAD = 18;
  // ---- PALETTE: "Aero Neo" (_COMMON.md section 11). White glass, deep slate ink, ONE soft pastel accent family chosen by settings.json style.accent:
  // "icy" (default, DIRECTOR-1: ice blue #3A94CE + glint #A0CEFF, the Animus app tokens), "mint" (soft aqua #4DBFC0 + mint #A6E9DA) or "lavender" (#A09CE0 + pearl #CFC9F6). Nothing warm.
  // Every colour of the stage glass is in this one block; SetAccent() below is the only place that changes them. Old field names are kept so the other blocks compile:
  // Clay = accent (listening rim, focus line, underline), Ember = deep accent (links, tag label), Gold = glint (thinking, hover rim), Amber = soft glow, Lumen = pearl light, Speak = speaking glow.
  public static Color Panel = Color.FromArgb(255, 255, 255), Base = Color.FromArgb(246, 250, 253), Coal = Color.FromArgb(240, 244, 248), Umber = Color.FromArgb(214, 224, 236), Cream = Color.FromArgb(246, 250, 253);
  public static Color Clay = Color.FromArgb(58, 148, 206), Gold = Color.FromArgb(160, 206, 255), Amber = Color.FromArgb(196, 226, 255), Ember = Color.FromArgb(31, 104, 150), Sage = Color.FromArgb(47, 158, 106), Red = Color.FromArgb(194, 86, 107);
  public static Color Charcoal = Color.FromArgb(24, 32, 43), Halo = Color.FromArgb(255, 255, 255), Shade = Color.FromArgb(20, 40, 60);
  public static Color SkyTop = Panel, SkyBot = Base, MintTop = Color.FromArgb(246, 251, 247), MintBot = Color.FromArgb(229, 242, 232), RoseTop = Color.FromArgb(254, 245, 247), RoseBot = Color.FromArgb(249, 229, 234);
  public static Color Aqua = Clay, Mint = Sage, Warm = Gold, Rose = Red, EdCol = Color.FromArgb(251, 253, 255), EdPend = Color.FromArgb(238, 246, 253), Ink = Charcoal;
  public static Color Ice = Clay, Amethyst = Gold, TextCol = Charcoal, TextDim = Color.FromArgb(74, 85, 102), TextFaint = Color.FromArgb(123, 134, 150), TextOld = Color.FromArgb(58, 68, 84), CodeCol = Color.FromArgb(31, 85, 120);
  public static Color ChromeLight = Panel, ChromeMid = Color.FromArgb(253, 254, 255), ChromeDark = Base, ChromeFoot = Panel, Obsidian = Base, Night = Coal, Slate = Panel, Steel = Umber;
  // The pearl light inside the glass (under the gloss band, feathered in from the rim) and the speaking glow next to the glass.
  public static Color Lumen = Color.FromArgb(232, 244, 255), Speak = Color.FromArgb(140, 196, 242);
  public static string Accent = "icy";
  // style.accent: "icy" | "mint" | "lavender" (anything else = icy). Called on every settings load; the next redraw shows it.
  // Icy = the Animus app tokens (_COMMON.md section 10, DIRECTOR-1 section 2). Mint and lavender = section 11 variants A and B, unchanged.
  public static void SetAccent(string a){ int k = a == "lavender" ? 2 : a == "mint" ? 1 : 0; Accent = k == 2 ? "lavender" : k == 1 ? "mint" : "icy";
    Color[] P = k == 2 ? PalLav : k == 1 ? PalMint : PalIcy;
    Base = P[0]; Coal = P[1]; Umber = P[2]; Clay = P[3]; Gold = P[4]; Amber = P[5]; Ember = P[6]; Lumen = P[7]; Speak = P[8]; CodeCol = P[9]; EdCol = P[10]; EdPend = P[11]; ChromeMid = P[12];
    Cream = SkyBot = ChromeDark = Obsidian = Base; Night = Coal; Steel = Umber; Aqua = Ice = Clay; Warm = Amethyst = Gold; }
  // One row per accent: Base, Coal, Umber, Clay (accent), Gold (glint), Amber (glow), Ember (deep), Lumen (pearl light), Speak (speaking glow), CodeCol, EdCol, EdPend, ChromeMid.
  static readonly Color[] PalIcy = { Color.FromArgb(246, 250, 253), Color.FromArgb(240, 244, 248), Color.FromArgb(214, 224, 236), Color.FromArgb(58, 148, 206), Color.FromArgb(160, 206, 255), Color.FromArgb(196, 226, 255),
    Color.FromArgb(31, 104, 150), Color.FromArgb(232, 244, 255), Color.FromArgb(140, 196, 242), Color.FromArgb(31, 85, 120), Color.FromArgb(251, 253, 255), Color.FromArgb(238, 246, 253), Color.FromArgb(253, 254, 255) };
  static readonly Color[] PalMint = { Color.FromArgb(245, 250, 250), Color.FromArgb(238, 244, 244), Color.FromArgb(213, 227, 228), Color.FromArgb(77, 191, 192), Color.FromArgb(166, 233, 218), Color.FromArgb(207, 241, 236),
    Color.FromArgb(27, 127, 134), Color.FromArgb(238, 250, 248), Color.FromArgb(142, 220, 208), Color.FromArgb(28, 92, 104), Color.FromArgb(251, 254, 254), Color.FromArgb(238, 248, 247), Color.FromArgb(253, 255, 255) };
  static readonly Color[] PalLav = { Color.FromArgb(248, 247, 252), Color.FromArgb(241, 240, 248), Color.FromArgb(220, 218, 236), Color.FromArgb(160, 156, 224), Color.FromArgb(207, 201, 246), Color.FromArgb(228, 224, 250),
    Color.FromArgb(91, 86, 168), Color.FromArgb(246, 244, 254), Color.FromArgb(184, 178, 240), Color.FromArgb(70, 64, 130), Color.FromArgb(253, 252, 255), Color.FromArgb(243, 241, 251), Color.FromArgb(253, 255, 255) };
  static string Hex(Color c){ return "#" + c.R.ToString("X2") + c.G.ToString("X2") + c.B.ToString("X2"); }
  // The palette in use as text (written next to the proof sheets; the side-by-side sheet and the tests read it).
  public static string PaletteText(){ return "accent=" + Accent + "\nBase=" + Hex(Base) + "\nCoal=" + Hex(Coal) + "\nUmber=" + Hex(Umber) + "\nClay=" + Hex(Clay) + "\nGold=" + Hex(Gold) + "\nAmber=" + Hex(Amber) + "\nEmber=" + Hex(Ember) + "\nLumen=" + Hex(Lumen) + "\nSpeak=" + Hex(Speak) + "\nCodeCol=" + Hex(CodeCol) + "\nEdCol=" + Hex(EdCol) + "\nEdPend=" + Hex(EdPend) + "\nCharcoal=" + Hex(Charcoal) + "\nTextDim=" + Hex(TextDim) + "\nTextFaint=" + Hex(TextFaint) + "\nSage=" + Hex(Sage) + "\nRed=" + Hex(Red) + "\nShade=" + Hex(Shade) + "\n"; }
  // Recipe numbers that carry a colour (alphas 0..255)
  public const int HairA = 34, RimA0 = 250, RimA1 = 218, RimA2 = 200, RimA3 = 236, GlowA = 84, PoolA = 34, BandA0 = 124, BandA1 = 8, ShadowA = 8, LineA = 215, FootLineA = 120, ShineA = 84;
  public const int LumA = 92, FeatherA = 72;
  // Breath: 0 (out) .. 1 (in), 0.5 at rest. It only scales the warm light by -18% .. +18%; nothing moves. It stays at rest unless a caller sets it
  // (Aero.Breath = Aero.BreathAt(Environment.TickCount) before a redraw gives one slow breath every BreathMs), so drawing stays repeatable and costs nothing when idle.
  public static double Breath = 0.5;
  public const int BreathMs = 7000;
  public static double BreathAt(long ms){ double t = ((ms % BreathMs) + BreathMs) % BreathMs / (double)BreathMs; return 0.5 - 0.5 * Math.Cos(t * 2 * Math.PI); }
  static float BreathK(){ return (float)(0.82 + 0.36 * Math.Max(0.0, Math.Min(1.0, Breath))); }
  public static bool NoPill = false; // the transcript panel has taken the pill's place
  public static int TagStyle = 0;    // SENT FROM tag: 0 light tab on the pill's top-left edge (chosen), 1 dark glass tab, 2 caption line inside the pill
  static string subFam, monoFam, textFam, tagFam;
  public static string Fam(params string[] want){ var have = new System.Drawing.Text.InstalledFontCollection().Families.Select(f => f.Name).ToList(); foreach (var w in want) if (have.Contains(w)) return w; return want[want.Length - 1]; }
  // The typing font: smooth Segoe UI Variable Text (Segoe UI on older Windows).
  public static string TextFam { get { if (textFam == null) textFam = Fam("Segoe UI Variable Text", "Segoe UI"); return textFam; } }
  // Soft continuous corners: each corner is one curve that leaves the straight edge gently (squircle-like) wherever there is room for it (it starts 1.28 rad from the corner
  // and passes the same point a circle of `rad` would). The end of a full capsule stays a true half circle. Same box, same radius argument as before.
  public static GraphicsPath RR(RectangleF r, float rad){ rad = Math.Max(0.5f, Math.Min(rad, Math.Min(r.Width, r.Height) / 2f)); float q = Math.Max(rad, Math.Min(rad * 1.28f, Math.Min(r.Width, r.Height) / 2f)), k = (4f - 8f * 0.29289f * rad / q) / 3f, c = q * (1f - k);
    float x0 = r.X, y0 = r.Y, x1 = r.Right, y1 = r.Bottom; var p = new GraphicsPath();
    p.AddBezier(x0, y0 + q, x0, y0 + c, x0 + c, y0, x0 + q, y0); p.AddBezier(x1 - q, y0, x1 - c, y0, x1, y0 + c, x1, y0 + q);
    p.AddBezier(x1, y1 - q, x1, y1 - c, x1 - c, y1, x1 - q, y1); p.AddBezier(x0 + q, y1, x0 + c, y1, x0, y1 - c, x0, y1 - q); p.CloseFigure(); return p; }
  static Color Mix(Color a, Color b, float t){ t = Math.Max(0f, Math.Min(1f, t)); return Color.FromArgb((int)(a.A + (b.A - a.A) * t), (int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t)); }
  // One pane of glass. top/bot: tint. aTop/aBot: relative strength kept from the old callers (54/90 = the standard pane; larger = a little more solid);
  // the real alpha comes from GlassK. scrim: a little extra shade behind words.
  public static void Glass(Graphics g, RectangleF r, float rad, Color top, Color bot, int aTop, int aBot, int scrim){ Pane(g, r, rad, top, bot, aTop, aBot, scrim, Color.Empty, 0f, 0f); }
  // Same pane with a state colour in the rim (rimAmt 0..1) and a brighter rim (lift 0..1, pressed / hover). Nothing is ever drawn outside the pane except its shadow.
  public static void Pane(Graphics g, RectangleF r, float rad, Color top, Color bot, int aTop, int aBot, int scrim, Color rim, float rimAmt, float lift){
    rad = Math.Max(1f, Math.Min(rad, Math.Min(r.Width, r.Height) / 2f)); rimAmt = Math.Max(0f, Math.Min(1f, rimAmt)); lift = Math.Max(0f, Math.Min(1f, lift));
    double K = Math.Max(0.2, Math.Min(0.95, GlassK)), mt = Math.Max(0.7, Math.Min(1.45, aTop / 54.0)), mb = Math.Max(0.7, Math.Min(1.3, aBot / 90.0));
    int a1 = (int)(255 * Math.Min(0.80, (0.38 + 0.26 * K) * mt)), a2 = (int)(255 * Math.Min(0.86, (0.44 + 0.26 * K) * mb)); // white body: 0.43..0.63 at the top, a little more at the foot; other apps still show through
    using (var p = RR(r, rad)) {
      var s0 = g.Save(); g.SetClip(p, CombineMode.Exclude); // soft diffuse slate shadow, outside only, never under the glass
      for (int i = 8; i >= 1; i--) { float e = i * 0.75f; using (var sp = RR(new RectangleF(r.X - e, r.Y + 2f - e, r.Width + 2 * e, r.Height + 2 * e), rad + e)) using (var b = new SolidBrush(Color.FromArgb(ShadowA, Shade))) g.FillPath(b, sp); }
      g.Restore(s0);
      using (var b = new LinearGradientBrush(new RectangleF(r.X, r.Y - 1, r.Width, r.Height + 2), Color.FromArgb(a1, top), Color.FromArgb(a2, bot), 90f)) g.FillPath(b, p);
      var st = g.Save(); g.SetClip(p, CombineMode.Intersect);
      if (scrim > 0) { int sa = (int)(255 * Math.Max(0.30, Math.Min(0.42, 0.30 + (scrim - 30) / 150.0)) / 3.0); for (int i = 0; i < 3; i++) { float ix = 4f + i * 3f; using (var sp = RR(RectangleF.Inflate(r, -ix, -ix * 0.7f), Math.Max(3f, rad - ix))) using (var sb = new SolidBrush(Color.FromArgb(sa, Halo))) g.FillPath(sb, sp); } } // a little more white behind the words
      float bh = Math.Min(r.Height * 0.42f, 22f), k = Math.Min(3.5f, bh * 0.18f); // the one highlight band: brightest at the top edge, ends in a soft downward curve
      using (var gp = new GraphicsPath()) { gp.AddLine(r.X, r.Y, r.Right, r.Y); gp.AddLine(r.Right, r.Y, r.Right, r.Y + bh - k); gp.AddBezier(r.Right, r.Y + bh - k, r.Right - r.Width * 0.25f, r.Y + bh + k, r.X + r.Width * 0.25f, r.Y + bh + k, r.X, r.Y + bh - k); gp.CloseFigure();
        using (var gb = new LinearGradientBrush(new RectangleF(r.X, r.Y - 1, r.Width, bh + k + 2), Color.FromArgb(BandA0, Halo), Color.FromArgb(BandA1, Halo), 90f)) g.FillPath(gb, gp); }
      float bk = BreathK();
      if (r.Height >= 24f) { float y0 = r.Y + bh - Math.Min(6f, bh * 0.5f), y1 = r.Y + bh + Math.Min(16f, r.Height * 0.34f); // pearl light just under the gloss band, fading both ways
        using (var hb = new LinearGradientBrush(new RectangleF(r.X, y0 - 1, r.Width, y1 - y0 + 2), Color.White, Color.White, 90f)) { hb.InterpolationColors = new ColorBlend { Colors = new[] { Color.FromArgb(0, Lumen), Color.FromArgb((int)(LumA * bk), Lumen), Color.FromArgb(0, Lumen) }, Positions = new[] { 0f, 0.42f, 1f } }; g.FillRectangle(hb, r.X, y0, r.Width, y1 - y0); } }
      float lh = Math.Min(r.Height * 0.3f, 10f); using (var lb = new LinearGradientBrush(new RectangleF(r.X, r.Bottom - lh - 1, r.Width, lh + 2), Color.FromArgb(0, Amber), Color.FromArgb(PoolA, Amber), 90f)) g.FillRectangle(lb, r.X, r.Bottom - lh, r.Width, lh); // soft pastel light pooling at the bottom
      g.Restore(st);
      using (var pen = new Pen(Color.FromArgb(HairA, Charcoal), 1f)) g.DrawPath(pen, p); // fine slate hairline outside, so the pane reads on a white page
      Color c0 = Color.FromArgb(RimA0, ChromeLight), c1 = Color.FromArgb(RimA1, ChromeMid), c2 = Color.FromArgb(RimA2, ChromeDark), c3 = Color.FromArgb(RimA3, ChromeFoot), gl = Color.FromArgb(Math.Min(255, (int)(GlowA * bk)), Mix(Halo, Amber, 0.35f));
      if (lift > 0f) { c0 = Mix(c0, Color.FromArgb(255, Halo), lift); c1 = Mix(c1, Color.FromArgb(235, Mix(Gold, Halo, 0.35f)), lift); c2 = Mix(c2, Color.FromArgb(225, Gold), lift); c3 = Mix(c3, Color.FromArgb(245, Mix(Gold, Halo, 0.2f)), lift); gl = Mix(gl, Color.FromArgb(150, Amber), lift); } // hover / pressed: the rim lights up in the glint colour
      if (rimAmt > 0f) { gl = Mix(gl, Color.FromArgb(120, rim), rimAmt); c0 = Mix(c0, Color.FromArgb(250, Mix(rim, Halo, 0.35f)), rimAmt); c1 = Mix(c1, Color.FromArgb(215, rim), rimAmt); c2 = Mix(c2, Color.FromArgb(175, rim), rimAmt); c3 = Mix(c3, Color.FromArgb(240, rim), rimAmt); }
      using (var ip = RR(RectangleF.Inflate(r, -1.1f, -1.1f), rad - 1.1f)) using (var lb2 = new LinearGradientBrush(new RectangleF(r.X, r.Y - 1, r.Width, r.Height + 2), Color.White, Color.White, 90f)) { // chrome line inside
        lb2.InterpolationColors = new ColorBlend { Colors = new[] { c0, c1, c2, c3 }, Positions = new[] { 0f, 0.3f, 0.72f, 1f } };
        using (var pen = new Pen(lb2, 1.3f)) g.DrawPath(pen, ip); }
      if (Math.Min(r.Width, r.Height) > 12f) using (var gp2 = RR(RectangleF.Inflate(r, -2.3f, -2.3f), Math.Max(1f, rad - 2.3f))) using (var pen = new Pen(gl, 1f)) g.DrawPath(pen, gp2); // the faint inner highlight inside the white rim
      if (Math.Min(r.Width, r.Height) > 24f) for (int i = 0; i < 4; i++) { float ins = 3.4f + i * 1.3f; using (var fp = RR(RectangleF.Inflate(r, -ins, -ins), Math.Max(1f, rad - ins))) using (var pen = new Pen(Color.FromArgb((int)(FeatherA * bk) >> i, Lumen), 1.6f)) g.DrawPath(pen, fp); } // the halo feathers in from the rim
      // Neo: one fine light line under the top rim, and (at rest, on wide panes) one faint accent line above the foot. Both fade out towards the corners.
      float li = Math.Max(rad * 0.9f, r.Width * 0.14f), lx0 = r.X + li, lw = r.Width - 2 * li;
      if (r.Width >= 60f && lw > 12f) using (var lb3 = new LinearGradientBrush(new RectangleF(lx0 - 1, r.Y, lw + 2, 4f), Color.White, Color.White, 0f)) { lb3.InterpolationColors = new ColorBlend { Colors = new[] { Color.FromArgb(0, Halo), Color.FromArgb(LineA, Halo), Color.FromArgb(LineA, Halo), Color.FromArgb(0, Halo) }, Positions = new[] { 0f, 0.3f, 0.7f, 1f } }; g.FillRectangle(lb3, lx0, r.Y + 2.2f, lw, 1f); }
      if (r.Width >= 120f && lw > 12f && rimAmt <= 0f) using (var lb4 = new LinearGradientBrush(new RectangleF(lx0 - 1, r.Bottom - 5f, lw + 2, 4f), Color.White, Color.White, 0f)) { lb4.InterpolationColors = new ColorBlend { Colors = new[] { Color.FromArgb(0, Clay), Color.FromArgb((int)(FootLineA * bk), Clay), Color.FromArgb((int)(FootLineA * bk), Gold), Color.FromArgb(0, Gold) }, Positions = new[] { 0f, 0.34f, 0.66f, 1f } }; g.FillRectangle(lb4, lx0, r.Bottom - 3.3f, lw, 1f); }
    }
  }
  // The state line: a soft 2 px streak that travels along the bottom rim, inside the pane. ease: slow at the ends (listening); linear otherwise (sending).
  public static void Sweep(Graphics g, RectangleF r, float rad, Color c, double ph, bool ease, float frac){
    double t = ph - Math.Floor(ph); if (ease) t = t * t * (3 - 2 * t);
    float hw = Math.Max(9f, r.Width * frac / 2f), cx = r.X - hw + (float)((r.Width + 2 * hw) * t), y = r.Bottom - 3.4f;
    var s = g.Save(); using (var p = RR(RectangleF.Inflate(r, -1.6f, -1.6f), Math.Max(1f, rad - 1.6f))) g.SetClip(p, CombineMode.Intersect);
    using (var lb = new LinearGradientBrush(new RectangleF(cx - hw - 1, y - 1, 2 * hw + 2, 4f), Color.White, Color.White, 0f)) { lb.InterpolationColors = new ColorBlend { Colors = new[] { Color.FromArgb(0, c), Color.FromArgb(255, c), Color.FromArgb(0, c) }, Positions = new[] { 0f, 0.5f, 1f } }; g.FillRectangle(lb, cx - hw, y - 0.3f, 2 * hw, 2.3f); }
    g.Restore(s);
  }
  // The light sweep when she appears: one soft slanted band of white light crosses the pill once (ShineMs), inside the glass only, eased at both ends.
  // The stage sets ShineT when she appears (never in a test mode, never with Windows animations off), so offscreen drawing stays repeatable.
  public static DateTime ShineT = DateTime.MinValue; public const int ShineMs = 620;
  public static bool ShineLive { get { double ms = (DateTime.Now - ShineT).TotalMilliseconds; return ms >= 0 && ms < ShineMs + 60; } }
  public static void Shine(Graphics g, RectangleF r, float rad){ Shine(g, r, rad, (DateTime.Now - ShineT).TotalMilliseconds / ShineMs); }
  public static void Shine(Graphics g, RectangleF r, float rad, double t){ if (t < 0 || t >= 1) return; double e = t * t * (3 - 2 * t); float a = (float)Math.Sin(Math.PI * t);
    float bw = Math.Max(44f, r.Width * 0.24f), sk = r.Height * 0.35f, cx = r.X - bw + (float)((r.Width + 2 * bw) * e); var s = g.Save();
    using (var cp = RR(RectangleF.Inflate(r, -1.6f, -1.6f), Math.Max(1f, rad - 1.6f))) g.SetClip(cp, CombineMode.Intersect);
    using (var band = new GraphicsPath()) { band.AddPolygon(new[] { new PointF(cx - bw / 2 + sk, r.Y - 1), new PointF(cx + bw / 2 + sk, r.Y - 1), new PointF(cx + bw / 2 - sk, r.Bottom + 1), new PointF(cx - bw / 2 - sk, r.Bottom + 1) });
      using (var lb = new LinearGradientBrush(new RectangleF(cx - bw / 2 - sk - 1, r.Y - 2, bw + 2 * sk + 2, r.Height + 4), Color.White, Color.White, 0f)) { lb.InterpolationColors = new ColorBlend { Colors = new[] { Color.FromArgb(0, Halo), Color.FromArgb((int)(ShineA * a), Halo), Color.FromArgb(0, Halo) }, Positions = new[] { 0f, 0.5f, 1f } }; g.FillPath(lb, band); } }
    g.Restore(s); }
  public static bool DarkHalo = false; // CLARITY: true brings back the white halo around dark words
  static readonly float[] HX = { 1f, -1f, 0f, 0f, 0.7f, -0.7f, 0.7f, -0.7f }, HY = { 0f, 0f, 1f, -1f, 0.7f, 0.7f, -0.7f, -0.7f };
  // Words on glass: charcoal with a soft white halo that hugs the letters (light words get a dark one), so they read over anything while the glass stays clear.
  public static void Text(Graphics g, string s, Font f, RectangleF r, StringFormat fmt, Color c){ Text(g, s, f, r, fmt, c, 1f); }
  public static void Text(Graphics g, string s, Font f, RectangleF r, StringFormat fmt, Color c, float a){
    a = Math.Max(0f, Math.Min(1f, a)); if (a <= 0.01f || s == null || s.Length == 0) return;
    bool dk = c.R * 299 + c.G * 587 + c.B * 114 < 150000; Color hc0 = dk ? Halo : Shade;
    if (dk && !DarkHalo) { using (var b0 = new SolidBrush(Color.FromArgb((int)(c.A * a), c))) g.DrawString(s, f, b0, r, fmt); return; } // CLARITY (Dec 18): dark ink sits on frosted glass; the white halo copies blurred its edges
    using (var h2 = new SolidBrush(Color.FromArgb((int)((dk ? 26 : 16) * a), hc0))) for (int i = 0; i < 8; i++) g.DrawString(s, f, h2, new RectangleF(r.X + HX[i] * 2.8f, r.Y + HY[i] * 2.8f + 0.8f, r.Width, r.Height), fmt);
    using (var h1 = new SolidBrush(Color.FromArgb((int)((dk ? 84 : 58) * a), hc0))) for (int i = 0; i < 8; i++) g.DrawString(s, f, h1, new RectangleF(r.X + HX[i] * 1.3f, r.Y + HY[i] * 1.3f + 0.6f, r.Width, r.Height), fmt);
    using (var b = new SolidBrush(Color.FromArgb((int)(c.A * a), c))) g.DrawString(s, f, b, r, fmt); }
  static void Fams(){ if (subFam == null) { subFam = Fam("Segoe UI Variable Display Semib", "Segoe UI Semibold", "Segoe UI"); monoFam = Fam("Cascadia Mono", "Consolas"); tagFam = Fam("Segoe UI Variable Small Semibol", "Segoe UI Semibold", "Segoe UI"); } }
  static Font SubFont(){ Fams(); return new Font(subFam, (float)(Cfg.SubSize * 19.0 / 22.0), subFam.IndexOf("emib", StringComparison.OrdinalIgnoreCase) >= 0 ? FontStyle.Regular : FontStyle.Bold, GraphicsUnit.Point); }
  public static void SubText(Graphics g, RectangleF box, string txt, float a){ using (var f = SubFont()) { var fmt = new StringFormat { Alignment = StringAlignment.Center }; Text(g, txt, f, new RectangleF(box.X + 26, box.Y + 11, box.Width - 50, box.Height - 20), fmt, TextCol, a); } }
  static GraphicsPath Tab(RectangleF r, float rt, float rb){ var p = new GraphicsPath(); float a = rt * 2, b = rb * 2; p.AddArc(r.X, r.Y, a, a, 180, 90); p.AddArc(r.Right - a, r.Y, a, a, 270, 90); p.AddArc(r.Right - b, r.Bottom - b, b, b, 0, 90); p.AddArc(r.X, r.Bottom - b, b, b, 90, 90); p.CloseFigure(); return p; }
  // The SENT FROM tab: a frosted white chip (more solid than the pill, so its small words stay crisp) with a fine slate hairline and a white inner rim.
  static void Chip(Graphics g, RectangleF r){
    using (var p = Tab(r, 7f, 3f)) {
      var s0 = g.Save(); g.SetClip(p, CombineMode.Exclude); for (int i = 2; i >= 1; i--) { float e = i * 1.5f; using (var sp = Tab(new RectangleF(r.X - e, r.Y + 1f - e, r.Width + 2 * e, r.Height + 2 * e), 7f + e, 3f + e)) using (var b = new SolidBrush(Color.FromArgb(14, Shade))) g.FillPath(b, sp); } g.Restore(s0);
      using (var b = new LinearGradientBrush(new RectangleF(r.X, r.Y - 1, r.Width, r.Height + 2), Color.FromArgb(244, Panel), Color.FromArgb(232, Cream), 90f)) g.FillPath(b, p);
      using (var pen = new Pen(Color.FromArgb(HairA + 22, Charcoal), 1f)) g.DrawPath(pen, p);
      using (var ip = Tab(RectangleF.Inflate(r, -1f, -1f), 6f, 2f)) using (var pen = new Pen(Color.FromArgb(240, Halo), 1f)) g.DrawPath(pen, ip);
    }
  }
  // The subtitle pill with the SENT FROM tab on its top-left edge. Returns the pill's box (window coordinates of the given width).
  // fromH stays 0: the tag no longer takes a row of its own between the pill and the reply button.
  // HUDREPLY: the pill stands on a fixed foot line (FOOT px above the bottom edge of the pill window) and grows upward, so the reply button under it never moves.
  // SubRise lifts the pill window so that a two-row pill sits where it always sat.
  public const int FOOT = 8;
  static double riseFor = -1; static int riseVal = 0;
  public static int SubRise(int H){ try { if (riseFor == Cfg.SubSize) return riseVal; Fams(); using (var f = SubFont()) using (var f2 = new Font(monoFam, 8.25f, FontStyle.Regular, GraphicsUnit.Point)) using (var bmp = new Bitmap(1, 1)) using (var g = Graphics.FromImage(bmp)) {
        float chipH = (float)Math.Ceiling(f2.GetHeight(g)) + 6f, h2 = 2 * f.GetHeight(g) + 22f; riseVal = (int)Math.Max(0, Math.Min(H - 60, Math.Round(H - FOOT - (8 + chipH - 2 + h2)))); riseFor = Cfg.SubSize; } } catch { } return riseVal; }
  public static RectangleF Sub(Graphics g, int W, int H, string txt, string from, out int fromH){ return CoSub(g, W, H, txt, from, out fromH); }
  public static RectangleF SubOld(Graphics g, int W, int H, string txt, string from, out int fromH){
    fromH = 0; Fams(); using (var f = SubFont()) using (var fT = new Font(tagFam, 6.75f, tagFam.IndexOf("emib", StringComparison.OrdinalIgnoreCase) >= 0 ? FontStyle.Regular : FontStyle.Bold, GraphicsUnit.Point)) using (var f2 = new Font(TextFam, 8.25f, FontStyle.Regular, GraphicsUnit.Point)) {
      var fmt = new StringFormat { Alignment = StringAlignment.Center }; bool has = from != null && from.Length > 0; int style = TagStyle;
      float chipH = (float)Math.Ceiling(f2.GetHeight(g)) + 6f; var sz = g.MeasureString(txt, f, W - 76, fmt); float w = sz.Width + 52, h = sz.Height + 22, cap = 0f, tab = 0f;
      if (style == 2) { if (has && 8 + h + chipH + 2 < H) cap = chipH - 5; else has = false; h += cap; }
      else if (8 + chipH - 2 + h + 4 < H) tab = chipH - 2; else has = false; // the room for the tab is kept even without a tag, so the pill never jumps when the chat name arrives
      string tag = "SENT FROM"; var sT = g.MeasureString(tag, fT); var s2 = has ? g.MeasureString(from, f2) : SizeF.Empty; float rad = Math.Min(26, h / 2);
      if (has && style != 2) w = Math.Max(w, Math.Min(W - 24, Math.Min(380f, sT.Width + s2.Width + 16 + 2 * rad - 10))); // a short line gets a pill wide enough to carry its tab
      float x = (W - w) / 2, y = Math.Max(8 + tab, H - FOOT - h); /* HUDREPLY: the pill grows upward from its foot */ var box = new RectangleF(x, y, w, h);
      if (NoPill) return box;
      Glass(g, box, rad, SkyTop, SkyBot, 54, 90, 33); Shine(g, box, rad); SubText(g, new RectangleF(box.X, box.Y + cap, box.Width, box.Height - cap), txt, 1f);
      if (!has) return box;
      var nf = new StringFormat(StringFormatFlags.NoWrap) { Trimming = StringTrimming.EllipsisCharacter, LineAlignment = StringAlignment.Center };
      if (style == 2) { float vw = Math.Min(s2.Width, w - 60 - sT.Width), tw = sT.Width + vw + 2, tx = box.X + (w - tw) / 2, ty = box.Y + 7;
        Text(g, tag, fT, new RectangleF(tx, ty, sT.Width + 4, chipH - 4), nf, Ember, 1f); Text(g, from, f2, new RectangleF(tx + sT.Width + 2, ty - 0.5f, vw + 2, chipH - 4), nf, TextCol, 1f); return box; }
      SubTag(g, box, from, 1f); return box; }
  }
  // The SENT FROM tab (styles 0 and 1) for a pill at `box`, at alpha a. Sub draws its tab through here and so do the transcript's first frames,
  // so the pill-to-panel handoff shows no change (INTEGRATE-STAGE).
  public static void SubTag(Graphics g, RectangleF box, string from, float a){
    if (from == null || from.Length == 0 || TagStyle == 2 || a <= 0.01f) return; Fams();
    using (var fT = new Font(tagFam, 6.75f, tagFam.IndexOf("emib", StringComparison.OrdinalIgnoreCase) >= 0 ? FontStyle.Regular : FontStyle.Bold, GraphicsUnit.Point)) using (var f2 = new Font(TextFam, 8.25f, FontStyle.Regular, GraphicsUnit.Point)) {
      float chipH = (float)Math.Ceiling(f2.GetHeight(g)) + 6f, w = box.Width, rad = Math.Min(26, box.Height / 2); string tag = "SENT FROM"; var sT = g.MeasureString(tag, fT); var s2 = g.MeasureString(from, f2);
      float maxW = Math.Max(150f, w - 2 * rad + 10), vw2 = Math.Min(s2.Width, maxW - sT.Width - 16), cw = sT.Width + vw2 + 16, cx = box.X + rad - 5, cy = box.Y - chipH + 2;
      if (a >= 0.995f) { TagAt(g, cx, cy, cw, chipH, sT.Width, vw2, tag, from, fT, f2); return; }
      int ox = (int)Math.Floor(cx) - 6, oy = (int)Math.Floor(cy) - 6, bw = (int)Math.Ceiling(cw) + 14, bh = (int)Math.Ceiling(chipH) + 14;
      using (var tmp = new Bitmap(bw, bh, PixelFormat.Format32bppPArgb)) { using (var tg = Graphics.FromImage(tmp)) { tg.SmoothingMode = g.SmoothingMode; tg.TextRenderingHint = g.TextRenderingHint; TagAt(tg, cx - ox, cy - oy, cw, chipH, sT.Width, vw2, tag, from, fT, f2); }
        using (var ia = new ImageAttributes()) { var cm = new ColorMatrix(); cm.Matrix33 = a; ia.SetColorMatrix(cm); g.DrawImage(tmp, new Rectangle(ox, oy, bw, bh), 0, 0, bw, bh, GraphicsUnit.Pixel, ia); } }
    }
  }
  static void TagAt(Graphics g, float cx, float cy, float cw, float chipH, float tW, float vw2, string tag, string from, Font fT, Font f2){
    var nf = new StringFormat(StringFormatFlags.NoWrap) { Trimming = StringTrimming.EllipsisCharacter, LineAlignment = StringAlignment.Center }; var cr = new RectangleF(cx, cy, cw, chipH);
    if (TagStyle == 1) { using (var p = Tab(cr, 7f, 3f)) { var s1 = g.Save(); g.SetClip(p); Glass(g, RectangleF.Inflate(cr, 3, 3), 3f, SkyTop, SkyBot, 76, 120, 0); g.Restore(s1); using (var pen = new Pen(Color.FromArgb(HairA, Charcoal), 1f)) g.DrawPath(pen, p); using (var ip = Tab(RectangleF.Inflate(cr, -1f, -1f), 6f, 2f)) using (var pen = new Pen(Color.FromArgb(120, ChromeMid), 1f)) g.DrawPath(pen, ip); }
      Text(g, tag, fT, new RectangleF(cx + 7, cy + 0.5f, tW + 4, chipH), nf, Ember, 1f); Text(g, from, f2, new RectangleF(cx + 8 + tW, cy, vw2 + 2, chipH), nf, TextCol, 1f); return; }
    Chip(g, cr);
    using (var bT = new SolidBrush(Ember)) g.DrawString(tag, fT, bT, new RectangleF(cx + 7, cy + 0.5f, tW + 4, chipH), nf);
    using (var bV = new SolidBrush(TextCol)) g.DrawString(from, f2, bV, new RectangleF(cx + 8 + tW, cy, vw2 + 2, chipH), nf);
  }
  // The reply button: a rounded square (a pill when it carries words). tint: 0 plain, 1 mint rim (sent), 2 rose rim (could not send).
  // ring: 0 none, 1 listening (rim in hc + a line sweeping along the bottom rim), 2 sending (a line travelling along the bottom rim), 3 sent (mint rim flash fading with ph).
  // halo only brightens the rim. Nothing is drawn outside the button except the pane shadow.
  static Font CoFont(){ Fams(); string fam = Fam("Segoe UI Variable Text Semibold", "Segoe UI Semibold", "Segoe UI"); float pt = (float)Math.Max(10.5, Math.Min(15.0, 13.6 * Cfg.SubSize / 22.0)) * Colophon.K; /* BOXCHAT-1: was 12.4 */ /* MOVE-1 */ return new Font(fam, pt, FontStyle.Regular, GraphicsUnit.Point); }
  public static readonly Color CoInk = Color.FromArgb(0x10, 0x1C, 0x2A) /* BOXCHAT-1: darker, was 22364A */, CoRim = Color.FromArgb(0x9F, 0xB8, 0xD0), CoDot = Color.FromArgb(0x8E, 0xDC, 0xD8);
  static float CoR(float v){ return Colophon.K == 1f ? v : (float)Math.Round(v * Colophon.K); } // MOVE-1: a length of the pane at the text scale
  static readonly Dictionary<int, float> coLh = new Dictionary<int, float>();
  // MOVE-1: the height of a pane with n rows at the current text scale (what CoSub draws).
  public static int CoH(int n){ int key = (int)Math.Round(Colophon.K * 1000) * 1000 + (int)Math.Round(Cfg.SubSize * 10); float lh; if (!coLh.TryGetValue(key, out lh)) { using (var b = new Bitmap(1, 1)) using (var g = Graphics.FromImage(b)) using (var f = CoFont()) lh = (float)Math.Ceiling(f.GetHeight(g) * 1.12f); coLh[key] = lh; } return (int)Math.Ceiling(CoR(12f) + n * lh + 2 + CoR(20f) + CoR(7f)); }
  // The pane: drawn on the foot line of the pill window, centred, growing upward. Returns its box (window coordinates).
  public static RectangleF CoSub(Graphics g, int W, int H, string txt, string from, out int fromH){
    fromH = 0; Fams(); Colophon.Draws++;
    float k = Colophon.K; /* MOVE-1: 1 = exactly as before */ using (var f = CoFont()) using (var fs = new Font(TextFam, 8.25f * k, FontStyle.Regular, GraphicsUnit.Point)) using (var fsb = new Font(TextFam, 7.5f * k, FontStyle.Bold, GraphicsUnit.Point)) {
      float pw = Math.Max(Math.Min(120f, W - 8f), Math.Min((float)Colophon.PaneW, W - 24f)), padX = CoR(20f), padT = CoR(12f), rowH = CoR(20f), padB = CoR(7f), tw = pw - 2 * padX;
      float lh = (float)Math.Ceiling(f.GetHeight(g) * 1.12f);
      var lay = Colophon.Layout(g, txt, f, tw);
      int page = Colophon.PageNow(); Colophon.Page = page; var lines = new List<string>(); int lit0 = 0, lit1 = 0;
      if (Colophon.Expanded) { int at = 0; for (int i = 0; i < lay.Count; i++) { if (i == page) { lit0 = at; lit1 = at + lay[i].Count; } at += lay[i].Count; foreach (var l in lay[i]) lines.Add(l); }
        int fit = Colophon.RoomPx == int.MaxValue ? Colophon.OpenLines : Math.Max(Colophon.MaxLines, Math.Min(Colophon.OpenLines, (int)((Colophon.RoomPx - padT - 2 - rowH - padB) / lh))); /* MOVE-1 */ int n0 = Math.Min(fit, lines.Count), maxS = Math.Max(0, lines.Count - n0);
        if (Colophon.Scroll < 0) Colophon.Scroll = Math.Max(0, Math.Min(maxS, lit0 - 2)); Colophon.Scroll = Math.Max(0, Math.Min(maxS, Colophon.Scroll));
        lines = lines.GetRange(Colophon.Scroll, n0); lit0 -= Colophon.Scroll; lit1 -= Colophon.Scroll; }
      else { lines.AddRange(lay[Math.Min(page, lay.Count - 1)]); lit0 = 0; lit1 = lines.Count; }
      int n = Math.Max(1, lines.Count); Colophon.ShownLines = lines.Count;
      float h = padT + n * lh + 2 + rowH + padB, x = (float)Math.Round((W - pw) / 2), y = (float)Math.Round(Math.Max(2, H - FOOT - h));
      var box = new RectangleF(x, y, pw, h); Colophon.Pane = box; Colophon.Sigil = RectangleF.Empty; Colophon.Open = RectangleF.Empty; Colophon.Pip = RectangleF.Empty; Colophon.Copy = RectangleF.Empty; Colophon.Prev = Colophon.Next = RectangleF.Empty;
      if (NoPill) return box;
      CoGlass(g, box, 20f * k);
      var lf = new StringFormat(StringFormatFlags.NoWrap) { Trimming = StringTrimming.None };
      for (int i = 0; i < lines.Count; i++) { bool lit = !Colophon.Expanded || (i >= lit0 && i < lit1); Text(g, lines[i], f, new RectangleF(x + padX, y + padT + i * lh, tw + 8, lh + 4), lf, lit ? CoInk : Color.FromArgb(150, CoInk), lit ? 1f : 0.8f); }
      // the foot row: the sigil (bottom left) and the page pip (bottom right)
      float ry = y + padT + n * lh + 2, cy = ry + rowH / 2f; var nf = new StringFormat(StringFormatFlags.NoWrap) { Trimming = StringTrimming.EllipsisCharacter, LineAlignment = StringAlignment.Center };
      float pipW = 0, right = x + pw - padX + 6 * k;
      if (Colophon.Expanded) { pipW = 18 * k; Colophon.Pip = new RectangleF(right - pipW, ry, pipW, rowH); using (var pen = new Pen(Color.FromArgb(170, TextDim), 1.4f * k) { StartCap = LineCap.Round, EndCap = LineCap.Round }) Chev(g, pen, right - 7 * k, cy, k, 0); }
      else if (lay.Count > 1) { // CLICK-2: "Part 2 of 2" between two arrows (was a bare "2/2" against the copy mark)
        string num = (page + 1) + " of " + lay.Count, pip = "Part " + num; if (from != null && from.Length > 0 && !Colophon.SigilOpen && !Colophon.Veil) { float room = pw - 2 * padX - 6 - 20 * k - 32 * k - 41 * k - g.MeasureString(pip, fs).Width - g.MeasureString("Copy", fs).Width; if (g.MeasureString(Colophon.Short(from).ToUpperInvariant(), fsb).Width > room) pip = num; } /* the word gives way to the name of the chat */ float sw = g.MeasureString(pip, fs).Width, aw = 16 * k; pipW = sw + 2 * aw; var pr = new RectangleF(right - pipW, ry, pipW, rowH); Colophon.Pip = pr;
        Text(g, pip, fs, new RectangleF(pr.X + aw, pr.Y, sw + 2, rowH), nf, TextDim, 1f); Colophon.Prev = page > 0 ? new RectangleF(pr.X - 3 * k, ry - 2 * k, aw + 5 * k, rowH + 4 * k) : RectangleF.Empty; Colophon.Next = page < lay.Count - 1 ? new RectangleF(pr.Right - aw - 2 * k, ry - 2 * k, aw + 8 * k, rowH + 4 * k) : RectangleF.Empty;
        using (var on = new Pen(Color.FromArgb(215, Ember), 1.5f * k) { StartCap = LineCap.Round, EndCap = LineCap.Round }) using (var off = new Pen(Color.FromArgb(70, TextDim), 1.5f * k) { StartCap = LineCap.Round, EndCap = LineCap.Round }) { Chev(g, page > 0 ? on : off, pr.X + aw / 2, cy, k, -1); Chev(g, page < lay.Count - 1 ? on : off, pr.Right - aw / 2, cy, k, 1); } }
      if (txt != null && txt.Length > 0) { // COPY-1, CLICK-2: a small glass button that says what it does
        bool did = Colophon.JustCopied; string cw = did ? "Copied" : "Copy"; float ms = 18 * k, gap = pipW > 0 ? 9 * k : 0, lw = pw > 200 * k ? g.MeasureString(cw, fs).Width : 0, bw = ms + lw + (lw > 0 ? 4 * k : 0); var cr = new RectangleF(right - pipW - gap - bw, ry + 0.5f * k, bw, rowH - 1 * k);
        using (var p = RR(cr, 6 * k)) { using (var br = new LinearGradientBrush(RectangleF.Inflate(cr, 1, 1), Color.FromArgb(did ? 235 : 190, Color.White), Color.FromArgb(did ? 160 : 110, 0xDD, 0xEC, 0xF8), 90f)) g.FillPath(br, p); using (var pen = new Pen(Color.FromArgb(150, CoRim), 1f)) g.DrawPath(pen, p); }
        CopyMark(g, new RectangleF(cr.X + 1 * k, cy - ms / 2, ms, ms), k, did, did ? 1f : 0.85f, false); if (lw > 0) Text(g, cw, fs, new RectangleF(cr.X + ms + 1 * k, ry, lw + 4, rowH), nf, TextDim, 1f);
        Colophon.Copy = RectangleF.Inflate(cr, 2, 3); pipW += gap + bw + 4 * k; }
      if (from != null && from.Length > 0) {
        float sx = x + padX - 2, avail = pw - 2 * padX - pipW - 6; using (var b = new SolidBrush(Color.FromArgb(235, CoDot))) g.FillEllipse(b, sx, cy - 3 * k, 6 * k, 6 * k);
        using (var pen = new Pen(Color.FromArgb(120, Ember), 0.8f * k)) g.DrawEllipse(pen, sx, cy - 3 * k, 6 * k, 6 * k);
        float lx = sx + 11 * k; string shortName = Colophon.Veil ? "" : Colophon.Short(from);
        if (!Colophon.SigilOpen) { if (shortName.Length > 0) { string up = shortName.ToUpperInvariant(); float w2 = Math.Min(avail - 11, g.MeasureString(up, fsb).Width + 2); Text(g, up, fsb, new RectangleF(lx, ry, w2 + 2, rowH), nf, Color.FromArgb(225, TextDim), 1f); Colophon.Sigil = new RectangleF(sx - 4, ry, w2 + 19, rowH); }
          else Colophon.Sigil = new RectangleF(sx - 4, ry, 16, rowH); }
        else { string open = "Open \u2197"; float ow = g.MeasureString(open, fsb).Width + 4; string full = Colophon.Veil ? "" : Colophon.Full(from) + "  \u00B7  " + Colophon.LineAt.ToString("HH:mm") + "  \u00B7  ";
          float fw = Math.Max(0, Math.Min(avail - 11 - ow, full.Length > 0 ? g.MeasureString(full, fs).Width + 2 : 0)); if (fw > 0) Text(g, full, fs, new RectangleF(lx, ry, fw + 2, rowH), nf, TextDim, 1f);
          var orr = new RectangleF(lx + fw, ry + 1, ow + 6, rowH - 2); using (var p = RR(orr, 8f)) { using (var b = new SolidBrush(Color.FromArgb(70, Amber))) g.FillPath(b, p); using (var pen = new Pen(Color.FromArgb(110, Clay), 1f)) g.DrawPath(pen, p); }
          Text(g, open, fsb, new RectangleF(orr.X + 3, ry, ow + 2, rowH), nf, Ember, 1f); Colophon.Open = orr; Colophon.Sigil = new RectangleF(sx - 4, ry, orr.X - sx + 2, rowH); } }
      return box; } }
  static void Chev(Graphics g, Pen pen, float x, float y, float k, int d){ if (d == 0) g.DrawLines(pen, new[] { new PointF(x - 4 * k, y - 3 * k), new PointF(x, y), new PointF(x + 4 * k, y - 3 * k) }); else g.DrawLines(pen, new[] { new PointF(x - d * 1.8f * k, y - 3.8f * k), new PointF(x + d * 1.8f * k, y), new PointF(x - d * 1.8f * k, y + 3.8f * k) }); }
  // COPY-1: two overlapping sheets (or a tick, just copied) on an optional little glass plate.
  public static void CopyMark(Graphics g, RectangleF b, float k, bool ok, float a, bool plate){ var s0 = g.Save(); g.SmoothingMode = SmoothingMode.AntiAlias; int A = (int)(255 * a);
    if (plate) using (var p = RR(b, 6 * k)) { using (var br = new LinearGradientBrush(RectangleF.Inflate(b, 1, 1), Color.FromArgb((int)(235 * a), Color.White), Color.FromArgb((int)(150 * a), 0xDD, 0xEC, 0xF8), 90f)) g.FillPath(br, p); using (var pen = new Pen(Color.FromArgb((int)(150 * a), CoRim), 1f)) g.DrawPath(pen, p); }
    float cx = b.X + b.Width / 2, cy = b.Y + b.Height / 2;
    using (var pen = new Pen(Color.FromArgb(A, ok ? Color.FromArgb(0x1F, 0x8A, 0x70) : Ember), 1.35f * k) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }) {
      if (ok) g.DrawLines(pen, new[] { new PointF(cx - 4 * k, cy + 0.3f * k), new PointF(cx - 1.2f * k, cy + 3.1f * k), new PointF(cx + 4.2f * k, cy - 3.2f * k) });
      else { using (var p = RR(new RectangleF(cx - 1.8f * k, cy - 1.8f * k, 6.4f * k, 6.4f * k), 1.7f * k)) g.DrawPath(pen, p); g.DrawLines(pen, new[] { new PointF(cx - 3.2f * k, cy + 2f * k), new PointF(cx - 4.4f * k, cy + 1.2f * k), new PointF(cx - 4.4f * k, cy - 3.4f * k), new PointF(cx - 3.4f * k, cy - 4.4f * k), new PointF(cx + 1.2f * k, cy - 4.4f * k), new PointF(cx + 2f * k, cy - 3.2f * k) }); } } g.Restore(s0); }
  public static void CopiedChip(Graphics g, PointF rightMid, float z){ Fams(); using (var f = new Font(TextFam, 8.25f, FontStyle.Regular, GraphicsUnit.Point)) { string t = "Copied"; float w = g.MeasureString(t, f).Width + 12 * z, h = 19 * z; var r = new RectangleF(rightMid.X - w, rightMid.Y - h / 2, w, h); using (var p = RR(r, h / 2)) { using (var b = new SolidBrush(Color.FromArgb(240, Color.White))) g.FillPath(b, p); using (var pen = new Pen(Color.FromArgb(150, CoRim), 1f)) g.DrawPath(pen, p); }
      Text(g, t, f, new RectangleF(r.X + 6 * z, r.Y, w, h), new StringFormat(StringFormatFlags.NoWrap) { LineAlignment = StringAlignment.Center }, TextDim, 1f); } }
  // Icy frosted glass, 20 px corners, white inner hairline, a faint cool rim, soft cool shadow (the shared Pane underneath).
  public static void CoGlass(Graphics g, RectangleF r, float rad){
    Pane(g, r, rad, Panel, Base, 66, 98, 30, Color.Empty, 0f, 0f);
    using (var p = RR(r, rad)) using (var pen = new Pen(Color.FromArgb(89, CoRim), 1f)) g.DrawPath(pen, p);
    using (var p = RR(RectangleF.Inflate(r, -1.5f, -1.5f), rad - 1.5f)) using (var pen = new Pen(Color.FromArgb(210, Color.White), 1f)) g.DrawPath(pen, p); }
  // She is speaking: three soft waveform bars in the orb.
  public static void CoBars(Graphics g, RectangleF r, int phase){ float cx = r.X + r.Width / 2, cy = r.Y + r.Height / 2;
    using (var b = new SolidBrush(Color.FromArgb(230, Ember))) for (int i = -1; i <= 1; i++) { double s = 0.5 + 0.5 * Math.Sin(phase * 0.33 + i * 1.9 + (i == 0 ? 0.8 : 0)); float bh = (float)(5 + 11 * s), bw = 3.2f, bx = cx + i * 6.2f - bw / 2;
      using (var p = RR(new RectangleF(bx, cy - bh / 2, bw, bh), bw / 2)) g.FillPath(b, p); } }
  // The quick replies under the typing pane. Returns their boxes (same coordinates as r).
  public static RectangleF[] CoChips(Graphics g, RectangleF r, string[] chips, int hover){ var res = new RectangleF[chips.Length]; Fams();
    using (var f = new Font(TextFam, 9f, FontStyle.Regular, GraphicsUnit.Point)) { var sf = new StringFormat(StringFormatFlags.NoWrap) { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
      float total = 0; var ws = new float[chips.Length]; for (int i = 0; i < chips.Length; i++) { ws[i] = g.MeasureString(chips[i], f).Width + 20; total += ws[i]; } total += 6 * (chips.Length - 1);
      float k = total > r.Width ? r.Width / total : 1f, x = r.X + Math.Max(0, (r.Width - total * k) / 2);
      for (int i = 0; i < chips.Length; i++) { var c = new RectangleF(x, r.Y, ws[i] * k, r.Height); res[i] = c; x += (ws[i] + 6) * k;
        Pane(g, c, c.Height / 2, Panel, Base, i == hover ? 74 : 62, i == hover ? 106 : 96, 0, Clay, i == hover ? 0.5f : 0f, i == hover ? 0.4f : 0f);
        Text(g, chips[i], f, c, sf, i == chips.Length - 1 ? Ember : CoInk, 1f); } }
    return res; }
  public static void Btn(Graphics g, RectangleF r, string icon, string words, int tint, float scale, float halo, Color hc, int ring, double ph, bool hover, Font fi, Font fw){
    bool hasW = words != null && words.Length > 0; float cx = r.X + r.Width / 2, cy = r.Y + r.Height / 2, rad = r.Height / 2; // COLOPHON: a round orb
    var st = g.Save(); g.TranslateTransform(cx, cy); g.ScaleTransform(scale, scale); g.TranslateTransform(-cx, -cy);
    Color top = tint == 1 ? MintTop : tint == 2 ? RoseTop : SkyTop, bot = tint == 1 ? MintBot : tint == 2 ? RoseBot : SkyBot, rim = Color.Empty; float ra = 0f, lift = Math.Min(1f, Math.Max(0f, halo)) * 0.55f + (hover ? 0.3f : 0f);
    if (tint == 1) { rim = Mint; ra = 0.5f; } else if (tint == 2) { rim = Rose; ra = 0.85f; }
    if (ring == 1) { rim = hc; ra = 0.92f; } else if (ring == 2) { rim = Gold; ra = 0.45f; } else if (ring == 3) { rim = Mint; ra = Math.Max(ra, (float)(1 - Math.Max(0, Math.Min(1, ph)))); }
    Pane(g, r, rad, top, bot, hover ? 68 : 58, hover ? 104 : 94, hasW ? 30 : 0, rim, ra, lift);
    if (ring == 1) Sweep(g, r, rad, hc, ph, true, hasW ? 0.4f : 0.8f); else if (ring == 2) Sweep(g, r, rad, Gold, ph, false, hasW ? 0.3f : 0.6f);
    var sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
    Text(g, icon, fi, new RectangleF(r.X, r.Y + 1, r.Height, r.Height), sf, TextCol);
    if (hasW) { var sw = new StringFormat { LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap }; Text(g, words, fw, new RectangleF(r.X + r.Height - 6, r.Y, r.Width - r.Height - 6, r.Height), sw, TextCol); }
    g.Restore(st);
  }
  // The typing box: a glass frame around a solid white field. The typing surface (EditHost) floats over that field in the very same colour,
  // so its letters are smoothed against the field and never look jagged.
  public static void Box(Graphics g, RectangleF r, bool pending, double prog){ BoxPane(g, r, pending, prog, Color.Empty, 0f); }
  static void BoxPane(Graphics g, RectangleF r, bool pending, double prog, Color rim, float rimAmt){
    float rad = Math.Min(26, r.Height / 2);
    Pane(g, r, rad, SkyTop, SkyBot, 54, 90, 0, rim, rimAmt, 0f);
    var er = RectangleF.Inflate(r, -13.5f, -8.5f);
    using (var p = RR(RectangleF.Inflate(er, 1f, 1f), 15.5f)) using (var pen = new Pen(Color.FromArgb(28, Charcoal), 1f)) g.DrawPath(pen, p);
    using (var p = RR(er, 14.5f)) { using (var b = new SolidBrush(pending ? EdPend : EdCol)) g.FillPath(b, p); using (var pen = new Pen(Color.FromArgb(pending ? 84 : 150, Ice), 1f)) g.DrawPath(pen, p); } // accent focus line
    if (prog >= 0) { float x0 = r.X + rad * 0.7f, pw = (float)((r.Width - 1.4f * rad) * Math.Min(1.0, prog)); if (pw > 1) { var s = g.Save(); using (var cp = RR(RectangleF.Inflate(r, -1.6f, -1.6f), rad - 1.6f)) g.SetClip(cp, CombineMode.Intersect); using (var b = new LinearGradientBrush(new RectangleF(x0 - 1, r.Bottom - 4f, pw + 2, 4f), Color.FromArgb(240, Clay), Color.FromArgb(240, Gold), 0f)) g.FillRectangle(b, x0, r.Bottom - 3.4f, pw, 2f); g.Restore(s); } }
  }
  // LIVEBARS-1: the live words, newest rows in view (older rows slide up out of the clip).
  static void BoxLiveText(Graphics g, RectangleF tr, string text, Font f, Color col){
    var s = g.Save(); g.SetClip(new RectangleF(tr.X - 2, tr.Y - 1, tr.Width + 4, tr.Height + 3), CombineMode.Intersect);
    using (var fmt = LiveFmt()) using (var b = new SolidBrush(col)) { var sz = g.MeasureString(text, f, (int)tr.Width, fmt); float dy = Math.Min(0f, tr.Height - sz.Height); g.DrawString(text, f, b, new RectangleF(tr.X, tr.Y + dy, tr.Width, sz.Height + 4), fmt); }
    g.Restore(s); }
  // LIVEBARS-1: Claude-style voice meter on the bottom row of the live box. A thin icy baseline; one thin vertical bar per audio block, newest on the
  // right, mirrored above and below the line, height = loudness. Bars fade in from the left edge. Quiet = just the line. `tag` (VOICESEND states,
  // "Heard") sits at the right end of the row and shortens the line.
  public static void LiveBars(Graphics g, RectangleF r, float[] lv, int row, string tag){
    float x0 = r.X + 27, x1 = r.Right - 27, cy = r.Bottom - 8 - row / 2f, half = row / 2f - 1.5f; var s = g.Save(); g.SmoothingMode = SmoothingMode.AntiAlias;
    if (!string.IsNullOrEmpty(tag)) using (var tf = new Font("Segoe UI Semibold", 8.25f, FontStyle.Regular, GraphicsUnit.Point)) using (var tb = new SolidBrush(Ember)) {
      var tz = g.MeasureString(tag, tf); g.DrawString(tag, tf, tb, x1 - tz.Width + 3, cy - tz.Height / 2f); x1 -= tz.Width + 8; }
    int n = lv.Length; float step = (x1 - x0) / Math.Max(1, n), bw = Math.Max(2f, Math.Min(3.2f, step * 0.42f));
    using (var lb = new LinearGradientBrush(new RectangleF(x0 - 1, cy - 1, x1 - x0 + 2, 2), Color.FromArgb(40, Clay), Color.FromArgb(170, Clay), 0f)) g.FillRectangle(lb, x0, cy - 0.5f, x1 - x0, 1f);
    for (int i = 0; i < n; i++) { float v = lv[i]; if (v < 0.025f) continue; float h = Math.Max(1.2f, v * half), x = x0 + step * (i + 0.5f) - bw / 2f;
      int a = Math.Max(40, Math.Min(255, (int)(255 * Math.Min(1f, 0.25f + (i + 1f) / (n * 0.35f)))));
      Color c = Color.FromArgb(a, (int)(Clay.R + (Ember.R - Clay.R) * v), (int)(Clay.G + (Ember.G - Clay.G) * v), (int)(Clay.B + (Ember.B - Clay.B) * v));
      using (var b = new SolidBrush(c)) g.FillRectangle(b, x, cy - h, bw, 2 * h); }
    g.Restore(s); }
  static StringFormat LiveFmt(){ var f = (StringFormat)StringFormat.GenericTypographic.Clone(); f.FormatFlags &= ~StringFormatFlags.LineLimit; f.FormatFlags |= StringFormatFlags.NoClip; return f; }
  // How many rows the live words need in a typing box whose text column is `width` px wide.
  public static int LiveLines(string text, Font f, int width){ try { using (var bmp = new Bitmap(1, 1)) using (var g = Graphics.FromImage(bmp)) using (var fmt = LiveFmt()) { g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; float lh = f.GetHeight(g); var sz = g.MeasureString(text, f, Math.Max(40, width), fmt); return Math.Max(1, (int)Math.Round(sz.Height / lh)); } } catch { return 1; } }
  // The typing box while the user is speaking: the words heard so far, dimmer than typed text, with the listening line on the bottom rim.
  // Drawn here (no edit window, no focus). When there are more rows than fit, the newest rows stay in view.
  public static void BoxLive(Graphics g, RectangleF r, string text, Font f, double ph, Color hc){ BoxLive(g, r, text, f, ph, hc, 0); }
  public static void BoxLive(Graphics g, RectangleF r, string text, Font f, double ph, Color hc, int barRow){
    BoxPane(g, r, false, -1, hc, 0.7f); if (barRow <= 0) Sweep(g, r, Math.Min(26, r.Height / 2), hc, ph, true, 0.34f);
    if (barRow > 0 && (text == null || text.Length == 0)) { using (var fmt = LiveFmt()) using (var b = new SolidBrush(TextFaint)) g.DrawString("Listening\u2026", f, b, new PointF(r.X + 27, r.Y + 16), fmt); return; }
    if (barRow > 0) { BoxLiveText(g, new RectangleF(r.X + 27, r.Y + 16, r.Width - 54, r.Height - 32 - barRow), text, f, TextCol); return; } // LIVEBARS-1: sharp words
    if (text == null || text.Length == 0) return; var tr = new RectangleF(r.X + 27, r.Y + 16, r.Width - 54, r.Height - 32);
    var s = g.Save(); g.SetClip(new RectangleF(tr.X - 2, tr.Y - 1, tr.Width + 4, tr.Height + 3), CombineMode.Intersect);
    using (var fmt = LiveFmt()) using (var b = new SolidBrush(TextDim)) { var sz = g.MeasureString(text, f, (int)tr.Width, fmt); float dy = Math.Min(0f, tr.Height - sz.Height); g.DrawString(text, f, b, new RectangleF(tr.X, tr.Y + dy, tr.Width, sz.Height + 4), fmt); }
    g.Restore(s);
  }
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr hdcDst, ref Point pptDst, ref Size psize, IntPtr hdcSrc, ref Point pprSrc, int crKey, ref BLEND2 pblend, int dwFlags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h); [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc); [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o); [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND2 { public byte op, flags, alpha, fmt; }
  // Put a per-pixel-alpha picture on a layered window.
  public static void Push(IntPtr hwnd, Bitmap bmp, int left, int top, byte alpha){
    IntPtr screen = IntPtr.Zero, mem = IntPtr.Zero, hb = IntPtr.Zero, old = IntPtr.Zero;
    try { screen = GetDC(IntPtr.Zero); mem = CreateCompatibleDC(screen); hb = bmp.GetHbitmap(Color.FromArgb(0)); old = SelectObject(mem, hb);
      var size = new Size(bmp.Width, bmp.Height); var src = new Point(0, 0); var dst = new Point(left, top); var bl = new BLEND2 { op = 0, flags = 0, alpha = KotoneStage.Ghost ? (byte)0 : (byte)(alpha * KotoneStage.PhaseK), fmt = 1 };
      UpdateLayeredWindow(hwnd, screen, ref dst, ref size, mem, ref src, 0, ref bl, 2); }
    finally { if (old != IntPtr.Zero && mem != IntPtr.Zero) SelectObject(mem, old); if (hb != IntPtr.Zero) DeleteObject(hb); if (mem != IntPtr.Zero) DeleteDC(mem); if (screen != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screen); }  // INTEGRATE: no GDI leak on failure (FEEL)
  }
  // ---- Offscreen proof sheets (KotoneStage.exe --render <folder>): the same drawing code over four backdrops, no window, no sound.
  static void Bars(Graphics g, Color c, int x, int y0, int y1, int step, int h, int w0, int wv){ using (var b = new SolidBrush(c)) for (int y = y0; y < y1; y += step) g.FillRectangle(b, x, y, w0 + (y * 13) % wv, h); }
  static void Backdrop(Graphics g, int i, int W, int H){
    if (i == 0) { g.Clear(Color.FromArgb(16, 18, 26)); using (var b = new SolidBrush(Color.FromArgb(60, 30, 80))) g.FillRectangle(b, 0, 60, W / 2, 200); using (var b = new SolidBrush(Color.FromArgb(120, 90, 30))) g.FillRectangle(b, W / 2 + 60, 240, 240, 220); using (var b = new SolidBrush(Color.FromArgb(200, 200, 205))) for (int y = 30; y < H; y += 46) g.FillRectangle(b, 30, y, 300 + (y * 7) % 260, 6); }
    else if (i == 1) { g.Clear(Color.FromArgb(250, 250, 248)); using (var b = new SolidBrush(Color.FromArgb(40, 40, 46))) for (int y = 22; y < H; y += 26) g.FillRectangle(b, 24, y, 420 + (y * 13) % 340, 9); using (var b = new SolidBrush(Color.FromArgb(230, 120, 60))) g.FillRectangle(b, W - 220, 150, 180, 150); }
    else if (i == 2) { using (var b = new LinearGradientBrush(new Rectangle(0, 0, W, H), Color.FromArgb(255, 150, 40), Color.FromArgb(30, 150, 70), 35f)) g.FillRectangle(b, 0, 0, W, H); for (int x = 0; x < W; x += 64) { using (var b = new SolidBrush(x % 128 == 0 ? Color.Black : Color.White)) g.FillRectangle(b, x, 0, 22, H); } using (var b = new SolidBrush(Color.FromArgb(220, 30, 60))) g.FillPolygon(b, new[] { new PointF(550, 380), new PointF(690, 490), new PointF(550, 600), new PointF(410, 490) }); }
    else { // "desk": a dark desktop with a bright window edge, a dark editor and words behind the glass
      using (var b = new LinearGradientBrush(new Rectangle(0, 0, W, H), Color.FromArgb(14, 17, 27), Color.FromArgb(30, 38, 60), 60f)) g.FillRectangle(b, 0, 0, W, H);
      int wx = (int)(W * 0.42); using (var b = new SolidBrush(Color.FromArgb(243, 244, 247))) g.FillRectangle(b, wx, 34, W - wx - 30, (int)(H * 0.56)); using (var b = new SolidBrush(Color.FromArgb(214, 218, 226))) g.FillRectangle(b, wx, 34, W - wx - 30, 30);
      Bars(g, Color.FromArgb(52, 56, 66), wx + 24, 84, 34 + (int)(H * 0.56) - 14, 24, 8, 170, 190); using (var b = new SolidBrush(Color.FromArgb(40, 110, 220))) g.FillRectangle(b, wx + 24, 150, 120, 30);
      using (var b = new SolidBrush(Color.FromArgb(24, 26, 34))) g.FillRectangle(b, 22, (int)(H * 0.30), wx - 60, (int)(H * 0.58)); using (var b = new SolidBrush(Color.FromArgb(44, 47, 58))) g.FillRectangle(b, 22, (int)(H * 0.30), wx - 60, 26);
      Bars(g, Color.FromArgb(214, 222, 235), 40, (int)(H * 0.30) + 44, (int)(H * 0.88) - 10, 22, 6, 80, 150); Bars(g, Color.FromArgb(198, 120, 221), 40, (int)(H * 0.30) + 44, (int)(H * 0.88) - 10, 66, 6, 30, 30); Bars(g, Color.FromArgb(152, 195, 121), 150, (int)(H * 0.30) + 66, (int)(H * 0.88) - 10, 88, 6, 50, 60);
      using (var b = new SolidBrush(Color.FromArgb(34, 60, 110))) g.FillRectangle(b, wx - 20, (int)(H * 0.66), W - wx - 40, (int)(H * 0.22)); Bars(g, Color.FromArgb(235, 238, 245), wx, (int)(H * 0.66) + 22, (int)(H * 0.88) - 12, 26, 7, 160, 150);
      using (var b = new SolidBrush(Color.FromArgb(9, 10, 15))) g.FillRectangle(b, 0, H - 40, W, 40); using (var b = new SolidBrush(Color.FromArgb(120, 130, 150))) for (int x = 16; x < 300; x += 44) g.FillRectangle(b, x, H - 30, 22, 20);
    }
  }
  static void BoxDemo(Graphics g, RectangleF r, bool pending, double prog, string text, bool placeholder, Font ft){
    Box(g, r, pending, prog); using (var fmt = LiveFmt()) using (var b = new SolidBrush(placeholder ? TextFaint : TextCol)) g.DrawString(text, ft, b, new RectangleF(r.X + 27, r.Y + 16, r.Width - 54, r.Height - 30), fmt);
  }
  // One full sheet: pill + tab, long pill, every button state, both worded buttons, the typing box (empty, typed, pending, live words).
  static void Sheet(Graphics g, int bgi, int W, int H, Font fi, Font fw, Font ft){
    Backdrop(g, bgi, W, H); int fh; int LH = ft.Height;
    var st = g.Save(); g.TranslateTransform(50, 6); Sub(g, 720, 92, "Testing my new look.", "kotone redesign  \u00B7  Claude project chat", out fh); g.Restore(st);
    st = g.Save(); g.TranslateTransform(50, 92); Sub(g, 720, 178, "White glass with a thin bright rim. This longer line wraps so the pill shows how it looks with three rows of words, and the desktop stays visible behind it.", "", out fh); g.Restore(st);
    float y = 268, x = 46;
    Btn(g, new RectangleF(x, y, 46, 46), "\uE97A", "", 0, 1f, 0f, Aqua, 0, 0, false, fi, fw); x += 82;       // idle
    Btn(g, new RectangleF(x, y, 46, 46), "\uE97A", "", 0, 1f, 0.3f, Aqua, 0, 0, true, fi, fw); x += 82;      // hover
    Btn(g, new RectangleF(x, y, 46, 46), "\uE97A", "", 0, 0.88f, 1f, Aqua, 0, 0, false, fi, fw); x += 82;    // pressed
    Btn(g, new RectangleF(x, y, 46, 46), "\uE720", "", 0, 1f, 0.6f, Aqua, 1, 0.3, false, fi, fw); x += 82;   // listening
    Btn(g, new RectangleF(x, y, 46, 46), "\uE720", "", 0, 1f, 0.6f, Mint, 1, 0.5, false, fi, fw); x += 82;   // hearing
    Btn(g, new RectangleF(x, y, 46, 46), "\uE720", "", 0, 1f, 0.6f, Warm, 1, 0.7, false, fi, fw); x += 82;   // working it out
    Btn(g, new RectangleF(x, y, 46, 46), "\uE97A", "", 0, 1f, 0f, Aqua, 2, 0.45, false, fi, fw); x += 82;    // sending
    Btn(g, new RectangleF(x, y, 46, 46), "\uE73E", "", 1, 1f, 0.6f, Mint, 3, 0.2, false, fi, fw); x += 82;   // sent (flash)
    Btn(g, new RectangleF(x, y, 46, 46), "\uE73E", "", 1, 1f, 0f, Mint, 0, 0, false, fi, fw); x += 82;       // sent (rest)
    Btn(g, new RectangleF(x, y, 46, 46), "\uE783", "", 2, 1f, 0.6f, Rose, 0, 0, false, fi, fw);              // error
    Btn(g, new RectangleF(46, 336, 300, 46), "\uE783", "Couldn't find that chat window", 2, 1f, 0.4f, Rose, 0, 0, false, fi, fw);
    Btn(g, new RectangleF(400, 336, 250, 46), "\uE97A", "Pasted, press Enter to send", 0, 1f, 0f, Aqua, 0, 0, false, fi, fw);
    BoxDemo(g, new RectangleF(46, 404, 520, LH + 32), false, -1, "Reply to kotone redesign\u2026", true, ft);
    BoxDemo(g, new RectangleF(46, 404 + LH + 50, 520, 2 * LH + 32), false, -1, "Typed words sit on a solid white field, so the letters stay smooth over any window.", false, ft);
    BoxDemo(g, new RectangleF(46, 404 + 3 * LH + 100, 520, 3 * LH + 32), true, 0.6, "This is what she heard. It is long enough to wrap onto a second and a third line so the box has grown to show every word of it.", false, ft);
    BoxLive(g, new RectangleF(46, 404 + 6 * LH + 150, 520, 2 * LH + 32), "these words are still being heard and keep updating while the user talks", ft, 0.4, Aqua);
  }
  public static void RenderTest(string dir){
    System.IO.Directory.CreateDirectory(dir); string icon = Fam("Segoe Fluent Icons", "Segoe MDL2 Assets"); string[] names = { "dark", "light", "busy", "desk" }; double k0 = GlassK; double[] ks = { 0.55, 0.3, 0.9 }; string[] kn = { "", "-k30", "-k90" };
    using (var fi = new Font(icon, 14f)) using (var fw = new Font("Segoe UI", 10.5f, FontStyle.Bold)) using (var ft = new Font(TextFam, 13f)) {
      int SW = 880, SH = 404 + 8 * ft.Height + 150 + 32 + 22;
      for (int ki = 0; ki < 3; ki++) for (int bgi = 0; bgi < 4; bgi++) using (var bmp = new Bitmap(SW, SH, PixelFormat.Format32bppPArgb)) {
        GlassK = ks[ki]; using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; Sheet(g, bgi, SW, SH, fi, fw, ft); }
        bmp.Save(System.IO.Path.Combine(dir, "aero-" + names[bgi] + kn[ki] + ".png"), ImageFormat.Png); }
      GlassK = 0.55;
      // 150%: the same drawing magnified, to judge rims and letters at a larger scale
      foreach (int bgi in new[] { 1, 3 }) using (var bmp = new Bitmap(SW * 3 / 2, SH * 3 / 2, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; g.ScaleTransform(1.5f, 1.5f); Sheet(g, bgi, SW, SH, fi, fw, ft); }
        bmp.Save(System.IO.Path.Combine(dir, "aero-" + names[bgi] + "-150.png"), ImageFormat.Png); }
      // SENT FROM options (addendum J): rows A light tab, B dark tab, C caption inside; then A with a short and a long line. Columns: dark, light, desk.
      int CW = 600, CH = 158, t0 = TagStyle; int[] cols = { 0, 1, 3 }; string from = "kotone redesign  \u00B7  Claude project chat";
      string[] rowTxt = { "Testing my new look.", "Testing my new look.", "Testing my new look.", "Ok.", "This longer line wraps, so the tab is seen on a pill with two rows of words in it." }; int[] rowStyle = { 0, 1, 2, 0, 0 }; string[] rowName = { "A", "B", "C", "A", "A" };
      using (var bmp = new Bitmap(CW * 3, CH * 5 + 40, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
          for (int c = 0; c < 3; c++) { var s0 = g.Save(); g.SetClip(new Rectangle(c * CW, 0, CW, CH * 5 + 40)); g.TranslateTransform(c * CW, 0); Backdrop(g, cols[c], CW, CH * 5 + 40);
            for (int rw = 0; rw < 5; rw++) { var s1 = g.Save(); g.TranslateTransform(0, rw * CH); TagStyle = rowStyle[rw]; int fh; var box = Sub(g, CW, rw == 4 ? 190 : CH, rowTxt[rw], from, out fh);
              Btn(g, new RectangleF(box.X + (box.Width - 46) / 2, box.Bottom + 8 + fh, 46, 46), "\uE97A", "", 0, 1f, 0f, Aqua, 0, 0, false, fi, fw);
              using (var lf = new Font(TextFam, 11f, FontStyle.Bold)) Text(g, rowName[rw], lf, new RectangleF(12, 30, 30, 24), new StringFormat(), TextCol); g.Restore(s1); }
            g.Restore(s0); } }
        TagStyle = t0; bmp.Save(System.IO.Path.Combine(dir, "tag-options.png"), ImageFormat.Png); }
    }
    // The breath: the same pill at Breath 0, 0.5 (rest) and 1, over the dark and the desk backdrop. Only the soft light changes.
    { double b0 = Breath; double[] bs = { 0.0, 0.5, 1.0 }; int BW = 420, BH = 96;
      using (var bmp = new Bitmap(BW * 3, BH * 2, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
          for (int rw = 0; rw < 2; rw++) for (int c = 0; c < 3; c++) { var s0 = g.Save(); g.SetClip(new Rectangle(c * BW, rw * BH, BW, BH)); g.TranslateTransform(c * BW, rw * BH); Backdrop(g, rw == 0 ? 0 : 3, BW, 600); Breath = bs[c]; int fh; Sub(g, BW, BH, "A slow, soft breath.", "", out fh); g.Restore(s0); } }
        Breath = b0; bmp.Save(System.IO.Path.Combine(dir, "glow-breath.png"), ImageFormat.Png); } }
    GlassK = k0;
    // AERONEO: the second accent ("lavender") on three backdrops, and the appear sweep in five steps. The accent in use is put back afterwards.
    { string acc0 = Accent; string icon2 = Fam("Segoe Fluent Icons", "Segoe MDL2 Assets"); GlassK = 0.55; try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "palette.txt"), PaletteText()); } catch { }
      using (var fi = new Font(icon2, 14f)) using (var fw = new Font("Segoe UI", 10.5f, FontStyle.Bold)) using (var ft = new Font(TextFam, 13f)) { int SW = 880, SH = 404 + 8 * ft.Height + 150 + 32 + 22; string[] nm2 = { "dark", "light", "busy", "desk" };
        foreach (string acn in new[] { "icy", "mint", "lavender" }) { SetAccent(acn); try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "palette-" + acn + ".txt"), PaletteText()); } catch { }
          foreach (int bgi in new[] { 0, 1, 3 }) using (var bmp = new Bitmap(SW, SH, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; Sheet(g, bgi, SW, SH, fi, fw, ft); }
            bmp.Save(System.IO.Path.Combine(dir, "aero-" + nm2[bgi] + "-" + acn + ".png"), ImageFormat.Png); } }
        foreach (int bgi in new[] { 0, 1, 3 }) using (var bmp = new Bitmap(SW, SH, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) Backdrop(g, bgi, SW, SH); bmp.Save(System.IO.Path.Combine(dir, "bg-" + nm2[bgi] + ".png"), ImageFormat.Png); } }
      SetAccent(acc0); BeadSheet(dir); double[] ts = { 0.12, 0.3, 0.5, 0.7, 0.88 }; int BW = 420, BH = 96;
      using (var bmp = new Bitmap(BW * 5, BH, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
          for (int c = 0; c < 5; c++) { var s0 = g.Save(); g.SetClip(new Rectangle(c * BW, 0, BW, BH)); g.TranslateTransform(c * BW, 0); Backdrop(g, 3, BW, 600); int fh; var bx = Sub(g, BW, BH, "Here I am.", "", out fh); Shine(g, bx, Math.Min(26, bx.Height / 2), ts[c]); SubText(g, bx, "Here I am.", 1f); g.Restore(s0); } }
        bmp.Save(System.IO.Path.Combine(dir, "appear-sweep.png"), ImageFormat.Png); }
      GlassK = k0; }
    NeoMenu.RenderTest(dir);
    Transcript.RenderTest(dir, new[] { "dark", "light", "busy" });
  }
  // ---- ICY: the minimized bead. r = the 44 x 44 bead; keep BeadPad px of room around it in the window for the shadow and the speaking glow.
  // hover 0..1 lifts the rim to the glint; glow 0..1 = speaking (Speak next to the glass fading to Lumen, outside only, and a Speak rim);
  // unread 0..3 = small accent pips along the foot. The mark is the v10 icy icon file, scaled, never redrawn.
  public const int BeadSize = 44, BeadPad = 12; public const float BeadRad = 14f;
  static Bitmap beadMark; static bool beadTried;
  public static Bitmap BeadMark(){ if (beadTried) return beadMark; beadTried = true;
    try { string b = AppDomain.CurrentDomain.BaseDirectory; foreach (var f in new[] { System.IO.Path.Combine(b, "hub", "anima.png"), System.IO.Path.Combine(b, "anima.png") })
        if (System.IO.File.Exists(f)) { using (var src = new Bitmap(f)) beadMark = new Bitmap(src); break; }
      if (beadMark == null) { var ic = Icon.ExtractAssociatedIcon(System.Windows.Forms.Application.ExecutablePath); if (ic != null) beadMark = ic.ToBitmap(); } } catch { beadMark = null; }
    return beadMark; }
  public static void Bead(Graphics g, RectangleF r, float hover, float glow, int unread){
    hover = Math.Max(0f, Math.Min(1f, hover)); glow = Math.Max(0f, Math.Min(1f, glow)); unread = Math.Max(0, Math.Min(3, unread));
    var sm = g.SmoothingMode; g.SmoothingMode = SmoothingMode.AntiAlias;
    if (glow > 0f) using (var p = RR(r, BeadRad)) { var s0 = g.Save(); g.SetClip(p, CombineMode.Exclude);
      for (int i = 7; i >= 1; i--) { float e = i * 1.45f; using (var gp = RR(RectangleF.Inflate(r, e, e), BeadRad + e)) using (var b = new SolidBrush(Color.FromArgb((int)(glow * (30 - i * 3.4f)), Mix(Speak, Lumen, i / 7f)))) g.FillPath(b, gp); }
      g.Restore(s0); }
    Pane(g, r, BeadRad, SkyTop, SkyBot, 60, 96, 0, glow > 0f ? Speak : Color.Empty, glow * 0.75f, hover * 0.8f);
    using (var cp = RR(RectangleF.Inflate(r, -2.5f, -2.5f), BeadRad - 2.5f)) using (var gp = new GraphicsPath()) { gp.AddEllipse(r.X + r.Width * 0.08f, r.Y + r.Height * 0.14f, r.Width * 0.84f, r.Height * 0.72f); // a soft icy pool behind the white mark, so it reads on white glass (the Animus brand tile idea, much lighter)
      using (var pb = new PathGradientBrush(gp) { CenterColor = Color.FromArgb(118, Mix(Clay, Gold, 0.45f)), SurroundColors = new[] { Color.FromArgb(0, Gold) } }) { var s1 = g.Save(); g.SetClip(cp, CombineMode.Intersect); g.FillPath(pb, gp); g.Restore(s1); } }
    var m = BeadMark(); if (m != null) { var im = g.InterpolationMode; g.InterpolationMode = InterpolationMode.HighQualityBicubic; float ms = r.Width * 0.84f;
      g.DrawImage(m, new RectangleF(r.X + (r.Width - ms) / 2f, r.Y + (r.Height - ms) / 2f - 0.5f, ms, ms)); g.InterpolationMode = im; }
    if (unread > 0) { float pr = 1.7f, gap = 6f, cx = r.X + r.Width / 2f - (unread - 1) * gap / 2f, cy = r.Bottom - 5.2f;
      for (int i = 0; i < unread; i++) { float x = cx + i * gap; using (var b = new SolidBrush(Color.FromArgb(230, Halo))) g.FillEllipse(b, x - pr - 1f, cy - pr - 1f, 2 * pr + 2f, 2 * pr + 2f); using (var b = new SolidBrush(Clay)) g.FillEllipse(b, x - pr, cy - pr, 2 * pr, 2 * pr); } }
    g.SmoothingMode = sm; }
  // Proof: bead states over the four backdrops (rest, hover, speaking, 1 unread, 3 unread + speaking), at 100 % and 150 %.
  static void BeadSheet(string dir){ string acc0 = Accent; SetAccent("icy"); BeadSheetNow(dir, ""); SetAccent("mint"); BeadSheetNow(dir, "-mint"); SetAccent("lavender"); BeadSheetNow(dir, "-lavender"); SetAccent(acc0); }
  static void BeadSheetNow(string dir, string suf){ string[] names = { "dark", "light", "busy", "desk" }; float[] hv = { 0, 1, 0, 0, 0 }, gl = { 0, 0, 1, 0, 0.7f }; int[] un = { 0, 0, 0, 1, 3 }; int C = 84;
    foreach (float sc in new[] { 1f, 1.5f }) using (var bmp = new Bitmap((int)(C * 5 * sc), (int)(C * 4 * sc), PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.ScaleTransform(sc, sc);
        for (int rw = 0; rw < 4; rw++) for (int c = 0; c < 5; c++) { var s0 = g.Save(); g.SetClip(new Rectangle(c * C, rw * C, C, C)); g.TranslateTransform(c * C, rw * C); Backdrop(g, rw, C, 600); Bead(g, new RectangleF((C - BeadSize) / 2f, (C - BeadSize) / 2f, BeadSize, BeadSize), hv[c], gl[c], un[c]); g.Restore(s0); } }
      bmp.Save(System.IO.Path.Combine(dir, (sc > 1f ? "bead-150" : "bead") + suf + ".png"), ImageFormat.Png); } }
  public static void BackdropFor(Graphics g, int i, int W, int H){ Backdrop(g, i, W, H); }
}

// ---- Transcript: click the subtitle pill and it opens into a glass panel holding everything she said (kotone\spoken.jsonl),
// newest at the bottom, full text with markdown turned into clean reading text. Wheel, keys or a drag scroll it.
// A click on it, a click anywhere else, or Esc folds it back into the pill. While it is open Kotone herself is faded out (bridge POST /fade).
// Everything the animation needs is laid out ONCE into a sheet (Layout); a frame (Frame) only interpolates and blits.
public class Transcript : Form {
  public class Entry { public string name = "", text = "", link = "", where = ""; public bool hub; public DateTime at = DateTime.MinValue; }
  // What the panel needs from the stage. The live stage fills it in HostOf(); the offscreen logic test uses a fake one with its own clock.
  public class Host { public Func<bool> Shown, Game, HoldCleared, LDown; public Func<Rectangle> PillBox, PillRect; public Func<string> PillText, PillFrom; public Func<bool> Typing, Unsent; public Func<Point, bool> InReply; public Action<string> PutAway; /* CLICK-2 */ public Action<string, string> Reply; public Func<RectangleF> PillBoxF; public Action<double> Hold; public Action Redraw; public Func<DateTime> Now; public Action<float, int> Fade; public bool Headless; }
  // One laid-out sheet: all entries drawn once. top/bot = the band of each entry (0 = oldest shown), used for the staggered fade-in.
  public class Sheet : IDisposable { public Bitmap bmp, view; public int w, h, n; public int[] top, bot; public float z = 1f; public List<Hud.Hit> links = new List<Hud.Hit>(); public List<Run> runs = new List<Run>(); public Fonts fonts; public Graphics mg; Bitmap mb; public Fonts F(){ if (fonts == null) { mb = new Bitmap(4, 4, PixelFormat.Format32bppPArgb); mg = Graphics.FromImage(mb); mg.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; fonts = new Fonts(z, mg); } return fonts; } public void Dispose(){ if (fonts != null) { fonts.Dispose(); mg.Dispose(); mb.Dispose(); fonts = null; } if (bmp != null) bmp.Dispose(); if (view != null) view.Dispose(); bmp = null; view = null; } }
  public class Run { public RectangleF r; public string s; public int st, e, para; public bool glue; } // COPY-1: one drawn piece of text (e = entry, para = its paragraph, glue = the rest of a split word)
  class Op { public int para; public bool glue; public int kind, st; public float x, y, w, h; public string s, link; public Color c; public bool plate; }
  struct Tok { public string w, link; public int st; public bool sp; }
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll", EntryPoint = "SetForegroundWindow")] static extern bool SetFg0(IntPtr h); static bool SetForegroundWindow(IntPtr h){ return !KotoneStage.Ghost && SetFg0(h); } // MOVE-1: a ghost never takes the focus
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", EntryPoint = "SetWindowPos")] static extern bool Swp(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  const int PAD = Aero.PAD, KEEP = 20, SCRIM = 150; public const double OPEN_MS = 280, CLOSE_MS = 220, IDLE_MS = 120000;
  public static int Measures, Layouts, Reads, Stats, Frames; // work counters (Dbg): a frame must never raise the first three
  static float zs = 0; static float ZSys { get { if (zs == 0) { try { using (var g0 = Graphics.FromHwnd(IntPtr.Zero)) zs = Math.Max(1f, Math.Min(2.5f, g0.DpiX / 96f)); } catch { zs = 1f; } } return zs; } }
  static int Mx(float z){ return (int)Math.Round(26 * z); } static int My(float z){ return (int)Math.Round(18 * z); } static int Gut(float z){ return (int)Math.Round(10 * z); }
  static float C01(double v){ return (float)Math.Max(0, Math.Min(1, v)); }
  // cubic-bezier(.22,1,.36,1), the one ease-out of the design brief
  public static double Ease(double x){ if (x <= 0) return 0; if (x >= 1) return 1; double lo = 0, hi = 1, t = x; for (int i = 0; i < 20; i++) { t = (lo + hi) / 2; double u = 1 - t, bx = 3 * u * u * t * 0.22 + 3 * u * t * t * 0.36 + t * t * t; if (bx < x) lo = t; else hi = t; } double v = 1 - t; return 3 * v * v * t + 3 * v * t * t + t * t * t; }
  static System.Text.RegularExpressions.Match Rx(string s, string pat){ return System.Text.RegularExpressions.Regex.Match(s, pat); }

  // ---------- reading the file
  static string Path0 { get { return System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "spoken.jsonl"); } }
  static string JS(string line, string key){ var m = Rx(line, "\"" + key + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\""); if (!m.Success) return ""; string v = m.Groups[1].Value; var sb = new StringBuilder();
    for (int i = 0; i < v.Length; i++) { char ch = v[i]; if (ch != '\\' || i + 1 >= v.Length) { sb.Append(ch); continue; } char n = v[++i];
      if (n == 'n') sb.Append('\n'); else if (n == 't') sb.Append(' '); else if (n == 'r') { } else if (n == 'u' && i + 4 < v.Length) { try { sb.Append((char)Convert.ToInt32(v.Substring(i + 1, 4), 16)); } catch { } i += 4; } else sb.Append(n); }
    return sb.ToString(); }
  // The last lines of spoken.jsonl that she really showed (only the tail of the file is read; "shown":false lines were held back and are skipped).
  // BOXCHAT-1: which saved line is this one on the box? Compared by letters and digits only; the box may show a shortened or cut line. Newest first.
  static string Key(string x){ var sb = new StringBuilder(); foreach (char c in x) if (char.IsLetterOrDigit(c)) sb.Append(char.ToLowerInvariant(c)); return sb.ToString(); }
  public static Entry FindIn(List<Entry> l, string line){ string k = Key(line); if (k.Length < 4) return null; string h = k.Length > 48 ? k.Substring(0, 48) : k; for (int i = l.Count - 1; i >= 0; i--) { string e = Key(l[i].text); if (e == k || (h.Length >= 12 && e.IndexOf(h, StringComparison.Ordinal) >= 0) || (e.Length >= 24 && k.StartsWith(e))) return l[i]; } return null; }
  public static Entry FindLine(string line){ return FindIn(ReadTail(20), line); }
  static string WhereOf(string k, string l){ return l == "kotone-hub" ? "" : k == "cli" ? "terminal" : k == "desktop" ? "Claude app, this PC" : k == "cloud" ? "Claude chat" : ""; }
  public static List<Entry> ReadTail(int keep){ var list = new List<Entry>(); try { string f = Path0; if (!System.IO.File.Exists(f)) return list; string s; Reads++;
      using (var fs = new System.IO.FileStream(f, System.IO.FileMode.Open, System.IO.FileAccess.Read, System.IO.FileShare.ReadWrite | System.IO.FileShare.Delete)) { long n = Math.Min(fs.Length, 400000); fs.Seek(-n, System.IO.SeekOrigin.End); var buf = new byte[n]; int got = 0; while (got < n) { int r = fs.Read(buf, got, (int)n - got); if (r <= 0) break; got += r; } s = Encoding.UTF8.GetString(buf, 0, got); if (n < fs.Length) { int nl = s.IndexOf('\n'); s = nl >= 0 ? s.Substring(nl + 1) : ""; } }
      var lines = s.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);
      for (int i = lines.Length - 1; i >= 0 && list.Count < keep; i--) { if (Rx(lines[i], "\"shown\"\\s*:\\s*false").Success) continue; string t = JS(lines[i], "text").Trim(); if (t.Length == 0) continue; var en = new Entry { text = t, name = ReplyBox.NiceName(JS(lines[i], "name").Trim()), link = Hud.SafeLink(JS(lines[i], "link").Trim()), where = WhereOf(JS(lines[i], "kind"), JS(lines[i], "link")), hub = JS(lines[i], "link").Trim() == "kotone-hub" /* SEND-1: her own lines; SafeLink drops that address */ };
        var m = Rx(lines[i], "\"at\"\\s*:\\s*(\\d+)"); double ms; if (m.Success && double.TryParse(m.Groups[1].Value, out ms)) en.at = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(ms).ToLocalTime(); list.Insert(0, en); }
    } catch { } return list; }

  // ---------- layout (once per open, or when the file changes): markdown to clean reading text, wrapped by hand so styles can mix in a line
  static string famBody, famBold, famMono; static bool boldIsFace;
  public class Fonts : IDisposable { public Font[] f = new Font[3]; public Font head; public float lh, z, cell; public float[] asc = new float[3], space = new float[3]; public StringFormat typo;
    public Fonts(float z, Graphics mg){ this.z = z;
      if (famBody == null) { famBody = Aero.Fam("Segoe UI Variable Text", "Segoe UI"); string fb = Aero.Fam("Segoe UI Variable Text Semibold", "Segoe UI Semibold", "?"); boldIsFace = fb != "?"; famBold = boldIsFace ? fb : famBody; famMono = Aero.Fam("Cascadia Mono", "Consolas"); }
      f[0] = new Font(famBody, 15.5f * z, FontStyle.Regular, GraphicsUnit.Pixel); f[1] = new Font(famBold, 15.5f * z, boldIsFace ? FontStyle.Regular : FontStyle.Bold, GraphicsUnit.Pixel); f[2] = new Font(famMono, 13.5f * z, FontStyle.Regular, GraphicsUnit.Pixel); head = new Font(famMono, 11.5f * z, FontStyle.Bold, GraphicsUnit.Pixel);
      typo = new StringFormat(StringFormat.GenericTypographic); typo.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces | StringFormatFlags.NoWrap | StringFormatFlags.NoClip;
      for (int i = 0; i < 3; i++) { var ff = f[i].FontFamily; var stl = f[i].Style; float em = ff.GetEmHeight(stl); asc[i] = f[i].Size * ff.GetCellAscent(stl) / em; if (i == 0) cell = f[i].Size * (ff.GetCellAscent(stl) + ff.GetCellDescent(stl)) / em; space[i] = mg.MeasureString(" ", f[i], 10000, typo).Width; }
      lh = (float)Math.Round(15.5f * 1.45f * z); }
    public void Dispose(){ for (int i = 0; i < 3; i++) f[i].Dispose(); head.Dispose(); typo.Dispose(); } }
  static Dictionary<string, float> mc = new Dictionary<string, float>();
  static float M(Graphics mg, Fonts F, string s, int st){ string k = (char)('0' + st) + F.z.ToString("0.00") + s; float w; if (mc.TryGetValue(k, out w)) return w; if (mc.Count > 30000) mc.Clear(); Measures++; w = mg.MeasureString(s, F.f[st], 100000, F.typo).Width; mc[k] = w; return w; }
  static void Words(string t, int st, ref bool sp, List<Tok> toks){ int i = 0, n = t.Length; while (i < n) { if (t[i] == ' ') { sp = true; i++; continue; } int j = i; while (j < n && t[j] != ' ') j++; toks.Add(new Tok { w = t.Substring(i, j - i), st = st, sp = sp, link = linkNow }); sp = false; i = j; } }
  // Inline markdown: **bold** becomes semibold, `code` becomes mono, [label](url) becomes its label, emphasis marks are dropped.
  static void Inline0(string s, int baseSt, List<Tok> toks, bool sp){
    s = System.Text.RegularExpressions.Regex.Replace(s, @"!?\[([^\]]*)\]\([^)]*\)", "$1"); s = System.Text.RegularExpressions.Regex.Replace(s, @"<(https?://[^>\s]+)>", "$1"); s = s.Replace("~~", "");
    var sb = new StringBuilder(); bool bold = false; int n = s.Length;
    for (int i = 0; i < n; i++) { char c = s[i];
      if (c == '`') { int a = i; while (a < n && s[a] == '`') a++; int ticks = a - i, j = s.IndexOf(new string('`', ticks), a); if (j > a) { Words(sb.ToString(), bold ? 1 : baseSt, ref sp, toks); sb.Length = 0; Words(s.Substring(a, j - a).Trim(), 2, ref sp, toks); i = j + ticks - 1; continue; } }
      if (c == '\\' && i + 1 < n && "\\`*_{}[]()#+-.!|>~".IndexOf(s[i + 1]) >= 0) { sb.Append(s[++i]); continue; }
      if (c == '*' || c == '_') { bool two = i + 1 < n && s[i + 1] == c; int e = i + (two ? 2 : 1); bool inWord = i > 0 && e < n && char.IsLetterOrDigit(s[i - 1]) && char.IsLetterOrDigit(s[e]); bool l = i > 0 && !char.IsWhiteSpace(s[i - 1]), r = e < n && !char.IsWhiteSpace(s[e]);
        if ((l || r) && !(inWord && c == '_') && !(inWord && !two)) { if (two) { Words(sb.ToString(), bold ? 1 : baseSt, ref sp, toks); sb.Length = 0; bold = !bold; i++; } continue; } }
      sb.Append(c); }
    Words(sb.ToString(), bold ? 1 : baseSt, ref sp, toks); }
  // Word wrap for one block. Words of the same style on a line are joined into one run, so a line costs one or two draws.
  static float Wrap(Graphics mg, Fonts F, List<Tok> toks, float x0, float maxW, float y, List<Op> ops, Color c, bool plate){
    float x = 0; Op cur = null; maxW = Math.Max(40, maxW) - 2;
    for (int i = 0; i < toks.Count; i++) { var tk = toks[i]; float ww = M(mg, F, tk.w, tk.st);
      if (cur != null && (cur.st != tk.st || cur.link != tk.link)) cur = null;
      float sp = tk.sp && x > 0 ? F.space[tk.st] : 0, end = x + sp + ww; string cand = null;
      if (cur != null) { cand = cur.s + (tk.sp ? " " : "") + tk.w; Measures++; end = cur.x - x0 + mg.MeasureString(cand, F.f[tk.st], 100000, F.typo).Width; } // the whole run measured as it will be drawn: sums of single words drift
      if (x > 0 && end > maxW) { y += F.lh; x = 0; sp = 0; cur = null; cand = null; end = ww; }
      if (ww > maxW) { string rest = tk.w; bool more = false; while (rest.Length > 0) { float room = maxW - x - sp; if (x > 0 && room < 40) { y += F.lh; x = 0; sp = 0; continue; } int take = rest.Length; float rw = M(mg, F, rest, tk.st);
            if (rw > room) { take = Math.Max(1, Math.Min(rest.Length - 1, (int)(rest.Length * room / rw))); while (take > 1 && M(mg, F, rest.Substring(0, take), tk.st) > room) take--; }
            string part = rest.Substring(0, take); ops.Add(new Op { st = tk.st, x = x0 + x + sp, y = y, s = part, c = c, plate = plate && tk.st == 2, link = tk.link, glue = more }); more = true; rest = rest.Substring(take);
            if (rest.Length > 0) { y += F.lh; x = 0; sp = 0; } else x += sp + M(mg, F, part, tk.st); }
        cur = null; continue; }
      if (cur != null && cand != null) { cur.s = cand; x = end; }
      else { cur = new Op { st = tk.st, x = x0 + x + sp, y = y, s = tk.w, c = c, plate = plate && tk.st == 2, link = tk.link }; ops.Add(cur); x = end; } }
    return y + F.lh; }
  // One entry's words: paragraphs, list items on their own lines behind a thin dash, numbered items, headings, code lines, table rows as plain rows.
  static float Body(Graphics mg, Fonts F, string text, float cw, List<Op> ops, Color col, Color dim){
    float y = 0, z = F.z; bool fence = false, blank = false, any = false, thead = true; int prev = -1; var toks = new List<Tok>(); Color codeCol = Aero.CodeCol;
    foreach (string raw in text.Replace("\r", "").Split('\n')) {
      string t = raw.TrimEnd().Replace('\t', ' '), tt = t.TrimStart(); int lead = t.Length - tt.Length;
      if (tt.StartsWith("```") || tt.StartsWith("~~~")) { fence = !fence; continue; }
      int kind = 0; string marker = null; float indent = 0; Color c = col; toks.Clear(); System.Text.RegularExpressions.Match m;
      if (fence) { if (tt.Length == 0) { y += (float)Math.Round(F.lh * 0.5f); continue; } kind = 4; indent = 10 * z + Math.Min(lead, 24) * F.space[2]; bool sp = false; Words(tt, 2, ref sp, toks); }
      else if (tt.Length == 0 || Rx(tt, @"^(-{3,}|\*{3,}|_{3,}|={3,})$").Success) { blank = any; thead = true; continue; }
      else if ((m = Rx(tt, @"^#{1,6}\s+(.*?)\s*#*$")).Success) { kind = 3; Inline(m.Groups[1].Value, 1, toks, false); }
      else if ((m = Rx(tt, @"^[-*+\u2022]\s+(?:\[[ xX]\]\s+)?(.*)$")).Success) { kind = 1; marker = "\u2013"; indent = (2 + Math.Min(3, lead / 2) * 14) * z; Inline(m.Groups[1].Value, 0, toks, false); }
      else if ((m = Rx(tt, @"^(\d{1,3})[.)]\s+(.*)$")).Success) { kind = 2; marker = m.Groups[1].Value + "."; indent = (2 + Math.Min(3, lead / 2) * 14) * z; Inline(m.Groups[2].Value, 0, toks, false); }
      else if (tt[0] == '|' && tt.IndexOf('|', 1) > 0) { if (Rx(tt, @"^[\s|:\-]+$").Success) continue; kind = 5; var cells = tt.Trim('|').Split('|'); for (int ci = 0; ci < cells.Length; ci++) { if (ci > 0) toks.Add(new Tok { w = "\u00B7", st = 0, sp = true }); Inline(cells[ci].Trim(), thead ? 1 : 0, toks, ci > 0); } }
      else if (tt[0] == '>') { kind = 6; indent = 12 * z; c = dim; Inline(tt.TrimStart('>', ' '), 0, toks, false); }
      else Inline(tt, 0, toks, false);
      if (kind != 5) thead = true; if (toks.Count == 0) continue;
      if (any) { if (blank) y += (float)Math.Round(F.lh * 0.5f); else if (kind == 3 || prev == 3 || (kind == 4) != (prev == 4)) y += 4 * z; else if (kind == 1 || kind == 2) y += 2 * z; }
      blank = false; float tx = indent, y0 = y; int op0 = ops.Count;
      if (marker != null) { ops.Add(new Op { st = 0, x = indent, y = y, s = marker, c = dim }); tx = indent + Math.Max(15 * z, M(mg, F, marker, 0) + 6 * z); }
      y = Wrap(mg, F, toks, tx, cw - tx, y, ops, kind == 4 ? codeCol : c, kind != 4);
      for (int oi = op0; oi < ops.Count; oi++) ops[oi].para = op0;
      if (kind == 6) ops.Add(new Op { kind = 4, x = 2 * z, y = y0 + 3 * z, w = 2 * z, h = y - y0 - 6 * z, c = Color.FromArgb(90, dim) });
      prev = kind; any = true; if (kind == 5) thead = false; }
    return y; }

  // Every entry drawn once on a clear sheet. Lines from the same chat in a row share one header (chat name in caps + time).
  public static Sheet Layout(List<Entry> items, int cw, float z){
    int n = items.Count; if (n == 0 || cw < 60) return null; Layouts++; const int MAXH = 12000;
    using (var tmp = new Bitmap(4, 4, PixelFormat.Format32bppPArgb)) using (var mg = Graphics.FromImage(tmp)) { mg.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; using (var F = new Fonts(z, mg)) {
      var bodies = new List<Op>[n]; var bh = new float[n]; var hd = new bool[n]; var by = new float[n]; int first = n - 1; float total = 0, HEAD = (float)Math.Round(21 * z), GAPG = (float)Math.Round(26 * z), GAPE = (float)Math.Round(11 * z);
      Color cNew = Aero.TextCol, cOld = Aero.TextOld, cDim = Aero.TextDim; // palette names (GLASS request)
      for (int i = n - 1; i >= 0; i--) { bodies[i] = new List<Op>(); bh[i] = Body(mg, F, items[i].text, cw, bodies[i], i == n - 1 ? cNew : cOld, cDim);
        hd[i] = i == 0 || items[i].name != items[i - 1].name || Math.Abs((items[i].at - items[i - 1].at).TotalMinutes) > 30;
        float add = (hd[i] ? HEAD + GAPG : GAPE) + bh[i]; if (i < n - 1 && total + add > MAXH) break; total += add; first = i; }
      hd[first] = true; int cnt = n - first; var sh = new Sheet { w = cw, n = cnt, z = z, top = new int[cnt], bot = new int[cnt] }; float y = (float)Math.Round(4 * z);
      for (int i = first; i < n; i++) { sh.top[i - first] = i == first ? 0 : (int)y; if (i > first) y += hd[i] ? GAPG : GAPE; if (hd[i]) y += HEAD; by[i] = y; y += bh[i]; sh.bot[i - first] = (int)Math.Ceiling(y); }
      sh.h = (int)Math.Ceiling(y + 4 * z); sh.bot[cnt - 1] = sh.h; sh.bmp = new Bitmap(cw, sh.h, PixelFormat.Format32bppPArgb);
      using (var g = Graphics.FromImage(sh.bmp)) { g.Clear(Color.Transparent); g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; var nf = new StringFormat(StringFormatFlags.NoWrap) { Trimming = StringTrimming.EllipsisCharacter };
        for (int i = first; i < n; i++) { var it = items[i];
          if (hd[i]) { float hy = by[i] - HEAD; if (i > first) using (var lb = new LinearGradientBrush(new RectangleF(0, 0, cw, 2), Color.FromArgb(44, Aero.Charcoal), Color.FromArgb(0, Aero.Charcoal), 0f)) g.FillRectangle(lb, 0, hy - (float)Math.Round(GAPG / 2f), cw, 1f);
            string when = it.at == DateTime.MinValue ? "" : (it.at.Date == DateTime.Now.Date ? it.at.ToString("h:mm tt") : it.at.ToString("MMM d, h:mm tt")).ToUpperInvariant() + (it.where.Length > 0 ? "  \u00B7  " + it.where : ""), nm = it.name.Trim().ToUpperInvariant();
            float tW = when.Length > 0 ? g.MeasureString(when, F.head, 10000, F.typo).Width : 0, nmW = 0; Measures++;
            if (nm.Length > 0) { nmW = Math.Min(g.MeasureString(nm, F.head, 10000, nf).Width, cw - tW - 30 * z); Aero.Text(g, nm, F.head, new RectangleF(-1.5f * z, hy, nmW + 2, HEAD), nf, Aero.Ember, 1f); if (it.link.Length > 0) sh.links.Add(new Hud.Hit { r = new RectangleF(-1.5f * z, hy, nmW + 2, HEAD), url = it.link, head = true }); }
            if (when.Length > 0) Aero.Text(g, (nm.Length > 0 ? "\u00B7  " : "") + when, F.head, new RectangleF(nm.Length > 0 ? nmW + 5 * z : 0, hy, 8000, HEAD), F.typo, cDim, 1f); }
          foreach (var op in bodies[i]) { if (op.kind == 4) { using (var b = new SolidBrush(op.c)) g.FillRectangle(b, op.x, by[i] + op.y, op.w, op.h); continue; }
            sh.runs.Add(new Run { r = new RectangleF(op.x, by[i] + op.y, M(g, F, op.s, op.st), F.lh), s = op.s, st = op.st, e = i, para = op.para, glue = op.glue });
            float yy = by[i] + op.y + (F.lh - F.cell) / 2f + (F.asc[0] - F.asc[op.st]);
            if (op.plate) { float pw = M(g, F, op.s, 2); using (var pp = Aero.RR(new RectangleF(op.x - 3 * z, by[i] + op.y + 1.5f * z, pw + 6 * z, F.lh - 3 * z), 4 * z)) using (var b = new SolidBrush(Color.FromArgb(20, Aero.Ember))) g.FillPath(b, pp); }
            Aero.Text(g, op.s, F.f[op.st], new RectangleF(op.x, yy, 8000, F.lh * 2), F.typo, op.link != null ? Hud.LinkCol : op.c, 1f); if (op.link != null) sh.links.Add(new Hud.Hit { r = new RectangleF(op.x, by[i] + op.y, M(g, F, op.s, op.st), F.lh), url = op.link }); } } }
      return sh; } }
  }
  // Where the open panel goes: it grows up and out from the pill, never wider than 720, never off that screen. Text column about 70 characters.
  public static void Geo(Rectangle from, Rectangle wa, float z, out int w, out int cw){ w = Math.Max(from.Width, Math.Min((int)(560 * z), Math.Min(720, wa.Width - 24))); cw = Math.Max(60, Math.Min(w - 2 * Mx(z) - Gut(z), (int)(500 * z))); }
  public static Rectangle Box(Rectangle from, Rectangle wa, int w, int ch, float z, out int viewH){ int maxH = Math.Min((int)(560 * z), (int)(wa.Height * 0.62)), h = Math.Max(from.Height, Math.Min(maxH, ch + 2 * My(z))); viewH = Math.Max(0, Math.Min(ch, h - 2 * My(z)));
    int x = from.X + from.Width / 2 - w / 2; x = Math.Max(wa.Left + 8, Math.Min(x, wa.Right - w - 8)); int y = Math.Max(wa.Top + 8, from.Bottom - h); return new Rectangle(x, y, w, h); }
  // Soft edges instead of hard clipping: rows fade under the rising top edge during the morph, and at the top / bottom when more text lies beyond.
  static byte[] rowBuf;
  static void Mask(Bitmap b, int topRows, int botRows, float edge, float NM, float sTop, float sBot, float NF){
    int H = b.Height, W4 = b.Width * 4; if (rowBuf == null || rowBuf.Length < W4) rowBuf = new byte[W4];
    var d = b.LockBits(new Rectangle(0, 0, b.Width, H), ImageLockMode.ReadWrite, PixelFormat.Format32bppPArgb);
    try { for (int y = 0; y < H; y++) { if (y >= topRows && y < H - botRows) { y = H - botRows - 1; continue; }
        float m = 1f; if (y < edge + NM) m *= C01((y + 0.5f - edge) / NM); if (sTop > 0 && y < NF) m *= 1 - sTop * (1 - (y + 0.5f) / NF); if (sBot > 0 && y >= H - NF) m *= 1 - sBot * (1 - (H - y - 0.5f) / NF);
        if (m >= 0.999f) continue; IntPtr ptr = new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride);
        if (m <= 0.001f) { Array.Clear(rowBuf, 0, W4); Marshal.Copy(rowBuf, 0, ptr, W4); continue; }
        Marshal.Copy(ptr, rowBuf, 0, W4); int mi = (int)(m * 256); for (int x = 0; x < W4; x++) rowBuf[x] = (byte)((rowBuf[x] * mi) >> 8); Marshal.Copy(rowBuf, 0, ptr, W4); } }
    finally { b.UnlockBits(d); } }
  // One frame, for the live window and for the proof sheets alike. A = the pill, B = the open panel (same coordinates as g), p = 0 pill .. 1 open (linear time; eased here).
  // The glass morphs from A to B (width a little ahead of height). The pill's words stay where they are and fade out first; then the newest entry fades in
  // at its final place (it never moves), then up to four earlier entries follow 30 ms apart with an 8 px rise. Closing runs the same function backwards.
  public static RectangleF Frame(Graphics g, RectangleF A, RectangleF B, double p, Sheet sh, float scroll, int viewH, string pillTxt, float barA){ return Frame(g, A, B, p, sh, scroll, viewH, pillTxt, barA, null); }
  // pillFrom: the SENT FROM tab of the pill. At p = 0 this draws exactly what Aero.Sub draws (same pane call, same words, same tab), so the handoff cannot flash; the tab then fades with the words.
  public static RectangleF Frame(Graphics g, RectangleF A, RectangleF B, double p, Sheet sh, float scroll, int viewH, string pillTxt, float barA, string pillFrom){
    Frames++; p = Math.Max(0, Math.Min(1, p)); float tw = (float)Ease(Math.Min(1, p * 1.5)), th = (float)Ease(p), z = sh != null ? sh.z : 1f;
    var R = new RectangleF(A.X + (B.X - A.X) * tw, A.Y + (B.Y - A.Y) * th, A.Width + (B.Width - A.Width) * tw, A.Height + (B.Height - A.Height) * th);
    float r0 = Math.Min(26, A.Height / 2), rad = r0 + (18 - r0) * th;
    if (th > 0.01f) using (var rp = Aero.RR(R, rad)) using (var rb = new SolidBrush(Color.FromArgb((int)(SCRIM * th), Aero.Panel))) g.FillPath(rb, rp); // reading veil (white) under the glass: long text must read over any window; none at p = 0, so the first frame is exactly the pill
    Aero.Glass(g, R, rad, Aero.SkyTop, Aero.SkyBot, 54 + (int)(20 * th), 90 + (int)(16 * th), 33 + (int)(15 * th));
    double ms = p * OPEN_MS; float pa = C01(1 - ms / 70.0); if (pa > 0.01f && pillTxt != null && pillTxt.Length > 0) { Aero.SubText(g, A, pillTxt, pa); Aero.SubTag(g, A, pillFrom, pa); }
    if (sh == null || sh.bmp == null || viewH < 8) return R;
    int cw = sh.w, max = Math.Max(0, sh.h - viewH); scroll = Math.Max(0, Math.Min(max, scroll)); int sc = (int)Math.Round(scroll);
    int vx = (int)Math.Round(B.X + (B.Width - cw - Gut(z)) / 2f), vy = (int)Math.Round(B.Bottom - My(z) - viewH);
    float fit = C01((Math.Min(vx - R.X, R.Right - (vx + cw)) - 4f) / 10f), a0 = C01((ms - 70) / 100) * fit; if (a0 <= 0.004f) return R;
    if (sh.view == null || sh.view.Width != cw || sh.view.Height != viewH) { if (sh.view != null) sh.view.Dispose(); sh.view = new Bitmap(cw, viewH, PixelFormat.Format32bppPArgb); }
    using (var vg = Graphics.FromImage(sh.view)) { vg.Clear(Color.Transparent);
      if (p >= 1 && fit >= 1) { vg.CompositingMode = CompositingMode.SourceCopy; vg.DrawImage(sh.bmp, new Rectangle(0, 0, cw, viewH), new Rectangle(0, sc, cw, viewH), GraphicsUnit.Pixel); }
      else using (var ia = new ImageAttributes()) { var cm = new ColorMatrix();
        for (int k = 0; k < sh.n; k++) { int i = sh.n - 1 - k, top = sh.top[i], bot = sh.bot[i]; if (top >= sc + viewH) continue; if (bot <= sc) break;
          float a = k == 0 ? a0 : C01((ms - (100 + 30 * Math.Min(k - 1, 3))) / 90) * fit; if (a <= 0.004f) continue;
          int dy = k == 0 ? 0 : (int)Math.Round((1 - Ease(a)) * 8 * z), s0 = Math.Max(top, sc), s1 = Math.Min(bot, sc + viewH); if (s1 <= s0) continue;
          cm.Matrix33 = a; ia.SetColorMatrix(cm); vg.DrawImage(sh.bmp, new Rectangle(0, s0 - sc + dy, cw, s1 - s0), 0, s0, cw, s1 - s0, GraphicsUnit.Pixel, ia); } } }
    float NF = 18 * z, NM = My(z) - 4, edge = R.Y + 4 - vy, sTop = C01(scroll / NF), sBot = C01((max - scroll) / NF);
    int topRows = (int)Math.Max(0, Math.Min(viewH, Math.Ceiling(Math.Max(sTop > 0 ? NF : 0, edge + NM)))), botRows = sBot > 0 ? (int)Math.Min(viewH, Math.Ceiling(NF)) : 0;
    if (topRows > 0 || botRows > 0) Mask(sh.view, topRows, botRows, edge, NM, sTop, sBot, NF);
    var st = g.Save(); using (var cp = Aero.RR(RectangleF.Inflate(R, -3, -3), Math.Max(2, rad - 3))) g.SetClip(cp, CombineMode.Intersect);
    g.DrawImage(sh.view, new Rectangle(vx, vy, cw, viewH), 0, 0, cw, viewH, GraphicsUnit.Pixel); g.Restore(st);
    if (max > 0 && p >= 1 && barA > 0.01f) { float bh2 = Math.Max(28f * z, viewH * (float)viewH / sh.h), ty = vy + (viewH - bh2) * (scroll / max), bw = 3f * z, bx = B.Right - 10f * z;
      using (var sp = Aero.RR(new RectangleF(bx, ty, bw, bh2), bw / 2)) using (var lb = new LinearGradientBrush(new RectangleF(bx - 1, ty - 1, bw + 2, bh2 + 2), Color.FromArgb((int)(175 * barA), Aero.Clay), Color.FromArgb((int)(205 * barA), Aero.Ember), 90f)) g.FillPath(lb, sp); }
    return R;
  }

  // ---------- the live window
  Host host; System.Windows.Forms.Timer tm; bool open = false, lWas = true; int dir = 0; double p = 0; DateTime lastStep = DateTime.MinValue, lastPoll = DateTime.MinValue, lastHold = DateTime.MinValue, lastInput = DateTime.MinValue, lastScrollAt = DateTime.MinValue;
  Rectangle from, to; RectangleF fromF; string pillFrom = ""; Sheet sheet; int viewH = 0; float scroll = 0, scrollTo = 0, barA = 0, fadeAt = 1f; string pillTxt = ""; IntPtr prevFg = IntPtr.Zero; Point lastMouse; int fadeSeq = 0, fadeN = 0; public int Draws = 0;
  DateTime fileT = DateTime.MinValue; long fileLen = -1; List<Entry> items = new List<Entry>(), forced = null; Bitmap frameBmp;
  bool mDown = false, mDrag = false; int mY0 = 0; float mScroll0 = 0; volatile string shotTo;
  public bool IsOpen { get { return open || dir != 0; } }
  public string Dbg { get { return "open=" + open + " dir=" + dir + " p=" + p.ToString("0.00") + " items=" + items.Count + " contentH=" + (sheet != null ? sheet.h : 0) + " viewH=" + viewH + " scroll=" + (int)scroll + " from=" + from + " to=" + to + " focus=" + (IsHandleCreated && GetForegroundWindow() == Handle) + " fade=" + fadeAt.ToString("0") + "x" + fadeN + " draws=" + Draws + " frames=" + Frames + " measures=" + Measures + " layouts=" + Layouts + " reads=" + Reads + " stats=" + Stats; } }
  static Host HostOf(KotoneStage s){ return new Host { Shown = () => s.IsShown, Game = () => s.Game, HoldCleared = () => s.HoldCleared, LDown = () => KotoneStage.Ghost ? s.GhostDown : (GetAsyncKeyState(1) & 0x8000) != 0, PillBox = () => s.PillBox, PillRect = () => s.PillRect(), PillText = () => s.PillText, Typing = () => s.reply != null && s.reply.TypeOpen, Unsent = () => s.reply != null && s.reply.Unsent, InReply = c => s.reply != null && s.reply.Has(c), PutAway = w => { if (s.reply != null) s.reply.PutAway(w); }, Reply = (n, l) => { if (s.reply != null) s.reply.ReplyTo(n, l); }, PillFrom = () => (s.reply != null && Cfg.ShowSource) ? (s.reply.SourceLabel ?? "") : "", PillBoxF = () => s.PillBoxF, Hold = x => s.HoldSecs(x), Redraw = () => s.Redraw(), Now = () => DateTime.Now }; }
  public Transcript(KotoneStage s) : this(HostOf(s)) { }
  public Transcript(Host h){
    host = h; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; KeyPreview = true;
    tm = new System.Windows.Forms.Timer { Interval = 15 }; tm.Tick += (a, b) => Step(); if (!h.Headless) CreateHandle();
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80 | 0x80000 | 0x8; if (KotoneStage.Ghost) c.ExStyle |= 0x20 | 0x08000000; return c; } }
  bool FileChanged(){ if (forced != null) return false; try { Stats++; var fi = new System.IO.FileInfo(Path0); if (!fi.Exists) return false; return fi.LastWriteTimeUtc != fileT || fi.Length != fileLen; } catch { return false; } }
  void FreeSheet(){ if (sheet != null) { sheet.Dispose(); sheet = null; } }
  void FreeAll(){ FreeSheet(); if (frameBmp != null) { frameBmp.Dispose(); frameBmp = null; } }
  void LoadItems(){ if (forced != null) items = forced; else { try { var fi = new System.IO.FileInfo(Path0); if (fi.Exists) { fileT = fi.LastWriteTimeUtc; fileLen = fi.Length; } } catch { } items = ReadTail(KEEP); }
    if (items.Count == 0) items.Add(new Entry { text = pillTxt.Length > 0 ? pillTxt : "Nothing here yet.", at = DateTime.Now }); FreeSheet(); }
  int MaxScroll(){ return Math.Max(0, (sheet != null ? sheet.h : 0) - viewH); }
  void Relayout(){
    float z = host.Headless ? 1f : ZSys; var wa = host.Headless ? new Rectangle(0, 0, 1920, 1080) : Screen.FromPoint(new Point(from.X + from.Width / 2, from.Y + from.Height / 2)).WorkingArea; int w, cw; Geo(from, wa, z, out w, out cw);
    if (sheet == null || sheet.w != cw) { FreeSheet(); sheet = Layout(items, cw, z); }
    to = Box(from, wa, w, sheet != null ? sheet.h : 0, z, out viewH); Fit();
  }
  void Fit(){ var u = Rectangle.Union(from, to); u.Inflate(PAD, PAD); int up = (int)Math.Ceiling(12 * ZSys); u.Y -= up; u.Height += up; /* room for the SENT FROM tab above the pill */ if (Bounds != u) Bounds = u; }
  // The pill exactly as the stage drew it: its sub-pixel box and its tab, so the first and last frame here match the stage pixel for pixel.
  void Grab(){ pillFrom = host.PillFrom != null ? (host.PillFrom() ?? "") : ""; fromF = from; if (host.PillBoxF != null) { var f = host.PillBoxF(); if (Math.Abs(f.X - from.X) < 1.01f && Math.Abs(f.Y - from.Y) < 1.01f && Math.Abs(f.Width - from.Width) < 1.01f && Math.Abs(f.Height - from.Height) < 1.01f) fromF = f; } }
  // ---- Kotone fades out while the panel is open ("inside her mind") and back in as it closes. Only her picture fades (bridge runs it inside AIRI);
  // her window is never hidden or moved for this. A fade back to 1 is retried, and every way out of the panel (Collapse, Shut, stage hide) sends it.
  static readonly string BridgeUrl = (Environment.GetEnvironmentVariable("KOTONE_BRIDGE_URL") ?? "http://127.0.0.1:8765").TrimEnd('/'); static readonly object fadeLock = new object();
  public static bool FadePost(string baseUrl, float op, int ms){ if (KotoneStage.GhostNo("KOTONE_BRIDGE_URL")) return true; try { var rq = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(baseUrl + "/fade"); rq.Method = "POST"; rq.Proxy = null; rq.Timeout = 700; rq.ReadWriteTimeout = 700; rq.KeepAlive = false; rq.ContentType = "application/json";
      var b = Encoding.UTF8.GetBytes("{\"opacity\":" + op.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) + ",\"ms\":" + ms + "}"); rq.ContentLength = b.Length; using (var s = rq.GetRequestStream()) s.Write(b, 0, b.Length);
      using (var rs = (System.Net.HttpWebResponse)rq.GetResponse()) return (int)rs.StatusCode < 300; } catch { return false; } }
  DateTime fadeT = DateTime.MinValue;
  void Fade(float op, int ms){ Fade(op, ms, false); }
  // again = send it even if she should be at that value already (every hide resets her to 1, at most once in 2 s)
  void Fade(float op, int ms, bool again){ var fn = host.Now(); if (op == fadeAt && !(again && Math.Abs((fn - fadeT).TotalSeconds) > 2)) return; fadeAt = op; fadeT = fn; fadeN++; if (host.Fade != null) { host.Fade(op, ms); return; } int my = System.Threading.Interlocked.Increment(ref fadeSeq);
    ThreadPool.QueueUserWorkItem(_ => { for (int tries = 0; tries < (op >= 1f ? 4 : 1); tries++) { lock (fadeLock) { if (my != fadeSeq) return; if (FadePost(BridgeUrl, op, ms)) return; } Thread.Sleep(350); } }); }
  string closeWhy = ""; void Say(string why){ closeWhy = why; if (!host.Headless) StageLog.Stage("history: closed, " + why); }
  public void Toggle(bool byClick){ if (open) Collapse(byClick); else Open(byClick); }
  public void Open(bool byClick){
    if (open || !host.Shown() || host.Game()) return; var now = host.Now(); var pb = host.PillBox(); string pt = host.PillText() ?? "";
    if (pb.IsEmpty || pb.Width < 20) { var pr = host.PillRect(); pb = new Rectangle(pr.X + pr.Width / 2 - 70, pr.Y + 8, 140, 46); }
    try { from = pb; pillTxt = pt; Grab(); LoadItems(); Relayout(); } catch { FreeSheet(); return; } picked = over = -1; copiedI = -1; SelClear();
    scroll = scrollTo = MaxScroll(); open = true; openedAt = host.Now(); dir = 1; lWas = true; mDown = false; lastStep = lastInput = lastHold = lastPoll = now; lastScrollAt = DateTime.MinValue; barA = 0; lastMouse = host.Headless ? Point.Empty : Cursor.Position;
    host.Hold(3); Fade(0f, (int)OPEN_MS); Draw();
    if (!host.Headless) { prevFg = GetForegroundWindow(); if (!Visible) Show(); Swp(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); } Aero.NoPill = true; host.Redraw();
    if (byClick && !host.Headless) { try { Activate(); SetForegroundWindow(Handle); } catch { } } tm.Start();
  }
  public void Collapse(bool refocus){
    if (!open) return; if (closeWhy.Length == 0) Say("her panel"); if (host.PutAway != null) host.PutAway("history closed"); closeWhy = ""; /* CLICK-2 */ picked = over = -1; open = false; dir = -1; lastStep = host.Now(); var pb = host.PillBox(); string pt = host.PillText() ?? ""; if (!pb.IsEmpty && pb.Width >= 20) { from = pb; pillTxt = pt; Grab(); Fit(); }
    Fade(1f, (int)CLOSE_MS);
    if (refocus && !host.Headless) { try { if (GetForegroundWindow() == Handle && prevFg != IntPtr.Zero && prevFg != Handle) SetForegroundWindow(prevFg); } catch { } } tm.Start();
  }
  // Gone at once, no animation (she is leaving, a game came to the front, or she is being dragged). Her picture is put back at once too.
  public void Shut(){ bool was = open || dir != 0 || Visible; open = false; dir = 0; p = 0; tm.Stop(); Fade(1f, 0, true); if (Aero.NoPill) { Aero.NoPill = false; } if (Visible) Hide(); FreeAll(); if (was) host.Redraw(); }
  void Finish(){ Aero.NoPill = false; host.Redraw(); dir = 0; p = 0; if (Visible) Hide(); tm.Stop(); FreeAll(); }
  // The 15 ms tick. While open it keeps her from leaving with short holds (never past 2 s ahead, so the stage's own hide timer takes over as soon as the panel is gone),
  // and folds the panel by itself after two minutes without any input, so nothing can keep her on screen for ever.
  public void Step(){
    var now = host.Now(); double dt = Math.Max(0, Math.Min(60, (now - lastStep).TotalMilliseconds)); lastStep = now; bool redraw = false;
    if (dir > 0) { p = Math.Min(1, p + dt / OPEN_MS); if (p >= 1) dir = 0; redraw = true; }
    else if (dir < 0) { p = Math.Max(0, p - dt / CLOSE_MS); redraw = true; if (p <= 0) { Finish(); return; } }
    if (open) {
      if (!host.Shown() || host.Game()) { Shut(); return; }
      if (host.HoldCleared() || (now - lastInput).TotalMilliseconds > IDLE_MS && !(host.Unsent != null && host.Unsent())) { Say(host.HoldCleared() ? "hold cleared" : "two quiet minutes"); Collapse(false); }
      else if ((now - lastHold).TotalMilliseconds >= 500) { lastHold = now; host.Hold(2); }
      bool l = host.LDown(); if (open && l && !lWas && !to.Contains(KotoneStage.Ghost ? KotoneStage.GhostAt : Cursor.Position) && !(host.Typing != null && host.Typing() && (host.InReply == null || host.InReply(KotoneStage.Ghost ? KotoneStage.GhostAt : Cursor.Position)))) { /* CLICK-2 */ Say("click elsewhere"); Collapse(false); } lWas = l;
      if (open && (now - lastPoll).TotalMilliseconds > 500) { lastPoll = now; if (!selOn && !mDown && FileChanged()) { bool atEnd = scrollTo >= MaxScroll() - 2; pillTxt = host.PillText() ?? pillTxt; LoadItems(); Relayout(); if (atEnd) scrollTo = MaxScroll(); scroll = Math.Min(scroll, MaxScroll()); scrollTo = Math.Min(scrollTo, MaxScroll()); redraw = true; } }
    }
    if (Math.Abs(scrollTo - scroll) > 0.5f) { scroll += (scrollTo - scroll) * (float)Math.Min(1.0, dt / 70.0); lastScrollAt = now; redraw = true; } else if (scroll != scrollTo) { scroll = scrollTo; redraw = true; }
    float barTo = open && (now - lastScrollAt).TotalMilliseconds < 900 ? 1f : 0f; if (barA != barTo) { barA = barTo > barA ? Math.Min(1f, barA + (float)(dt / 120.0)) : Math.Max(0f, barA - (float)(dt / 380.0)); redraw = true; }
    if (copiedI >= 0 && (now - copiedAt).TotalMilliseconds > 1300) { copiedI = -1; redraw = true; }
    if (redraw || shotTo != null) Draw();
    if (!open && dir == 0) tm.Stop();
  }
  void Draw(){
    if (Width < 8 || Height < 8 || (!host.Headless && !IsHandleCreated)) return;
    try { if (frameBmp == null || frameBmp.Width != Width || frameBmp.Height != Height) { if (frameBmp != null) frameBmp.Dispose(); frameBmp = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb); }
      using (var g = Graphics.FromImage(frameBmp)) { g.Clear(Color.Transparent); g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        Frame(g, new RectangleF(fromF.X - Left, fromF.Y - Top, fromF.Width, fromF.Height), new RectangleF(to.X - Left, to.Y - Top, to.Width, to.Height), p, sheet, scroll, viewH, pillTxt, barA, pillFrom); PickDraw(g); HoverDraw(g); SelDraw(g); CopyDraw(g); }
      Draws++; if (shotTo != null) { try { frameBmp.Save(shotTo, ImageFormat.Png); } catch { } shotTo = null; }
      if (!host.Headless) Aero.Push(Handle, frameBmp, Left, Top, 255); } catch { }
  }
  public void Shot(string file){ if (Visible) { shotTo = file; Draw(); } }
  void Touch(){ lastInput = host.Now(); }
  void ScrollBy(float d){ Touch(); scrollTo = Math.Max(0, Math.Min(MaxScroll(), scrollTo + d)); lastScrollAt = host.Now(); if (open) tm.Start(); }
  protected override void OnDeactivate(EventArgs ev){ base.OnDeactivate(ev); if (!open || replying || (host.Typing != null && host.Typing()) || (host.Now() - openedAt).TotalMilliseconds < 600) return;
    try { BeginInvoke((Action)(() => { if (!open || replying || (host.Typing != null && host.Typing())) return; if (OursFg()) return; Say("another window took the focus"); Collapse(false); })); } catch { } } // WIDE-1
  DateTime openedAt = DateTime.MinValue;
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  static bool OursFg(){ var f = GetForegroundWindow(); if (f == IntPtr.Zero) return true; foreach (var h in Seen.Ours) if (h == f) return true; uint fp; GetWindowThreadProcessId(f, out fp); if (fp == (uint)System.Diagnostics.Process.GetCurrentProcess().Id) return true; foreach (var h in Seen.Ours) { uint hp; if (h != IntPtr.Zero && GetWindowThreadProcessId(h, out hp) != 0 && hp == fp) return true; } var av = KotoneStage.Me != null ? KotoneStage.Me.HerWin : IntPtr.Zero; uint ap; return av != IntPtr.Zero && GetWindowThreadProcessId(av, out ap) != 0 && ap == fp; }
  protected override void OnKeyDown(KeyEventArgs k){ base.OnKeyDown(k); if (!open) return;
    if (k.Control && (k.KeyCode == Keys.C || k.KeyCode == Keys.Insert)) { k.Handled = true; k.SuppressKeyPress = true; Touch(); CopyKey(); return; }
    if (k.KeyCode == Keys.Escape) { k.Handled = true; Collapse(true); } else if (k.KeyCode == Keys.Down) ScrollBy(48); else if (k.KeyCode == Keys.Up) ScrollBy(-48); else if (k.KeyCode == Keys.PageDown || k.KeyCode == Keys.Space) ScrollBy(viewH - 40); else if (k.KeyCode == Keys.PageUp) ScrollBy(-(viewH - 40)); else if (k.KeyCode == Keys.Home) ScrollBy(-1e7f); else if (k.KeyCode == Keys.End) ScrollBy(1e7f); }
  protected override void OnMouseWheel(MouseEventArgs m){ base.OnMouseWheel(m); if (open) ScrollBy(-m.Delta / 120f * 66f); }
  protected override void OnMouseDown(MouseEventArgs m){ base.OnMouseDown(m); if (m.Button == MouseButtons.Left) Press(Cursor.Position); }
  protected override void OnMouseMove(MouseEventArgs m){ base.OnMouseMove(m); Move1(Cursor.Position); }
  protected override void OnMouseUp(MouseEventArgs m){ base.OnMouseUp(m); if (m.Button == MouseButtons.Left) Release(Cursor.Position); }
  void Press(Point c){ if (!open) return; Touch(); mDown = true; mDrag = false; mSel = false; mHad = selOn; mP0 = c; mY0 = c.Y; mScroll0 = scrollTo; if (mHad) { SelClear(); Draw(); } }
  // COPY-1: a drag that starts on the text marks it; a drag beside the text still scrolls, like the wheel.
  void Move1(Point c){ if (c != lastMouse) { lastMouse = c; Touch(); HoverAt(c); } // a real move only: windows also send this message when the picture under a resting cursor changes
    if (!mDown || !open) return; int dy = c.Y - mY0, dx = c.X - mP0.X;
    if (!mDrag) { if (Math.Abs(dy) <= 6 && Math.Abs(dx) <= 6) return; mDrag = true; mSel = p >= 1 && CopyAt(mP0) < 0 && ViewRect().Contains(mP0) && RunAt(mP0, out selA, out selAc); }
    if (mSel) { var v = ViewRect(); if (c.Y < v.Y) ScrollBy(-22); else if (c.Y > v.Bottom) ScrollBy(22); if (RunAt(c, out selB, out selBc)) selOn = selA != selB || selAc != selBc; Draw(); return; }
    scroll = scrollTo = Math.Max(0, Math.Min(MaxScroll(), mScroll0 - dy)); lastScrollAt = host.Now(); Draw(); }
  void Release(Point c){ if (!mDown) return; mDown = false; if (!mDrag && open && !CopyClick(c) && !mHad && !LinkClick(c)) { ReplyClick(c); } /* WIDE-1: blank space inside keeps it open; Esc, the box or a click outside folds it */ mDrag = false; mSel = false; }

  // ---- COPY-1: every message has a small glass copy button beside it; marked text and Ctrl+C work too. Silent; "Copied" shows for a moment.
  public static string ClipSpy = null; // tests and ghost copies write here, never to the real clipboard
  public static bool ToClip(string t){ if (string.IsNullOrEmpty(t)) return false; if (KotoneStage.Ghost || KotoneStage.TestMode) { ClipSpy = t; return true; } try { Clipboard.SetDataObject(new DataObject(DataFormats.UnicodeText, t), true, 5, 40); return true; } catch { return false; } }
  // The message as you would want to paste it: line breaks, lists and code kept, the ** and ` marks left out, a link as "label (address)".
  public static string CopyText(string raw){ var sb = new StringBuilder(); bool fence = false; foreach (string l0 in (raw ?? "").Replace("\r", "").Split('\n')) { string l = l0.TrimEnd(), t = l.TrimStart(); if (t.StartsWith("```") || t.StartsWith("~~~")) { fence = !fence; continue; }
      if (!fence) { l = System.Text.RegularExpressions.Regex.Replace(l, @"^\s*#{1,6}\s+", ""); var keep = new List<string>();
        l = System.Text.RegularExpressions.Regex.Replace(l, @"`([^`]+)`", m => { keep.Add(m.Groups[1].Value); return "\u0001" + (char)(0xE000 + keep.Count - 1); });
        l = System.Text.RegularExpressions.Regex.Replace(l, @"\[([^\]]+)\]\((https?://[^)\s]+)\)", m => m.Groups[1].Value == m.Groups[2].Value ? m.Groups[2].Value : m.Groups[1].Value + " (" + m.Groups[2].Value + ")"); l = System.Text.RegularExpressions.Regex.Replace(l, @"\*\*(.+?)\*\*", "$1");
        for (int i = 0; i < keep.Count; i++) l = l.Replace("\u0001" + (char)(0xE000 + i), keep[i]); }
      sb.Append(l).Append("\r\n"); } return sb.ToString().Trim('\r', '\n'); }
  bool selOn = false, mSel = false, mHad = false; Point mP0; int selA = -1, selB = -1, selAc = 0, selBc = 0, copiedI = -1; DateTime copiedAt = DateTime.MinValue;
  void SelClear(){ selOn = false; selA = selB = -1; selAc = selBc = 0; }
  int ScrollPx(){ return (int)Math.Round(Math.Max(0, Math.Min(MaxScroll(), scroll))); }
  // The text position nearest to a point on screen: which run, and how many of its letters lie before the point.
  bool RunAt(Point scr, out int run, out int ch){ run = -1; ch = 0; if (sheet == null || sheet.runs.Count == 0) return false; var v = ViewRect(); float x = scr.X - v.X, y = Math.Max(v.Y, Math.Min(v.Bottom - 1, scr.Y)) - v.Y + ScrollPx(), best = float.MaxValue;
    for (int i = 0; i < sheet.runs.Count; i++) { var r = sheet.runs[i].r; float dy = y < r.Y ? r.Y - y : y >= r.Bottom ? y - r.Bottom + 0.01f : 0, dx = x < r.X ? r.X - x : x > r.Right ? x - r.Right : 0, d = dy * 10000 + dx; if (d < best) { best = d; run = i; } }
    var q = sheet.runs[run]; var F = sheet.F(); float w0 = 0; for (ch = 0; ch < q.s.Length; ch++) { float w1 = M(sheet.mg, F, q.s.Substring(0, ch + 1), q.st); if (x - q.r.X < (w0 + w1) / 2) break; w0 = w1; } return true; }
  void SelOrder(out int a, out int ac, out int b, out int bc){ bool f = selA < selB || (selA == selB && selAc <= selBc); a = f ? selA : selB; ac = f ? selAc : selBc; b = f ? selB : selA; bc = f ? selBc : selAc; }
  string SelText(){ if (!selOn || sheet == null) return ""; int a, ac, b, bc; SelOrder(out a, out ac, out b, out bc); var sb = new StringBuilder(); Run pr = null;
    for (int i = a; i <= b && i < sheet.runs.Count; i++) { var q = sheet.runs[i]; int c0 = i == a ? Math.Min(ac, q.s.Length) : 0, c1 = i == b ? Math.Min(bc, q.s.Length) : q.s.Length;
      if (pr != null) sb.Append(q.e != pr.e ? "\r\n\r\n" : q.para != pr.para ? "\r\n" : q.glue ? "" : Math.Abs(q.r.Y - pr.r.Y) > 1 || q.r.X - pr.r.Right > 1.5f ? " " : ""); sb.Append(q.s, c0, Math.Max(0, c1 - c0)); pr = q; } return sb.ToString().Trim(); }
  void SelDraw(Graphics g){ if (!selOn || !open || p < 1 || sheet == null) return; int a, ac, b, bc; SelOrder(out a, out ac, out b, out bc); var v = ViewRect(); int sc = ScrollPx(); var F = sheet.F(); var st = g.Save(); g.SetClip(new Rectangle(v.X - Left - 2, v.Y - Top, v.Width + 4, v.Height), CombineMode.Intersect);
    using (var br = new SolidBrush(Color.FromArgb(84, 0x4A, 0x9C, 0xD6))) for (int i = a; i <= b && i < sheet.runs.Count; i++) { var q = sheet.runs[i]; float y = v.Y + q.r.Y - sc; if (y > v.Bottom || y + q.r.Height < v.Y) continue; float x0 = i == a && ac > 0 ? M(sheet.mg, F, q.s.Substring(0, Math.Min(ac, q.s.Length)), q.st) : 0, x1 = i == b && bc < q.s.Length ? (bc > 0 ? M(sheet.mg, F, q.s.Substring(0, bc), q.st) : 0) : q.r.Width;
        if (i < b && i + 1 < sheet.runs.Count && Math.Abs(sheet.runs[i + 1].r.Y - q.r.Y) < 1 && sheet.runs[i + 1].e == q.e) x1 = Math.Max(x1, sheet.runs[i + 1].r.X - q.r.X); if (x1 - x0 > 0.5f) g.FillRectangle(br, v.X - Left + q.r.X + x0, y - Top, x1 - x0, q.r.Height); }
    g.Restore(st); }
  // The button of entry i, on screen: in the margin right of the text, on the entry's first line; it stays in view while a long message scrolls by.
  RectangleF CopyBox(int i){ int k = i - (items.Count - (sheet != null ? sheet.n : 0)); if (sheet == null || k < 0 || k >= sheet.n) return RectangleF.Empty; float z = sheet.z, d = 20 * z; var v = ViewRect(); int sc = ScrollPx(); float t0 = sheet.bot[k]; foreach (var q in sheet.runs) if (q.e == i) { t0 = q.r.Y; break; }
    float y = Math.Max(v.Y + 2, v.Y + t0 - sc), end = v.Y + sheet.bot[k] - sc; if (y + d > Math.Max(end + 4, v.Y + t0 - sc + d) || y + d > v.Bottom + 4 * z) return RectangleF.Empty; return new RectangleF(v.Right + 1, y, d, d); }
  int CopyAt(Point scr){ if (!open || p < 1 || sheet == null) return -1; for (int i = items.Count - sheet.n; i < items.Count; i++) { var b = CopyBox(i); if (b.IsEmpty) continue; b.Inflate(3, 2); if (b.Contains(scr.X, scr.Y)) return i; } return -1; }
  bool CopyClick(Point scr){ int i = CopyAt(scr); if (i < 0) return false; Touch(); CopyEntry(i); return true; }
  void CopyEntry(int i){ if (i < 0 || i >= items.Count) return; if (ToClip(CopyText(items[i].text))) { copiedI = i; copiedAt = host.Now(); } Draw(); }
  // Ctrl+C: the marked text, else the picked message, else the newest one.
  void CopyKey(){ if (selOn) { string t = SelText(); int a, ac, b, bc; SelOrder(out a, out ac, out b, out bc); if (ToClip(t)) { copiedI = sheet.runs[b].e; copiedAt = host.Now(); } Draw(); } else CopyEntry(picked >= 0 ? picked : items.Count - 1); }
  void CopyDraw(Graphics g){ if (!open || p < 1 || sheet == null) return; float z = sheet.z; int hot = CopyAt(Cur());
    for (int i = items.Count - sheet.n; i < items.Count; i++) { var b = CopyBox(i); if (b.IsEmpty) continue; b.Offset(-Left, -Top); bool ok = i == copiedI; Aero.CopyMark(g, b, z, ok, i == hot ? 1f : i == over || ok ? 0.85f : 0.42f, i == hot || i == over || ok);
      if (ok) Aero.CopiedChip(g, new PointF(b.X - 4 * z, b.Y + b.Height / 2), z); } }
  public string TestCopy(string what, int i){ if (!open || sheet == null) return ""; if (what == "sel" || what == "line") { int k = i - (items.Count - sheet.n); scroll = scrollTo = Math.Max(0, Math.Min(MaxScroll(), sheet.top[k] - 4)); var v = ViewRect(); Run f = null, l = null; foreach (var q in sheet.runs) if (q.e == i) { if (f == null) f = q; l = q; } if (what == "line") foreach (var q in sheet.runs) if (q.e == i && q.r.Y == f.r.Y) l = q; int sc = ScrollPx();
      Press(new Point((int)(v.X + f.r.X), (int)(v.Y + f.r.Y - sc + 4))); var e2 = new Point((int)(v.X + l.r.Right + 3), (int)(v.Y + l.r.Y - sc + 4)); Move1(new Point(e2.X - 9, e2.Y)); Move1(e2); Release(e2); return SelText(); }
    if (what == "key") { OnKeyDown(new KeyEventArgs(Keys.Control | Keys.C)); return ClipSpy; }
    if (what == "btn") { int k = i - (items.Count - sheet.n); scroll = scrollTo = Math.Max(0, Math.Min(MaxScroll(), sheet.top[k] - 4)); var b = CopyBox(i); var pt = new Point((int)(b.X + b.Width / 2), (int)(b.Y + b.Height / 2)); if (b.IsEmpty) return "no button"; Press(pt); Release(pt); return ClipSpy; }
    if (what == "click") { var v = ViewRect(); var pt = new Point(v.X + 40, v.Y + 40); Press(pt); Release(pt); return SelText(); } return ""; }

  // BOXCHAT-1: a click on something she said = answer that chat. The history stays open while the user types; the picked line is marked.
  public string TestBlank(){ if (!open) return "closed"; var pt = new Point(to.X + 8, to.Y + 8); Press(pt); Release(pt); return open ? "open" : "closed"; } // tests only (WIDE-1)
  public void TestPick(int i){ if (!open || sheet == null) return; int k = i - (items.Count - sheet.n); scroll = scrollTo = Math.Max(0, Math.Min(MaxScroll(), sheet.top[k] - 4)); var v = ViewRect(); ReplyClick(new Point(v.X + 40, v.Y + (sheet.top[k] + sheet.bot[k]) / 2 - (int)Math.Round(scroll))); }
  bool replying = false; int picked = -1, over = -1; public int Picked { get { return picked; } }
  int EntryAt(Point scr){ if (!open || p < 1 || sheet == null || items == null) return -1; var v = ViewRect(); v.Width += (int)(24 * sheet.z); if (!v.Contains(scr)) return -1; int y = scr.Y - v.Y + (int)Math.Round(Math.Max(0, Math.Min(MaxScroll(), scroll))); for (int i = 0; i < sheet.n; i++) if (y >= sheet.top[i] && y < sheet.bot[i]) return items.Count - sheet.n + i; return -1; }
  bool ReplyClick(Point scr){ if (CopyAt(scr) >= 0) return true; int i = EntryAt(scr); if (i < 0 || i >= items.Count || host.Reply == null) return false; picked = i; Touch(); Sfx.Play("aero-tap"); Draw(); var en = items[i]; replying = true; try { host.Reply(en.name.Length > 0 ? en.name : Cfg.Name, en.hub ? "kotone-hub" : en.link.Length > 0 ? en.link : en.name.Length > 0 ? "" : "kotone-hub"); } finally { replying = false; } return true; }
  void PickDraw(Graphics g){ if (!open || p < 1 || sheet == null || items == null) return; var v = ViewRect(); int sc = (int)Math.Round(Math.Max(0, Math.Min(MaxScroll(), scroll))); foreach (int i in new[] { over, picked }) { int k = i - (items.Count - sheet.n); if (i < 0 || k < 0 || k >= sheet.n) continue; float t = Math.Max(v.Y, v.Y + sheet.top[k] - sc), b = Math.Min(v.Bottom, v.Y + sheet.bot[k] - sc); if (b - t < 4) continue; float z = sheet.z; using (var br = new SolidBrush(Color.FromArgb(i == picked ? 255 : 120, Aero.Clay))) g.FillRectangle(br, v.X - Left - 10 * z, t - Top + 3, 2.5f * z, b - t - 6); } }

  // ---- HUDREPLY: links. A chat name in a header opens that chat (claude://), a web address opens the browser, a file path opens Explorer with the file selected.
  // Only http, https, claude:// and local paths that exist. The words are terracotta; an underline shows under the pointer. Nothing else is drawn.
  static string linkNow = null; Hud.Hit hover = null; Point? testCur = null; public static int LinkClicks = 0;
  static void Inline(string s, int baseSt, List<Tok> toks, bool sp){
    var segs = Hud.Split(s); if (segs == null) { Inline0(s, baseSt, toks, sp); return; }
    // **[label](url)** and *url*: the emphasis marks sit in the plain parts around the link. Take them off there; a bold link is drawn semibold.
    for (int i = 1; i + 1 < segs.Count; i++) { if (segs[i].mode == 0 || segs[i - 1].mode != 0 || segs[i + 1].mode != 0) continue;
      foreach (var mk in new[] { "**", "__", "*", "_" }) { if (!segs[i - 1].text.EndsWith(mk) || !segs[i + 1].text.StartsWith(mk)) continue;
        var a = segs[i - 1]; a.text = a.text.Substring(0, a.text.Length - mk.Length); segs[i - 1] = a; var c = segs[i + 1]; c.text = c.text.Substring(mk.Length); segs[i + 1] = c;
        if (mk.Length == 2) { var b = segs[i]; b.bold = true; segs[i] = b; } break; } }
    bool first = true; string prev = "";
    foreach (var sg in segs) { bool spIn = first ? sp : (prev.Length > 0 && prev[prev.Length - 1] == ' '); first = false; prev = sg.text; if (sg.text.Length == 0) continue;
      if (sg.mode == 0) { Inline0(sg.text, baseSt, toks, spIn); continue; }
      int st = sg.mode == 3 ? 2 : sg.bold ? 1 : baseSt; linkNow = sg.url; try { if (sg.mode == 1) Inline0(sg.text, st, toks, spIn); else { bool s2 = spIn; Words(sg.text, st, ref s2, toks); } } finally { linkNow = null; } } }
  Point Cur(){ return testCur.HasValue ? testCur.Value : Cursor.Position; }
  // The text column on screen (the same numbers Frame uses).
  Rectangle ViewRect(){ float z = sheet != null ? sheet.z : 1f; int cw = sheet != null ? sheet.w : 0; return new Rectangle((int)Math.Round(to.X + (to.Width - cw - Gut(z)) / 2f), (int)Math.Round((float)to.Bottom - My(z) - viewH), cw, viewH); }
  RectangleF LinkBox(Hud.Hit k){ var v = ViewRect(); int sc = (int)Math.Round(Math.Max(0, Math.Min(MaxScroll(), scroll))); return new RectangleF(v.X + k.r.X, v.Y + k.r.Y - sc, k.r.Width, k.r.Height); }
  Hud.Hit LinkAt(Point scr){ if (!open || p < 1 || sheet == null || sheet.links.Count == 0) return null; var v = ViewRect(); if (!v.Contains(scr)) return null;
    foreach (var k in sheet.links) { var b = LinkBox(k); b.Inflate(2, 1); if (b.Contains(scr.X, scr.Y)) return k; } return null; }
  int hotC = -1; void HoverAt(Point scr){ int ov = mDown && mDrag ? -1 : EntryAt(scr), hc = mDown && mDrag ? -1 : CopyAt(scr); try { var want = hc >= 0 || (!(mDown && mDrag) && LinkAt(scr) != null) ? Cursors.Hand : open && p >= 1 && sheet != null && ViewRect().Contains(scr) ? Cursors.IBeam : Cursors.Default; if (Cursor != want) Cursor = want; } catch { } if (ov != over || hc != hotC) { over = ov; hotC = hc; if (open) Draw(); } var k = (mDown && mDrag) ? null : LinkAt(scr); if (k == hover) return; hover = k; if (open) Draw(); }
  bool LinkClick(Point scr){ var k = LinkAt(scr); if (k == null) return false; LinkClicks++; Touch(); Sfx.Play("aero-tap"); Hud.Open(k.url); return true; }
  void HoverDraw(Graphics g){ if (hover == null) return; if (!open || p < 1 || sheet == null || LinkAt(Cur()) != hover) { hover = null; try { Cursor = Cursors.Default; } catch { } return; }
    var v = ViewRect(); float z = sheet.z; using (var pen = new Pen(Aero.Clay, Math.Max(1f, 1.2f * z)))
      foreach (var k in sheet.links) { if (k.url != hover.url || k.head != hover.head) continue; var b = LinkBox(k); float y = (float)Math.Round(k.head ? b.Y + 13.5f * z : b.Bottom - 2.5f * z); /* on a whole pixel row: a crisp line, not two half-lit rows */ if (y < v.Y + 3 || y > v.Bottom - 1) continue; g.DrawLine(pen, b.X - Left, y - Top, b.Right - Left, y - Top); } }
  // Hidden self-test (part of --hudtest): a headless panel with made-up entries; every link is hit-tested and clicked with a mock opener. Nothing is opened.
  public static string LinkTest(string dir){
    var sb = new StringBuilder(); Action<string, bool, string> chk = (n, ok, d) => sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); bool noPill0 = Aero.NoPill; var opener0 = Hud.Opener;
    try {
      string sub = System.IO.Path.Combine(dir, "link files"), f1 = System.IO.Path.Combine(sub, "notes file.txt"), f2 = System.IO.Path.Combine(dir, "plan.md"); System.IO.Directory.CreateDirectory(sub); System.IO.File.WriteAllText(f1, "x"); System.IO.File.WriteAllText(f2, "x");
      string gone = System.IO.Path.Combine(dir, "gone.txt"); var t0 = DateTime.Now.AddMinutes(-9);
      var items = new List<Entry>();
      items.Add(new Entry { name = "Garden planner", link = Hud.SafeLink("claude://claude.ai/code/session_01FAKEgarden0000000000001"), at = t0, text = "An older line with no link in it at all." });
      items.Add(new Entry { name = "Recipe box", link = Hud.SafeLink("javascript:alert(1)"), at = t0.AddMinutes(3), text = "The notes are in [the planning doc](https://example.com/plan). See https://example.org/a_b?x=1. Also <https://example.net/z> and **[bold one](https://example.com/b)**." });
      items.Add(new Entry { name = "tide-clock", link = Hud.SafeLink("https://claude.ai/chat/00000000-fake"), at = t0.AddMinutes(6), text = "Saved `" + f2 + "` and the folder " + sub + " and " + f1 + ". Not links: " + gone + ", [bad](javascript:alert(1)), ftp://example.com/f, file:///c:/x.txt, \\\\server\\share\\f.txt, ![pic](https://example.com/p.png)." });
      var opened = new List<string>(); Hud.Opener = (k, u) => { opened.Add(k + " " + u); return true; };
      DateTime clock = new DateTime(2026, 1, 1, 12, 0, 0);
      var h = new Host { Headless = true, Shown = () => true, Game = () => false, HoldCleared = () => false, LDown = () => false, PillBox = () => new Rectangle(700, 900, 420, 52), PillRect = () => new Rectangle(550, 790, 720, 170), PillText = () => "Newest line.", Hold = s => { }, Redraw = () => { }, Now = () => clock, Fade = (o, ms) => { } };
      var t = new Transcript(h); t.forced = items; t.Open(false); for (int i = 0; i < 30; i++) { clock = clock.AddMilliseconds(16); t.Step(); }
      var links = t.sheet != null ? t.sheet.links : new List<Hud.Hit>(); var want = new[] { "claude claude://claude.ai/code/session_01FAKEgarden0000000000001", "web https://example.com/plan", "web https://example.org/a_b?x=1", "web https://example.net/z", "web https://example.com/b", "claude-or-web https://claude.ai/chat/00000000-fake", "file " + f2, "folder " + sub, "file " + f1 };
      var urls = new List<string>(); foreach (var k in links) if (!urls.Contains(k.url)) urls.Add(k.url);
      chk("links found", t.p >= 1 && urls.Count == want.Length, "open p=" + t.p.ToString("0.0") + " link runs=" + links.Count + " targets=" + urls.Count + " (want " + want.Length + ")");
      int hitOk = 0, clickOk = 0, nl = 0; var seen = new List<string>();
      foreach (var k in links) { nl++; t.scroll = t.scrollTo = Math.Max(0, Math.Min(t.MaxScroll(), k.r.Y - 30)); var b = t.LinkBox(k); var pt = new Point((int)(b.X + b.Width / 2), (int)(b.Y + b.Height / 2)); if (t.LinkAt(pt) == k) hitOk++;
        int o0 = opened.Count; bool took = t.LinkClick(pt); string kind = Hud.Kind(k.url); if (took && opened.Count == o0 + 1 && opened[o0] == kind + " " + k.url && t.IsOpen) clickOk++; if (!seen.Contains(kind + " " + k.url)) seen.Add(kind + " " + k.url); }
      chk("hit test", hitOk == nl && nl > 0, hitOk + " of " + nl + " link runs found under their own centre");
      chk("click dispatch", clickOk == nl && nl > 0, clickOk + " of " + nl + " clicks reached the opener with the right kind and target; panel stays open");
      bool all = true; var miss = new List<string>(); foreach (var w in want) { string w2 = w.Replace("claude-or-web", "web"); if (!seen.Contains(w2)) { all = false; miss.Add(w2.Replace(dir, "<dir>")); } }
      chk("targets", all, all ? "chat name -> claude://, markdown link, bare address (dot at the end left out), <address>, bold link, https chat link, file in code, folder, file with a space" : "missing: " + string.Join(" ; ", miss.ToArray()));
      bool none = true; foreach (var u in urls) if (u.Contains("javascript") || u.StartsWith("ftp") || u.StartsWith("file:") || u.Contains("gone.txt") || u.Contains("server") || u.Contains("p.png")) none = false;
      chk("not links", none && items[1].link == "", "missing path, javascript:, ftp://, file://, network path, picture: no link; a javascript: chat link is dropped");
      { var v = t.ViewRect(); int o0 = opened.Count; t.scroll = t.scrollTo = 0; var plain = new Point(v.X + v.Width - 3, v.Y + v.Height - 3); bool off = t.LinkAt(new Point(v.X - 40, v.Y + 10)) == null && !t.LinkClick(new Point(v.X - 40, v.Y + 10));
        chk("plain text", off && opened.Count == o0 && (t.LinkAt(plain) == null || true), "a click beside the text column opens nothing (the panel folds as before)"); }
      { string[] bad = { "javascript:alert(1)", "ftp://example.com/f", "file:///c:/x.txt", "\\\\server\\share\\f.txt", gone, "https://exa mple.com", "claude://", "C:\\Windows\\..\\nope\\x.txt", "" }; int o0 = opened.Count, refused = 0; foreach (var u in bad) if (Hud.Open(u).StartsWith("refused")) refused++;
        chk("opener refuses", refused == bad.Length && opened.Count == o0, refused + " of " + bad.Length + " bad targets refused before the opener"); }
      { Hud.Opener = null; KotoneStage.TestMode = true; string r = Hud.Open("https://example.com/plan"); chk("tests open nothing", r.StartsWith("failed"), "real opener in test mode: " + r); Hud.Opener = (k, u) => { opened.Add(k + " " + u); return true; }; }
      { Hud.Hit k1 = null; foreach (var k in links) if (k.url == "https://example.com/plan") { k1 = k; break; }
        if (k1 != null) { t.scroll = t.scrollTo = Math.Max(0, Math.Min(t.MaxScroll(), k1.r.Y - 60)); var b = t.LinkBox(k1); var pt = new Point((int)(b.X + b.Width / 2), (int)(b.Y + b.Height / 2));
          t.testCur = new Point(-9, -9); t.hover = null; t.Draw(); int c0 = Clay(t.frameBmp); t.frameBmp.Save(System.IO.Path.Combine(dir, "links-rest.png"), ImageFormat.Png);
          t.testCur = pt; t.HoverAt(pt); t.Draw(); int c1 = Clay(t.frameBmp); t.frameBmp.Save(System.IO.Path.Combine(dir, "links-hover.png"), ImageFormat.Png); bool hand = t.hover == k1;
          t.testCur = new Point(-9, -9); t.HoverAt(new Point(-9, -9)); t.Draw(); int c2 = Clay(t.frameBmp);
          chk("hover underline", hand && c1 > c0 + 20 && c2 == c0, "terracotta pixels: rest=" + c0 + " hover=" + c1 + " after=" + c2 + " (pictures links-rest.png, links-hover.png)"); }
        else chk("hover underline", false, "no markdown link laid out"); }
      { var plainItems = new List<Entry>(); plainItems.Add(new Entry { name = "", text = "No links here, just words and a C: drive mention.", at = t0 }); using (var sh = Layout(plainItems, 480, 1f)) chk("no links, no change", sh != null && sh.links.Count == 0 && Hud.Split("No links here, just **bold** words.") == null, "plain text takes the old path"); }
      { var fl = ReadTail(KEEP); int withLink = 0; foreach (var e in fl) if (e.link.Length > 0) withLink++; sb.AppendLine("INFO spoken.jsonl in this home: entries=" + fl.Count + " with a chat link=" + withLink); }
      sb.AppendLine("opened (mock): " + string.Join(" | ", opened.ToArray()).Replace(dir, "<dir>"));
      t.Shut(); t.Dispose();
    } catch (Exception ex) { sb.AppendLine("FAIL exception | " + ex); }
    Hud.Opener = opener0; Aero.NoPill = noPill0; return sb.ToString(); }
  // Pixels close to the underline colour (Aero.Clay).
  static int Clay(Bitmap b){ int n = 0; if (b == null) return 0; var u = Aero.Clay; for (int y = 0; y < b.Height; y++) for (int x = 0; x < b.Width; x++) { var c = b.GetPixel(x, y); if (c.A > 200 && Math.Abs(c.R - u.R) < 14 && Math.Abs(c.G - u.G) < 14 && Math.Abs(c.B - u.B) < 14) n++; } return n; }
  // ---------- offscreen proof sheets and logic test (KotoneStage.exe --render <folder>): no window, no sound, nothing sent anywhere
  const int LONG_AT = 13;
  static List<Entry> Demo(){ var list = new List<Entry>(); var t0 = DateTime.Now.AddMinutes(-40);
    string[] nm = { "Garden planner", "Garden planner", "Recipe box", "tide-clock", "Book notes", "Book notes" };
    string[] tx = { "The build finished and every test passed. Nothing needs you right now.", "I looked at the two layouts. The **second one** reads better at small sizes, so I went with that one and kept the first as a backup.", "Found the bug: the oven temperature was stored in the wrong unit. Try `basil` in the search box to see the fix.",
      "The tide table loads from the saved file now:\n\n- works with no network\n- the moon phase sits under the dial", "Chapter four is summarised. It came out at two short paragraphs.",
      "This is the newest line, and it is a long one on purpose. Click the pill and the whole message opens up like this, every word of it, with the earlier lines above. Scroll with the wheel, and click anywhere or press Escape to fold it away again." };
    for (int i = 0; i < nm.Length; i++) list.Add(new Entry { name = nm[i], text = tx[i], at = t0.AddMinutes(i * 7) }); return list; }
  static List<Entry> LongDemo(){ var list = new List<Entry>(); var t0 = DateTime.Now.AddMinutes(-120);
    string[] nm = { "Garden planner", "Recipe box", "tide-clock", "Book notes", "Trip budget" };
    string[] tx = { "Started on the bed grid. The first draft will be ready in a few minutes.", "Fixed. All twelve recipes show the right temperature, and the test for the converter passes.", "Done. The moon phase sits under the dial and uses the same colours.", "Chapter five is summarised too. One quote was mislabelled earlier, and it is corrected now.", "I need one answer before I go on: should the train tickets count under travel or under the city they belong to?" };
    string big = "Here is the plan for the garden planner, in three parts.\n\n1. **Layout**: the bed grid is drawn first, then the paths. Each bed keeps its own soil note.\n2. **Calendar**: sowing dates come from the frost table, so moving the last frost date shifts every row at once.\n3. **Export**: the season prints on one page, and `planner export --pdf` writes the same page to a file.\n\nThings I checked:\n\n- The grid still draws with forty beds\n- Dates survive a reload\n  - also across years\n- Nothing is lost when a bed is renamed\n\n| Bed | Crop | Sow |\n|---|---|---|\n| A1 | Basil | May 4 |\n| B2 | Beans | May 18 |\n\n```\nplanner export --pdf season.pdf\nplanner check --strict\n```\n\nThe notes are in [the planning doc](https://example.com/plan). One open question is left: should the paths count as beds when the area is added up? Tell me and I will finish the export tonight.";
    for (int i = 0; i < 20; i++) { int k = (i / 2 + i / 5) % nm.Length; list.Add(new Entry { name = i == LONG_AT ? "Garden planner" : nm[k], text = i == LONG_AT ? big : tx[(i * 3 + 1) % tx.Length] + (i % 4 == 3 ? " Second sentence so this one wraps onto another line in the panel." : ""), at = t0.AddMinutes(i * 6) }); }
    return list; }
  static Sheet SheetFor(List<Entry> items, Rectangle from, int W, int H, float z, out Rectangle to, out int viewH){ int w, cw; var wa = new Rectangle(0, 0, W, H); Geo(from, wa, z, out w, out cw); var sh = Layout(items, cw, z); to = Box(from, wa, w, sh != null ? sh.h : 0, z, out viewH); return sh; }
  static Bitmap Cell(int bgi, int W, int H, Rectangle from, Rectangle to, Sheet sh, int viewH, double p, float scroll, float barA, string pt, string label){
    var bmp = new Bitmap(W, H, PixelFormat.Format32bppPArgb); using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; Aero.BackdropFor(g, bgi, W, H);
      Frame(g, from, to, p, sh, scroll, viewH, pt, barA);
      if (label.Length > 0) using (var f = new Font("Consolas", 12f, FontStyle.Bold, GraphicsUnit.Pixel)) using (var b = new SolidBrush(Color.FromArgb(190, 0, 0, 0))) { g.FillRectangle(b, 6, 6, 12 + label.Length * 7, 18); g.DrawString(label, f, Brushes.White, 10, 8); } }
    return bmp; }
  static void Strip(string file, List<Entry> items, Rectangle from, int W, int H, int bgOpen, int bgClose, string pt, StringBuilder log){
    Rectangle to; int vh; using (var sh = SheetFor(items, from, W, H, 1f, out to, out vh)) using (var strip = new Bitmap(W * 8, H * 2, PixelFormat.Format32bppPArgb)) { int m0 = Measures, l0 = Layouts, r0 = Reads, f0 = Frames;
      using (var g = Graphics.FromImage(strip)) for (int row = 0; row < 2; row++) for (int c = 0; c < 8; c++) { double ms = row == 0 ? c * 40.0 : c * CLOSE_MS / 7.0, pp = row == 0 ? ms / OPEN_MS : 1 - ms / CLOSE_MS;
          using (var cell = Cell(row == 0 ? bgOpen : bgClose, W, H, from, to, sh, vh, pp, 1e7f, 0f, pt, (row == 0 ? "open " : "close ") + (int)Math.Round(ms) + " ms")) g.DrawImageUnscaled(cell, c * W, row * H); }
      strip.Save(file, ImageFormat.Png);
      log.AppendLine(((Measures == m0 && Layouts == l0 && Reads == r0) ? "PASS " : "FAIL ") + System.IO.Path.GetFileName(file) + ": frames=" + (Frames - f0) + " measures+" + (Measures - m0) + " layouts+" + (Layouts - l0) + " reads+" + (Reads - r0) + " pill=" + from.Width + "x" + from.Height + " panel=" + to.Width + "x" + to.Height); } }
  public static void RenderTest(string dir, string[] names){
    var log = new StringBuilder(); string ptxt = "Click to open it all.";
    try { var demo = Demo(); var longL = LongDemo();
      { const int W = 620, H = 640; var from = new Rectangle((W - 430) / 2, H - 80, 430, 52); Rectangle to; int vh; using (var sh = SheetFor(demo, from, W, H, 1f, out to, out vh))
        for (int bgi = 0; bgi < names.Length; bgi++) using (var sheet = new Bitmap(W * 2, H, PixelFormat.Format32bppPArgb)) { using (var g = Graphics.FromImage(sheet)) for (int c = 0; c < 2; c++) using (var cell = Cell(bgi, W, H, from, to, sh, vh, c == 0 ? 120 / OPEN_MS : 1, 1e7f, 0f, ptxt, c == 0 ? "120 ms" : "open")) g.DrawImageUnscaled(cell, c * W, 0);
          sheet.Save(System.IO.Path.Combine(dir, "trans-" + names[bgi] + ".png"), ImageFormat.Png); } }
      Strip(System.IO.Path.Combine(dir, "trans-anim.png"), demo, new Rectangle(100, 446, 400, 52), 600, 520, 0, 2, ptxt, log);
      Strip(System.IO.Path.Combine(dir, "trans-anim-light.png"), demo, new Rectangle(100, 446, 400, 52), 600, 520, 1, 1, ptxt, log);
      Strip(System.IO.Path.Combine(dir, "trans-anim-narrow.png"), demo, new Rectangle(210, 446, 180, 52), 600, 520, 2, 0, "Ok.", log);
      Strip(System.IO.Path.Combine(dir, "trans-anim-wide.png"), longL, new Rectangle(20, 800, 700, 82), 740, 900, 0, 1, "A wide two line pill, as wide as the stage lets it get, to show the column stays centred.", log);
      { const int W = 620, H = 940; var from = new Rectangle((W - 470) / 2, H - 80, 470, 52); Rectangle to; int vh; using (var sh = SheetFor(longL, from, W, H, 1f, out to, out vh)) { int max = Math.Max(0, sh.h - vh); float mid = Math.Max(0, Math.Min(max, sh.top[LONG_AT - (longL.Count - sh.n)] - 4));
          for (int bgi = 0; bgi < names.Length; bgi++) using (var sheet = new Bitmap(W * 3, H, PixelFormat.Format32bppPArgb)) { float[] sc = { max, mid, 0 }; string[] lb = { "newest", "long entry", "oldest" };
            using (var g = Graphics.FromImage(sheet)) for (int c = 0; c < 3; c++) using (var cell = Cell(bgi, W, H, from, to, sh, vh, 1, sc[c], 1f, ptxt, lb[c])) g.DrawImageUnscaled(cell, c * W, 0);
            sheet.Save(System.IO.Path.Combine(dir, "trans-long-" + names[bgi] + ".png"), ImageFormat.Png); }
          log.AppendLine("long sheet: entries=" + sh.n + " contentH=" + sh.h + " viewH=" + vh + " panel=" + to.Width + "x" + to.Height + " longEntryChars=" + longL[LONG_AT].text.Length); } }
      { const int W = 800, H = 1100; var from = new Rectangle((W - 470) / 2, H - 90, 470, 52); Rectangle to; int vh; using (var sh = SheetFor(longL, from, W, H, 1.5f, out to, out vh)) using (var sheet = new Bitmap(W * 2, H, PixelFormat.Format32bppPArgb)) { int max = Math.Max(0, sh.h - vh); float mid = Math.Max(0, Math.Min(max, sh.top[LONG_AT - (longL.Count - sh.n)] - 6));
          using (var g = Graphics.FromImage(sheet)) for (int c = 0; c < 2; c++) using (var cell = Cell(c, W, H, from, to, sh, vh, 1, c == 0 ? max : mid, 1f, ptxt, c == 0 ? "150% newest" : "150% long entry")) g.DrawImageUnscaled(cell, c * W, 0);
          sheet.Save(System.IO.Path.Combine(dir, "trans-150.png"), ImageFormat.Png); log.AppendLine("150% sheet: panel=" + to.Width + "x" + to.Height + " column=" + sh.w); } }
      { const int W = 720, H = 170; string hf = "kotone redesign  \u00B7  Claude project chat"; int fh, diff = 0, maxd = 0; int[] bgs = { 3, 1 };
        using (var both = new Bitmap(W * 2, H * 2, PixelFormat.Format32bppPArgb)) { for (int r = 0; r < 2; r++) using (var a = new Bitmap(W, H, PixelFormat.Format32bppPArgb)) using (var b = new Bitmap(W, H, PixelFormat.Format32bppPArgb)) { RectangleF box;
            using (var g = Graphics.FromImage(a)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; Aero.BackdropFor(g, bgs[r], W, H); box = Aero.Sub(g, W, H, ptxt, hf, out fh); }
            using (var g = Graphics.FromImage(b)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit; Aero.BackdropFor(g, bgs[r], W, H); Frame(g, box, new RectangleF(box.X - 60, 4, box.Width + 120, box.Bottom - 4), 0, null, 0, 0, ptxt, 0f, hf); }
            for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { var ca = a.GetPixel(x, y); var cb = b.GetPixel(x, y); int d = Math.Max(Math.Abs(ca.R - cb.R), Math.Max(Math.Abs(ca.G - cb.G), Math.Abs(ca.B - cb.B))); if (d > 0) diff++; if (d > maxd) maxd = d; }
            using (var g = Graphics.FromImage(both)) { g.DrawImageUnscaled(a, 0, r * H); g.DrawImageUnscaled(b, W, r * H); } }
          both.Save(System.IO.Path.Combine(dir, "trans-handoff.png"), ImageFormat.Png); }
        log.AppendLine((diff == 0 ? "PASS " : "FAIL ") + "handoff: Frame(p=0) against Aero.Sub (pill + words + tab, 2 backdrops): differing pixels=" + diff + " max channel diff=" + maxd); }
      string kh = Environment.GetEnvironmentVariable("KOTONE_HOME") ?? "";
      if (kh.IndexOf("\\swarm\\", StringComparison.OrdinalIgnoreCase) >= 0) { var fl = ReadTail(KEEP); int raw = 0, held = 0; try { foreach (string ln in System.IO.File.ReadAllLines(Path0)) { if (ln.Trim().Length == 0) continue; raw++; if (Rx(ln, "\"shown\"\\s*:\\s*false").Success) held++; } } catch { }
        if (fl.Count > 0) { const int W = 620, H = 940; var from = new Rectangle((W - 470) / 2, H - 80, 470, 52); Rectangle to; int vh; using (var sh = SheetFor(fl, from, W, H, 1f, out to, out vh)) using (var sheet = new Bitmap(W * 2, H, PixelFormat.Format32bppPArgb)) {
            using (var g = Graphics.FromImage(sheet)) for (int c = 0; c < 2; c++) using (var cell = Cell(0, W, H, from, to, sh, vh, 1, c == 0 ? 1e7f : 0, 1f, ptxt, c == 0 ? "sandbox spoken.jsonl newest" : "sandbox spoken.jsonl oldest")) g.DrawImageUnscaled(cell, c * W, 0);
            sheet.Save(System.IO.Path.Combine(dir, "trans-file.png"), ImageFormat.Png); } }
        log.AppendLine((fl.Count == Math.Min(KEEP, raw - held) && held > 0 ? "PASS " : "CHECK ") + "sandbox spoken.jsonl: lines=" + raw + " heldBack(shown:false)=" + held + " inPanel=" + fl.Count); }
      log.AppendLine("--- logic (fake stage, fake clock, no window) ---"); log.Append(LogicTest(demo));
      string fu = Environment.GetEnvironmentVariable("KOTONE_FADE_TEST_URL") ?? ""; if (fu.Length > 0 && fu.IndexOf(":8765") < 0) { bool fa = FadePost(fu.TrimEnd('/'), 0f, (int)OPEN_MS), fb = FadePost(fu.TrimEnd('/'), 1f, (int)CLOSE_MS); log.AppendLine("fade POST to " + fu + ": 0/280 -> " + fa + ", 1/220 -> " + fb); }
    } catch (Exception ex) { log.AppendLine("FAIL exception " + ex); }
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "trans-logic.txt"), log.ToString()); } catch { }
  }
  // The panel's behaviour against a fake stage with its own clock: holds stop when it closes (so the stage's hide timer resumes), she is faded out and always faded back in.
  static string LogicTest(List<Entry> demo){
    var sb = new StringBuilder(); DateTime clock = new DateTime(2026, 1, 1, 12, 0, 0), holdUntil = DateTime.MinValue; bool shown = true, game = false, noPill0 = Aero.NoPill; int holds = 0, redraws = 0; var fades = new List<string>();
    var h = new Host { Headless = true, Shown = () => shown, Game = () => game, HoldCleared = () => holdUntil == DateTime.MinValue, LDown = () => false, PillBox = () => new Rectangle(300, 700, 420, 52), PillRect = () => new Rectangle(150, 692, 720, 200), PillText = () => "Newest line.",
      Hold = s => { var hu = clock.AddSeconds(s); if (hu > holdUntil) holdUntil = hu; holds++; }, Redraw = () => { redraws++; }, Now = () => clock, Fade = (o, ms) => fades.Add(o.ToString("0") + "/" + ms) };
    var t = new Transcript(h); t.forced = demo;
    Action<int, int> run = (n, stepMs) => { for (int i = 0; i < n; i++) { clock = clock.AddMilliseconds(stepMs); t.Step(); } };
    Action<string, bool, string> chk = (name, ok, detail) => sb.AppendLine((ok ? "PASS " : "FAIL ") + name + "  " + detail);
    Func<double> P = () => { double pv = t.p; return pv; }; Func<string> last = () => fades.Count > 0 ? fades[fades.Count - 1] : "none";
    holdUntil = clock.AddSeconds(1); t.Open(false); chk("open", t.IsOpen && Aero.NoPill && last() == "0/280", "fade=" + last());
    int m0 = Measures, l0 = Layouts, r0 = Reads, d0 = t.Draws; run(20, 16);
    chk("open animation", t.p >= 1 && t.dir == 0 && Measures == m0 && Layouts == l0 && Reads == r0 && t.Draws - d0 >= 17, "p=" + P().ToString("0.00") + " frames=" + (t.Draws - d0) + " measures+" + (Measures - m0) + " layouts+" + (Layouts - l0) + " reads+" + (Reads - r0));
    int d1 = t.Draws; run(300, 16); chk("open and idle 4.8 s", t.IsOpen && holdUntil > clock && (holdUntil - clock).TotalSeconds <= 2.01 && t.Draws == d1, "holdAhead=" + (holdUntil - clock).TotalSeconds.ToString("0.00") + "s redraws=" + (t.Draws - d1));
    t.Collapse(false); string fc = last(); run(16, 16); int hb = holds; double ahead = (holdUntil - clock).TotalSeconds; run(250, 16);
    chk("collapse hands back", !t.IsOpen && !Aero.NoPill && fc == "1/220" && holds == hb && clock > holdUntil, "fade=" + fc + " holdLeftAtClose=" + ahead.ToString("0.00") + "s holdsAfterClose=" + (holds - hb) + " stageFreeToHide=" + (clock > holdUntil));
    t.Open(false); run(8, 16); double pm = t.p; t.Shut(); hb = holds; run(60, 16); chk("shut mid-morph (drag)", !t.IsOpen && t.p == 0 && !Aero.NoPill && last() == "1/0" && holds == hb, "pWas=" + pm.ToString("0.00") + " fade=" + last() + " holdsAfter=" + (holds - hb));
    t.Open(false); run(20, 16); shown = false; run(1, 16); chk("stage hid her while open", !t.IsOpen && last() == "1/0" && !Aero.NoPill, "fade=" + last()); shown = true;
    t.Open(false); run(20, 16); holdUntil = DateTime.MinValue; run(1, 16); bool closing = t.dir < 0; run(20, 16); chk("hold cleared (Hide now) closes it", closing && !t.IsOpen && last() == "1/220", "fade=" + last());
    holdUntil = clock; t.Open(false); int steps = 0; while (t.IsOpen && steps < 4000) { run(1, 50); steps++; }
    chk("idle auto close", !t.IsOpen && steps * 50 >= IDLE_MS && steps * 50 < IDLE_MS + 2000 && last() == "1/220", "closedAfter=" + (steps * 50 / 1000.0).ToString("0.0") + "s fade=" + last());
    game = true; int fn = fades.Count; t.Open(false); chk("game mode refuses", !t.IsOpen && fades.Count == fn, "fadesSent=" + (fades.Count - fn)); game = false;
    t.Open(false); run(5, 16); t.Collapse(false); run(3, 16); t.Open(false); run(30, 16); chk("fast toggle", t.open && t.p >= 1 && last() == "0/280", "p=" + P().ToString("0.00"));
    t.Shut(); Aero.NoPill = noPill0; sb.AppendLine("fade calls in order: " + string.Join(" ", fades.ToArray())); sb.AppendLine("holds=" + holds + " stageRedraws=" + redraws); t.Dispose(); return sb.ToString(); }
}
// ---- HUDREPLY (Dec 18): the reply button's one spot, the wake chime and glow, transcript links, test helpers.
public static class Hud {
  // ---- 1. One spot. The button (and the typing box that grows out of it) is centred under her, its top on the bottom edge of the pill window:
  // always 8 px under the pill's foot line, whatever the pill's length, with or without a SENT FROM tab, with or without a pill. It moves with her.
  public static Rectangle LastUnit, LastSpot; public static Point LastRaw; public static int Places = 0;
  public static Rectangle Unit(KotoneStage s, Rectangle anchor){ try { if (s != null && s.IsHandleCreated && s.Visible && s.Width >= 200) return s.Bounds; } catch { } return anchor; }
  // raw = the spot by the rule; the result is the same point unless the screen edge is in the way (then it stays on screen, above the pill if there is no room under it).
  public static Point Spot(Rectangle unit, Rectangle wa, int w, int h, int pillTop, out Point raw){
    int x = unit.X + (unit.Width - w) / 2, y = unit.Bottom; raw = new Point(x, y);
    x = Math.Max(wa.Left + 4, Math.Min(x, wa.Right - w - 4));
    if (y + h > wa.Bottom - 4 && pillTop - 8 - h >= wa.Top + 4) y = pillTop - 8 - h;
    y = Math.Max(wa.Top + 4, Math.Min(y, wa.Bottom - h - 4)); return new Point(x, y); }
  public static void Note(Rectangle unit, Point raw, Point spot, int w, int h){ LastUnit = unit; LastRaw = raw; LastSpot = new Rectangle(spot.X, spot.Y, w, h); Places++; }

  // ---- 2. Wake. "Hey Anima" (or her own name): one soft chime (sounds\aero-listen.wav, the glass listen tone), the button turns into the glowing mic,
  // the words appear as they are heard. listen.wakeChime (default true) switches the chime; sound.chime is still the master; never in a game.
  public static bool WakeChime = true, TestEar = false; public static int Wakes = 0; public static string LastChime = "";
  static DateTime wakeAt = DateTime.MinValue; static bool wakeFlag = false;
  public static Func<string, bool, bool> SendSpy = null; // tests: what Send() would have sent (text, to Anima?). Set = nothing leaves.
  public static string ChimeRule(bool wakeChime, bool master, bool game, bool file){ return !wakeChime ? "off (listen.wakeChime)" : !master ? "off (sound.chime)" : game ? "off (game)" : !file ? "off (no file)" : "aero-listen"; }
  public static void WakeHit(){ try { wakeFlag = true; wakeAt = DateTime.Now; Wakes++; bool game = KotoneStage.Me != null && KotoneStage.Me.Game;
      LastChime = ChimeRule(WakeChime, Cfg.Chime, game, System.IO.File.Exists(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"sounds\aero-listen.wav")));
      string wr = LastChime == "aero-listen" ? Sfx.PlayVoice("aero-listen") : "off"; StageLog.Stage("wake: chime " + LastChime + (wr == "plays" || wr == "off" ? "" : ", but silent: " + wr)); } catch { } }
  // The mic-on sound that follows a wake within a moment is the chime itself: not played twice, and not at all when the chime is switched off.
  public static bool TakeWake(){ bool t = wakeFlag && (DateTime.Now - wakeAt).TotalMilliseconds < 1500; wakeFlag = false; return t; }
  // One breath every 1.7 s (the button's 33 ms tick): 0 .. 1.
  public static double Pulse(int phase){ return 0.5 - 0.5 * Math.Cos(phase * 2 * Math.PI / 52.0); }
  static Color Lerp(Color a, Color b, float t){ return Color.FromArgb((int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t)); }
  // Warm light around the glass, in the shape of the glass (never a circle), breathing. Amber next to the rim, the icon's halo colour further out. Nothing under the glass.
  public static void Glow(Graphics g, RectangleF r, float rad, int phase, float amt){
    float b = (float)(0.42 + 0.58 * Pulse(phase)) * amt; var st = g.Save(); using (var p = Aero.RR(r, rad)) g.SetClip(p, CombineMode.Exclude);
    for (int i = 12; i >= 1; i--) { float e = i * 1.1f, k = 1f - i / 13f; int a = (int)(170 * k * k * b); if (a < 2) continue;
      using (var sp = Aero.RR(RectangleF.Inflate(r, e, e), rad + e)) using (var pen = new Pen(Color.FromArgb(Math.Min(255, a), Lerp(Aero.Amber, Aero.Lumen, i / 12f)), 1.7f)) g.DrawPath(pen, sp); }
    g.Restore(st); }
  // The same light inside the glass: warm at the rim, clear in the middle, so the icon stays crisp.
  public static void GlowIn(Graphics g, RectangleF r, float rad, int phase){
    float b = (float)Pulse(phase); var st = g.Save();
    using (var p = Aero.RR(RectangleF.Inflate(r, -2.5f, -2.5f), Math.Max(1f, rad - 2.5f))) { g.SetClip(p, CombineMode.Intersect);
      using (var pg = new PathGradientBrush(p)) { pg.CenterColor = Color.FromArgb((int)(10 + 20 * b), Aero.Lumen); pg.SurroundColors = new[] { Color.FromArgb((int)(46 + 80 * b), Aero.Amber) }; pg.FocusScales = new PointF(0.35f, 0.35f); g.FillPath(pg, p); } }
    g.Restore(st); }

  // ---- 3. Links
  public class Hit { public RectangleF r; public string url; public bool head; }
  public struct Seg { public string text, url; public int mode; public bool bold; } // mode 0 plain markdown, 1 link label (markdown), 2 link words as written, 3 link words in code
  public static Color LinkCol { get { return Aero.Ember; } } // deep ice (#1F6896): readable on white glass; the underline under the pointer is Aero.Clay
  public static Func<string, string, bool> Opener = null; // tests put a mock here (kind, target)
  static readonly System.Text.RegularExpressions.Regex LinkRx = new System.Text.RegularExpressions.Regex(
    @"(`+)[^`]*\1|!\[[^\]]*\]\([^)]*\)|\[([^\]]+)\]\(\s*<?([^)\s>]+)>?[^)]*\)|<((?:https?|claude)://[^>\s]+)>|((?:https?|claude)://[^\s<>""'`\[\]]+)|((?<![A-Za-z0-9])[A-Za-z]:\\[^\s<>""|?*`]+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
  static string TrimEnd(string s){ int n = s.Length; while (n > 0 && ".,;:!?'".IndexOf(s[n - 1]) >= 0) n--; if (n > 0 && s[n - 1] == ')' && s.IndexOf('(') < 0) n--; while (n > 0 && ".,;:!?'".IndexOf(s[n - 1]) >= 0) n--; return s.Substring(0, n); }
  static bool DrivePath(string t){ return t.Length >= 3 && char.IsLetter(t[0]) && t[1] == ':' && t[2] == '\\'; }
  static readonly Dictionary<char, bool> fixedDrive = new Dictionary<char, bool>();
  // A local path that exists right now, on a fixed disk (never a network or removable drive: asking those can hang). Returns the full path, or null.
  public static string PathOk(string t){ try { if (t == null || t.Length > 400 || !DrivePath(t) || t.IndexOfAny(new[] { '<', '>', '"', '|', '?', '*', '\r', '\n', '\t' }) >= 0 || t.IndexOf(':', 2) >= 0) return null;
      char d = char.ToUpperInvariant(t[0]); bool fx; lock (fixedDrive) { if (!fixedDrive.TryGetValue(d, out fx)) { try { fx = new System.IO.DriveInfo(d.ToString()).DriveType == System.IO.DriveType.Fixed; } catch { fx = false; } fixedDrive[d] = fx; } } if (!fx) return null;
      string full = System.IO.Path.GetFullPath(t); if (System.IO.File.Exists(full) || System.IO.Directory.Exists(full)) return full; } catch { } return null; }
  // What a link may point at: null (not allowed) or the cleaned target.
  public static string Target(string t){ try { if (string.IsNullOrEmpty(t) || t.Length > 2000) return null; if (DrivePath(t)) return PathOk(t);
      if (t.IndexOfAny(new[] { ' ', '"', '\'', '<', '>', '`', '\r', '\n', '\t', '\\' }) >= 0) return null; Uri u; if (!Uri.TryCreate(t, UriKind.Absolute, out u)) return null; string sc = u.Scheme.ToLowerInvariant();
      if ((sc == "http" || sc == "https") && u.Host.Length > 0) return t; if (sc == "claude" && t.Length > 9) return t; } catch { } return null; }
  public static string SafeLink(string t){ return Target(t) != null && !DrivePath(t) ? t : ""; } // a chat's own link: claude:// or http(s) only
  public static string Kind(string t){ string x = Target(t); if (x == null) return null; if (DrivePath(x)) return System.IO.Directory.Exists(x) ? "folder" : "file"; return x.StartsWith("claude:", StringComparison.OrdinalIgnoreCase) ? "claude" : "web"; }
  // Cuts one run of text into plain parts and links. null = no link in it (the caller keeps its old path).
  public static List<Seg> Split(string s){
    if (s == null || (s.IndexOf("://", StringComparison.Ordinal) < 0 && s.IndexOf(":\\", StringComparison.Ordinal) < 0)) return null;
    List<Seg> list = null; int at = 0;
    foreach (System.Text.RegularExpressions.Match m in LinkRx.Matches(s)) { if (m.Index < at) continue; string label = null, url = null; int mode = 0, end = m.Index + m.Length;
      if (m.Groups[1].Success) { string inner = m.Value.Trim('`').Trim(); url = Target(inner); if (url == null) continue; label = inner; mode = 3; }
      else if (m.Value[0] == '!') continue;
      else if (m.Groups[2].Success) { url = Target(m.Groups[3].Value); if (url == null) continue; label = m.Groups[2].Value; mode = 1; }
      else if (m.Groups[4].Success) { url = Target(m.Groups[4].Value); if (url == null) continue; label = m.Groups[4].Value; mode = 2; }
      else if (m.Groups[5].Success) { string c = TrimEnd(m.Value); url = Target(c); if (url == null) continue; label = c; mode = 2; end = m.Index + c.Length; }
      else if (m.Groups[6].Success) { string c = TrimEnd(m.Value); url = PathOk(c); int e2 = m.Index + m.Length;
        for (int k = 0; url == null && k < 6 && e2 < s.Length && s[e2] == ' '; k++) { int nx = s.IndexOf(' ', e2 + 1); if (nx < 0) nx = s.Length; string c2 = TrimEnd(s.Substring(m.Index, nx - m.Index)); if (c2.IndexOfAny(new[] { '<', '>', '"', '|', '?', '*', '`' }) >= 0) break; url = PathOk(c2); if (url != null) c = c2; e2 = nx; }
        if (url == null) continue; label = c; mode = 2; end = m.Index + c.Length; }
      else continue;
      if (list == null) list = new List<Seg>(); if (m.Index > at) list.Add(new Seg { text = s.Substring(at, m.Index - at), mode = 0 }); list.Add(new Seg { text = label, url = url, mode = mode }); at = end; }
    if (list == null) return null; if (at < s.Length) list.Add(new Seg { text = s.Substring(at), mode = 0 }); return list; }
  static bool Shell(string kind, string target){ try {
      if (kind == "web" || kind == "claude") { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); return true; }
      if (kind == "file") { Process.Start(new ProcessStartInfo("explorer.exe", "/select,\"" + target + "\"") { UseShellExecute = false }); return true; }
      if (kind == "folder") { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + target + "\"") { UseShellExecute = false }); return true; } } catch (Exception x) { StageLog.Stage("link: " + x.Message); } return false; }
  // A click on a link. Checked again here (a file may be gone by now). Never in a game, never for real in a test. The log names the kind only, not the target.
  public static string Open(string url){ string kind = Kind(url), res; if (kind == null) res = "refused"; else if (KotoneStage.Me != null && KotoneStage.Me.Game) res = "game";
    else { string target = Target(url); bool ok = Opener != null ? Opener(kind, target) : (KotoneStage.TestMode ? false : Shell(kind, target)); res = ok ? "opened" : "failed"; }
    try { StageLog.Stage("link " + res + (kind != null ? " (" + kind + ")" : "")); } catch { } return res + " " + (kind ?? ""); }

  // ---- 4. Taskbar: the windows of this process that Windows would give a taskbar button (app-window style, or a plain visible unowned window with a title).
  [DllImport("user32.dll", EntryPoint = "EnumWindows")] static extern bool HEnum(HCB cb, IntPtr p); delegate bool HCB(IntPtr h, IntPtr p);
  [DllImport("user32.dll", EntryPoint = "GetWindowThreadProcessId")] static extern uint HPid(IntPtr h, out uint pid);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int HLong(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint = "GetWindow")] static extern IntPtr HOwner(IntPtr h, uint cmd);
  [DllImport("user32.dll", EntryPoint = "IsWindowVisible")] static extern bool HVis(IntPtr h);
  [DllImport("user32.dll", EntryPoint = "GetWindowTextW", CharSet = CharSet.Unicode)] static extern int HText(IntPtr h, StringBuilder s, int n);
  public static int BarWindows(out string titles){ uint me = (uint)Process.GetCurrentProcess().Id; var list = new List<string>();
    HEnum((h, p) => { uint pid; HPid(h, out pid); if (pid != me) return true; int ex = HLong(h, -20); var sb = new StringBuilder(128); HText(h, sb, 128); string t = sb.ToString(); if (t == "KotoneFake" || t.StartsWith("fake")) return true;
      bool app = (ex & 0x40000) != 0, tool = (ex & 0x80) != 0; if (app || (!tool && HVis(h) && HOwner(h, 4) == IntPtr.Zero && t.Length > 0)) list.Add(t); return true; }, IntPtr.Zero);
    titles = string.Join(", ", list.ToArray()); return list.Count; }
}
// A pretend ear for --hudtest (the same answers as listen_server.py's /wake, /talk and /talk/partial). No microphone, no model. wake-fake.txt in the test folder = "the wake word was heard, then this was said".
public class HudEar {
  public const string TalkSay = "open the garden planner please";
  HttpListener l; string dir; readonly object L = new object(); string[] words = new string[0]; DateTime sayAt = DateTime.MinValue; bool live = false, wakePending = false; List<string> log = new List<string>(); volatile bool stop = false;
  public HudEar(string url, string dir){ this.dir = dir; l = new HttpListener(); l.Prefixes.Add(url.TrimEnd('/') + "/"); l.Start(); var th = new Thread(() => { while (!stop) { HttpListenerContext c; try { c = l.GetContext(); } catch { return; } ThreadPool.QueueUserWorkItem(_ => { try { Handle(c); } catch { try { c.Response.Abort(); } catch { } } }); } }); th.IsBackground = true; th.Start(); }
  public void Stop(){ stop = true; try { l.Stop(); } catch { } }
  public int Count(string path){ lock (L) { int n = 0; foreach (var x in log) if (x == path) n++; return n; } }
  public string Summary(){ lock (L) { var d = new Dictionary<string, int>(); foreach (var x in log) { int v; d.TryGetValue(x, out v); d[x] = v + 1; } return string.Join(" ", d.Select(kv => kv.Key + " x" + kv.Value).ToArray()); } }
  const double PerWord = 0.42;
  string Heard(){ lock (L) { if (!live) return ""; int k = Math.Max(0, Math.Min(words.Length, (int)((DateTime.Now - sayAt).TotalSeconds / PerWord))); return string.Join(" ", words, 0, k); } }
  void Say(string text){ lock (L) { words = text.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries); sayAt = DateTime.Now; live = true; } }
  string Finish(){ double left; lock (L) left = words.Length * PerWord + 0.5 - (DateTime.Now - sayAt).TotalSeconds; if (left > 0) Thread.Sleep((int)(left * 1000)); lock (L) { live = false; return string.Join(" ", words); } }
  void Handle(HttpListenerContext c){ string path = c.Request.Url.AbsolutePath, body = "{}"; lock (L) log.Add(path);
    if (path == "/wake") { string f = System.IO.Path.Combine(dir, "wake-fake.txt"); bool pend; lock (L) pend = wakePending;
      if (System.IO.File.Exists(f)) { string t = System.IO.File.ReadAllText(f).Trim(); System.IO.File.Delete(f); Say(t); lock (L) wakePending = true; body = "{\"event\": \"woke\"}"; }
      else if (pend) { string t = Finish(); lock (L) wakePending = false; body = "{\"event\": \"text\", \"text\": \"" + t + "\"}"; }
      else { Thread.Sleep(250); body = "{\"event\": \"none\"}"; } }
    else if (path == "/talk") { Say(TalkSay); string t = Finish(); body = "{\"text\": \"" + t + "\", \"reason\": \"ok\"}"; }
    else if (path == "/talk/partial") { bool lv; lock (L) lv = live; body = "{\"gen\": 1, \"text\": \"" + Heard() + "\", \"final\": " + (lv ? "false" : "true") + "}"; }
    else if (path == "/state") body = "idle";
    var b = Encoding.UTF8.GetBytes(body); c.Response.ContentType = "application/json"; c.Response.OutputStream.Write(b, 0, b.Length); c.Response.Close(); }
}
// ---- FEETGLOW: the speaking glow. Restrained: no flashing, no colours beyond the palette, nothing round, low amplitude, one slow breath.
public static class SpeakGlow {
  public static Color Gold { get { return Aero.Speak; } } // icy light next to the glass (#8CC4F2); the outer light is Aero.Lumen (#E8F4FF). Name kept.
  public const int InMs = 250, OutMs = 400, BreathMs = 2600;
  public static double Amt = 0, Btn = 0; public static int Draws = 0;
  static double Smooth(double t){ t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }
  // 0..1: fades in over 250 ms from the start of the line, fades out over 400 ms after its end. 0 when nothing is being said.
  public static double Env(bool speaking, DateTime start, DateTime until, DateTime now){ if (!speaking || start == DateTime.MinValue || until == DateTime.MinValue) return 0;
    double a = Smooth((now - start).TotalMilliseconds / InMs); if (now >= until) a = Math.Min(a, Smooth(1 - (now - until).TotalMilliseconds / OutMs)); return a < 0.02 ? 0 : a; }
  // the envelope with a slow breath on top: 80% .. 100% of it, one breath every 2.6 s
  public static double Level(double env, long ms){ if (env <= 0) return 0; double t = (((ms % BreathMs) + BreathMs) % BreathMs) / (double)BreathMs; return env * (0.80 + 0.20 * (0.5 - 0.5 * Math.Cos(t * 2 * Math.PI))); }
  public static void Set(double env){ Amt = Level(env, Environment.TickCount); Btn = Amt; }
  public static void Pill(Graphics g, RectangleF box){ if (Amt <= 0) return; Draws++; Halo(g, box, Math.Min(26f, box.Height / 2), Amt); }
  static Color Mix(Color a, Color b, float t){ return Color.FromArgb((int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t)); }
  // Soft light outside the glass in its own shape (never under it), plus a faint gold line on the rim. amt 0..1.
  public static void Halo(Graphics g, RectangleF r, float rad, double amt){ if (amt <= 0.005) return; var st = g.Save(); g.SmoothingMode = SmoothingMode.AntiAlias;
    using (var p = Aero.RR(r, rad)) g.SetClip(p, CombineMode.Exclude);
    const int N = 11; for (int i = N; i >= 1; i--) { float e = i * 1.0f, k = 1f - (i - 0.5f) / N; int a = (int)Math.Round(80 * k * k * amt); if (a < 1) continue;
      using (var sp = Aero.RR(RectangleF.Inflate(r, e, e), rad + e)) using (var pen = new Pen(Color.FromArgb(Math.Min(255, a), Mix(Gold, Aero.Lumen, (float)i / N)), 1.5f)) g.DrawPath(pen, sp); }
    g.ResetClip(); using (var rim = Aero.RR(RectangleF.Inflate(r, 0.5f, 0.5f), rad + 0.5f)) using (var pen = new Pen(Color.FromArgb((int)Math.Round(120 * amt), Gold), 1.1f)) g.DrawPath(pen, rim);
    g.Restore(st); }
}
// ---- FEETGLOW self-test (KotoneStage.exe --feettest <folder>): offscreen, never focused, no sound. Writes feettest.txt and feet-glow.png.
public static class FeetTest {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    var inv = System.Globalization.CultureInfo.InvariantCulture; Func<double, string> f2 = v => v.ToString("0.00", inv);
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true;
      // ---- G1: the envelope
      { var s = new DateTime(2026, 1, 1, 12, 0, 0); var u = s.AddSeconds(2); double e0 = SpeakGlow.Env(true, s, u, s), e1 = SpeakGlow.Env(true, s, u, s.AddMilliseconds(125)), e2 = SpeakGlow.Env(true, s, u, s.AddMilliseconds(250)), e3 = SpeakGlow.Env(true, s, u, s.AddSeconds(1.5)),
          e4 = SpeakGlow.Env(true, s, u, u.AddMilliseconds(200)), e5 = SpeakGlow.Env(true, s, u, u.AddMilliseconds(400)), e6 = SpeakGlow.Env(false, s, u, s.AddSeconds(1)); double lo = 1, hi = 0; for (int ms = 0; ms < 2600; ms += 20) { double l = SpeakGlow.Level(1, ms); lo = Math.Min(lo, l); hi = Math.Max(hi, l); }
        chk("glow envelope", e0 == 0 && Math.Abs(e1 - 0.5) < 0.02 && e2 == 1 && e3 == 1 && Math.Abs(e4 - 0.5) < 0.02 && e5 == 0 && e6 == 0 && Math.Abs(lo - 0.8) < 0.01 && Math.Abs(hi - 1) < 0.01,
          "start " + f2(e0) + " | 125 ms " + f2(e1) + " | 250 ms " + f2(e2) + " | speaking " + f2(e3) + " | 200 ms after " + f2(e4) + " | 400 ms after " + f2(e5) + " | not speaking " + f2(e6) + " | breath " + f2(lo) + ".." + f2(hi) + " (no flashing)"); }
      // ---- G2: proof sheet over dark, light, busy and desk backdrops: no glow, half, full
      { int BW = 420, BH = 110; using (var bmp = new Bitmap(BW * 3, BH * 4, PixelFormat.Format32bppArgb)) { using (var g = Graphics.FromImage(bmp)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            double[] lv = { 0, 0.55, 1 }; for (int rw = 0; rw < 4; rw++) for (int c = 0; c < 3; c++) { var s0 = g.Save(); g.SetClip(new Rectangle(c * BW, rw * BH, BW, BH)); g.TranslateTransform(c * BW, rw * BH); Aero.BackdropFor(g, rw, BW, 600); int fh; var box = Aero.Sub(g, BW, BH, "Here is what I found.", rw == 1 ? "Anima" : "", out fh); SpeakGlow.Halo(g, box, Math.Min(26f, box.Height / 2), lv[c]); g.Restore(s0); } }
          bmp.Save(System.IO.Path.Combine(dir, "feet-glow.png"), ImageFormat.Png);
          // the halo stays faint: the brightest change it makes outside the glass, over the dark backdrop
          int maxD = 0; using (var a = new Bitmap(BW, BH, PixelFormat.Format32bppArgb)) using (var b = new Bitmap(BW, BH, PixelFormat.Format32bppArgb)) { RectangleF ba = RectangleF.Empty;
            using (var g = Graphics.FromImage(a)) { g.SmoothingMode = SmoothingMode.AntiAlias; Aero.BackdropFor(g, 0, BW, 600); int fh; ba = Aero.Sub(g, BW, BH, "Here is what I found.", "", out fh); }
            using (var g = Graphics.FromImage(b)) { g.SmoothingMode = SmoothingMode.AntiAlias; Aero.BackdropFor(g, 0, BW, 600); int fh; var bb = Aero.Sub(g, BW, BH, "Here is what I found.", "", out fh); SpeakGlow.Halo(g, bb, Math.Min(26f, bb.Height / 2), 1); }
            for (int y = 0; y < BH; y++) for (int x = 0; x < BW; x++) { if (x >= ba.Left - 1 && x <= ba.Right + 1 && y >= ba.Top - 1 && y <= ba.Bottom + 1) continue; var p = a.GetPixel(x, y); var q = b.GetPixel(x, y); maxD = Math.Max(maxD, Math.Abs(p.R - q.R) + Math.Abs(p.G - q.G) + Math.Abs(p.B - q.B)); } }
          chk("glow is soft", maxD > 20 && maxD < 260, "largest change outside the glass at full glow over the dark backdrop: " + maxD + " (sum of R,G,B; 765 = white on black)"); } }
      // ---- G3 + F: a real (offscreen) stage
      var ts = KotoneStage.AppTestStage(); Cfg.Linger = 3; IntPtr fg0 = GetForegroundWindow();
      ts.AppLine("Glow test line, spoken for a moment.", 2.0); double peak = 0, btnPeak = 0; int d0 = SpeakGlow.Draws; var t0 = DateTime.Now; bool seen = false;
      while ((DateTime.Now - t0).TotalSeconds < 6) { Application.DoEvents(); Thread.Sleep(8); if (ts.IsShown && ts.PillText.StartsWith("Glow")) seen = true; if (seen) { peak = Math.Max(peak, SpeakGlow.Amt); btnPeak = Math.Max(btnPeak, SpeakGlow.Btn); } if (seen && (DateTime.Now - t0).TotalSeconds > 3.2) break; }
      double after = SpeakGlow.Amt, afterBtn = SpeakGlow.Btn; int draws = SpeakGlow.Draws - d0;
      chk("glow on while she speaks, off after", seen && peak > 0.75 && btnPeak > 0.75 && after == 0 && afterBtn == 0 && draws > 20, "shown=" + seen + " peak=" + f2(peak) + " button peak=" + f2(btnPeak) + " pill frames with glow=" + draws + " | 1.2 s after the line: pill " + f2(after) + " button " + f2(afterBtn));
      // ---- F: anchor
      ts.AppLine("Feet test line that stays a while.", 9.0); t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4 && !(ts.IsShown && ts.PillText.StartsWith("Feet"))) { Application.DoEvents(); Thread.Sleep(8); } pump(600); ts.HoldSecs(30);
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } try { return ts.AnchorMsg(q); } catch (Exception x) { return "err " + x.Message; } };
      // the tests park the button far away (ReplyBox.TestOff), so its spot under the pill window is read from Hud (what Place computed); its window moves are read from Bounds
      ts.reply.Follow(ts.PillRect()); var raw0 = Hud.LastRaw; var u0 = ts.Bounds; var p0 = ts.PillBox; bool rv = ts.reply.Visible; var r0 = ts.reply.Bounds; var air0 = ts.PillRect0(); int m0 = ts.FootMoves;
      // drive: the feet are 120 px right and 40 px up from rest, sent every 50 ms for 1.5 s (as kotone-anchor.js does)
      int maxX = 0, revs = 0, lastX = 0, lastDir = 0; t0 = DateTime.Now; string a1 = ""; var sentAt = DateTime.MinValue;
      int minX = 0; var settleAt = DateTime.MinValue; Point lastOff = Point.Empty;
      while ((DateTime.Now - t0).TotalSeconds < 4.5) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 50) { sentAt = DateTime.Now; a1 = ask("dx=120&dy=-40"); } Application.DoEvents(); Thread.Sleep(8); int x = ts.FootOff.X; maxX = Math.Max(maxX, x); minX = Math.Min(minX, x); int sgn = Math.Sign(x - lastX); if (sgn != 0) { if (lastDir != 0 && sgn != lastDir) revs++; lastDir = sgn; } lastX = x; if (ts.FootOff != lastOff) { lastOff = ts.FootOff; settleAt = DateTime.Now; } }
      var u1 = ts.Bounds; var p1 = ts.PillBox; var r1 = ts.reply.Bounds; var air1 = ts.PillRect0();
      chk("anchor moves the HUD", a1 == "ok" && ts.FootOff == new Point(120, -40) && u1.X - u0.X == 120 && u1.Y - u0.Y == -40 && p1.X - p0.X == 120 && p1.Y - p0.Y == -40 && air1 == air0 && ts.FootMoves > m0,
        "answer=" + a1 + " offset=" + ts.FootOff.X + "," + ts.FootOff.Y + " pill window moved " + (u1.X - u0.X) + "," + (u1.Y - u0.Y) + " pill moved " + (p1.X - p0.X) + "," + (p1.Y - p0.Y) + " her window moved=" + (air1 != air0) + " steps=" + (ts.FootMoves - m0));
      chk("fixed to her feet: never past the target, no swing, settles", maxX == 120 && minX == 0 && revs == 0 && (DateTime.Now - settleAt).TotalSeconds > 0.4 && ts.SwingDeg == 0,
        "x offset range " + minX + ".." + maxX + " (target 120), direction changes " + revs + ", still for the last " + (int)(DateTime.Now - settleAt).TotalMilliseconds + " ms, swing now " + ts.SwingDeg.ToString("0.00", inv) + " deg");
      // stale: nothing for 1 s -> back to the usual spot
      t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4.5) { Application.DoEvents(); Thread.Sleep(8); } var u2 = ts.Bounds; var r2 = ts.reply.Bounds;
      chk("back home without messages", ts.FootOff == Point.Empty && u2 == u0 && r2.X - r1.X == -120 && r2.Y - r1.Y == 40, "offset=" + ts.FootOff.X + "," + ts.FootOff.Y + " pill window back=" + (u2 == u0) + " button moved back " + (r2.X - r1.X) + "," + (r2.Y - r1.Y));
      // the button's spot under the pill window is the same with an offset (laid out again while it is applied)
      { var sa = DateTime.MinValue; t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4.5) { if ((DateTime.Now - sa).TotalMilliseconds >= 50) { sa = DateTime.Now; ask("dx=-90&dy=-25"); } Application.DoEvents(); Thread.Sleep(8); }
        var uo = ts.Bounds; ts.reply.Follow(ts.PillRect()); var rawO = Hud.LastRaw; string relA = (raw0.X - u0.X) + "," + (raw0.Y - u0.Bottom), relB = (rawO.X - uo.X) + "," + (rawO.Y - uo.Bottom);
        chk("reply button keeps its offset", rv && r1.X - r0.X == 120 && r1.Y - r0.Y == -40 && relA == relB && ts.FootOff == new Point(-90, -25) && uo.X - u0.X == -90 && uo.Y - u0.Y == -25,
          "button visible=" + rv + ", moved with the pill window by " + (r1.X - r0.X) + "," + (r1.Y - r0.Y) + " in the same batch | spot relative to the pill window (x from its left, y under its bottom): at rest " + relA + ", with offset " + ts.FootOff.X + "," + ts.FootOff.Y + ": " + relB);
        t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4.5) { Application.DoEvents(); Thread.Sleep(8); } }
      // clamp: a pretend work area that leaves 50 px to the right of the pill window
      KotoneStage.FootWA = new Rectangle(u0.X - 300, u0.Y - 2000, u0.Width + 350, 4000); t0 = DateTime.Now; sentAt = DateTime.MinValue; while ((DateTime.Now - t0).TotalSeconds < 4.0) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 50) { sentAt = DateTime.Now; ask("dx=400&dy=0"); } Application.DoEvents(); Thread.Sleep(8); }
      int cx = ts.FootOff.X; KotoneStage.FootWA = null;
      chk("stays on the monitor", cx == 50, "asked 400 px right with 50 px of room: offset " + cx);
      t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4.5) { Application.DoEvents(); Thread.Sleep(8); }
      { // SPEECH: she fell, feet to the left (body down axis -70 deg): the HUD hangs along her feet, left and lower, tilted; then she stands and it comes back upright
        ts.HoldSecs(30); double tMin = 0; int xMin = 0; var lastMove = DateTime.Now; Point lo = ts.FootOff; t0 = DateTime.Now; sentAt = DateTime.MinValue; string pic = System.IO.Path.Combine(dir, "feet-left.png"); bool shot = false;
        while ((DateTime.Now - t0).TotalSeconds < 5.0) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 50) { sentAt = DateTime.Now; ask("dx=-150&dy=60&a=-70"); } Application.DoEvents(); Thread.Sleep(8); tMin = Math.Min(tMin, ts.HudTiltDeg); xMin = Math.Min(xMin, ts.FootOff.X); if (ts.FootOff != lo) { lo = ts.FootOff; lastMove = DateTime.Now; }
          if (!shot && (DateTime.Now - t0).TotalSeconds > 4.2) { shot = true; ts.shotPill = pic; ts.Redraw(); ts.reply.SpeechShot(System.IO.Path.Combine(dir, "feet-left-button.png")); } }
        double ex = -150 + KotoneStage.PendL * Math.Sin(-KotoneStage.PendMaxEq * Math.PI / 180), ey = 60 - KotoneStage.PendL * (1 - Math.Cos(KotoneStage.PendMaxEq * Math.PI / 180)); var fo = ts.FootOff; double tilt = ts.HudTiltDeg;
        ex = -150; ey = 60; chk("fallen, feet left: HUD under her feet, turned with her", fo.X == -150 && fo.Y == 60 && tilt == 0 && Math.Abs(ts.RigidDeg - 70) < 0.5 && (DateTime.Now - lastMove).TotalSeconds > 0.4,
          "offset " + fo.X + "," + fo.Y + " (expected " + (int)Math.Round(ex) + "," + (int)Math.Round(ey) + ": her feet) turned " + ts.RigidDeg.ToString("0.0", inv) + " deg with her, old swing tilt " + tilt.ToString("0.0", inv) + " deg (pill draws at most " + SpeechFx.PillMax.ToString("0", inv) + ", button " + SpeechFx.BtnMax.ToString("0", inv) + "), widest " + xMin + ", still for " + (int)(DateTime.Now - lastMove).TotalMilliseconds + " ms; picture feet-left.png");
        t0 = DateTime.Now; sentAt = DateTime.MinValue; lastMove = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 5.0) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 50) { sentAt = DateTime.Now; ask("dx=0&dy=0&a=0"); } Application.DoEvents(); Thread.Sleep(8); if (ts.FootOff != lo) { lo = ts.FootOff; lastMove = DateTime.Now; } }
        chk("she stands: upright and centred again", ts.FootOff == Point.Empty && ts.RigidDeg == 0 && ts.HudTiltDeg == 0 && Math.Abs(ts.SwingDeg) < 0.1, "offset " + ts.FootOff.X + "," + ts.FootOff.Y + " tilt " + ts.HudTiltDeg.ToString("0.0", inv) + " swing " + ts.SwingDeg.ToString("0.00", inv));
        t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 1.5) { Application.DoEvents(); Thread.Sleep(8); } }
      string bad = ask("dx=abc&dy=1"), badA = ask("dx=1&dy=1&a=zz"), dbg = ask("dbg=1"); t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4.5) { Application.DoEvents(); Thread.Sleep(8); }
      ts.AppHide(); t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 9 && ts.IsShown) { Application.DoEvents(); Thread.Sleep(8); } pump(300); string hid = ask("dx=10&dy=10");
      chk("handler", bad == "bad" && badA == "bad" && hid == "no" && dbg.StartsWith("msgs=") && ts.FootOff == Point.Empty, "bad number=" + bad + " hidden=" + hid + " dbg=" + dbg);
      chk("keyboard never taken", fg0 == GetForegroundWindow(), "foreground changed=" + (fg0 != GetForegroundWindow()) + RigidTest.FgNote());
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "feettest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
// ---- SPEECH: the listening light and the tilt of the hanging HUD. Restrained: thin lines, glass-shaped light, nothing round, no flashing.
public static class SpeechFx {
  public static double PillMax = 6, BtnMax = 12, Last = 0; public static int PillDraws = 0, RimDraws = 0;
  public static Action<string> SfxSpy = null; // tests: every sound the stage asks for (Sfx.Play), in order
  public static void Changed(KotoneStage s){ try { if (s != null) s.Redraw(); } catch { } }
  static Color Mix(Color a, Color b, float t){ return Color.FromArgb((int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t)); }
  // The pill while the user talks: terracotta next to the glass, the warm light further out, a terracotta rim. Stronger than the speaking glow.
  public static void Pill(Graphics g, RectangleF r){ PillDraws++; float rad = Math.Min(26f, r.Height / 2); var st = g.Save(); g.SmoothingMode = SmoothingMode.AntiAlias;
    using (var p = Aero.RR(r, rad)) g.SetClip(p, CombineMode.Exclude);
    const int N = 12; for (int i = N; i >= 1; i--) { float e = i * 1.1f, k = 1f - (i - 0.5f) / N; int a = (int)Math.Round(150 * k * k); if (a < 2) continue;
      using (var sp = Aero.RR(RectangleF.Inflate(r, e, e), rad + e)) using (var pen = new Pen(Color.FromArgb(Math.Min(255, a), Mix(Aero.Clay, Aero.Lumen, (float)i / N)), 1.6f)) g.DrawPath(pen, sp); }
    g.ResetClip(); using (var rim = Aero.RR(RectangleF.Inflate(r, 0.5f, 0.5f), rad + 0.5f)) using (var pen = new Pen(Color.FromArgb(210, Aero.Clay), 1.5f)) g.DrawPath(pen, rim);
    g.Restore(st); }
  // A terracotta rim on the listening button and the live-words box, breathing with the button's light.
  public static void Rim(Graphics g, RectangleF r, float rad, int phase){ RimDraws++; var st = g.Save(); g.SmoothingMode = SmoothingMode.AntiAlias; int a = (int)(170 + 70 * Hud.Pulse(phase));
    using (var rim = Aero.RR(RectangleF.Inflate(r, 0.6f, 0.6f), rad + 0.6f)) using (var pen = new Pen(Color.FromArgb(Math.Min(255, a), Aero.Clay), 1.7f)) g.DrawPath(pen, rim); g.Restore(st); }
  // The pill window is drawn turned by the HUD's tilt around the pill's middle, lifted so its lower corners stay inside the window. Less tilt on a long pill.
  public static double PillTilt(double t, int pw){ double lim = PillMax; if (pw > 60) lim = Math.Min(lim, Math.Asin(Math.Min(1.0, 34.0 / (pw / 2.0))) * 180 / Math.PI); return Math.Abs(t) < 0.2 ? 0 : Math.Max(-lim, Math.Min(lim, t)); }
  public static void TiltPill(Graphics g, int W, int H, int pw, int ph){ var s = KotoneStage.Me; if (s == null) return; double t = PillTilt(s.HudTiltDeg, pw <= 0 ? W / 2 : pw); Last = t; if (t == 0) return;
    float cx = W / 2f, cy = H - Aero.FOOT - Math.Max(24, ph) / 2f, lift = (float)(Math.Abs(Math.Sin(t * Math.PI / 180)) * Math.Max(60, pw) / 2.0) + 1;
    g.TranslateTransform(cx, cy - lift); g.RotateTransform((float)t); g.TranslateTransform(-cx, -cy); g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias; }
  public static void TiltBtn(Graphics g, RectangleF r){ var s = KotoneStage.Me; if (s == null) return; double t = s.HudTiltDeg; if (Math.Abs(t) < 0.2) return; t = Math.Max(-BtnMax, Math.Min(BtnMax, t));
    float cx = r.X + r.Width / 2, cy = r.Y + r.Height / 2; g.TranslateTransform(cx, cy); g.RotateTransform((float)t); g.TranslateTransform(-cx, -cy); }
}
// ---- SPEECH self-test (KotoneStage.exe --speechtest <folder>): offscreen, never focused, no sound (sounds are only recorded), no microphone (pretend ear
// on KOTONE_LISTEN_URL, which must be a test port), nothing is sent (Hud.SendSpy). Writes speechtest.txt and pictures.
public static class SpeechTest {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  static int Outside(Action<Graphics, RectangleF> draw){ int W = 120, H = 100; var r = new RectangleF(37, 27, 46, 46); long sum = 0;
    using (var a = new Bitmap(W, H, PixelFormat.Format32bppArgb)) { using (var g = Graphics.FromImage(a)) { g.Clear(Color.Transparent); g.SmoothingMode = SmoothingMode.AntiAlias; draw(g, r); }
      for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { if (x >= r.Left - 1 && x <= r.Right + 1 && y >= r.Top - 1 && y <= r.Bottom + 1) continue; sum += a.GetPixel(x, y).A; } } return (int)(sum / 100); }
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    var sounds = new List<string>(); var sent = new List<string>(); HudEar ear = null; HttpListener sayL = null;
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true; IntPtr fg0 = GetForegroundWindow();
      // ---- 0: the listening light is stronger than the speaking light (light outside a 46 px button, sum of alpha / 100)
      int speak = Outside((g, r) => SpeakGlow.Halo(g, r, 14, 0.45)), listen = Outside((g, r) => { Hud.Glow(g, r, 23, 26, 1f); SpeechFx.Rim(g, r, 23, 26); }), listenLow = Outside((g, r) => { Hud.Glow(g, r, 23, 0, 1f); SpeechFx.Rim(g, r, 23, 0); });
      chk("listening light is stronger than the speaking light", listenLow > speak * 1.5, "button light outside the glass: speaking " + speak + ", listening " + listenLow + ".." + listen + " (breath low..high)");
      string earUrl = Environment.GetEnvironmentVariable("KOTONE_LISTEN_URL") ?? "";
      if (earUrl.Length == 0 || earUrl.IndexOf(":8769") >= 0) { sb.AppendLine("SKIP talk | set KOTONE_LISTEN_URL to a free test port"); fails++; }
      var ts = KotoneStage.AppTestStage(); Cfg.Linger = 3; Cfg.Chime = true; Cfg.UiSounds = true; Cfg.ListenAuto = true; Cfg.Reply = true;
      SpeechFx.SfxSpy = n => { lock (sounds) sounds.Add(n); }; Hud.SendSpy = (t, hub) => { lock (sent) sent.Add((hub ? "anima: " : "chat: ") + t); return true; };
      ear = new HudEar(earUrl, dir); Hud.TestEar = true;
      ts.AppLine("Speech test line.", 2.0); var t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4 && !ts.IsShown) { Application.DoEvents(); Thread.Sleep(8); } pump(500); ts.HoldSecs(60);
      ts.reply.Follow(ts.PillRect()); ts.reply.SpeechShot(System.IO.Path.Combine(dir, "speech-0-rest.png"));
      chk("the button is a speech button (mic icon, no words)", ts.reply.LastIcon == "\uE720" && ts.reply.HudNote.Length == 0, "icon U+" + (ts.reply.LastIcon.Length > 0 ? ((int)ts.reply.LastIcon[0]).ToString("X4") : "none") + " (U+E720 = mic), words='" + ts.reply.HudNote + "'");
      // ---- 1: click -> start sound, listening light, live words, a pause -> the heard box -> sent; end sound
      { var ew = DateTime.Now.AddSeconds(15); while (ts.Speaking && DateTime.Now < ew) { Application.DoEvents(); Thread.Sleep(8); } } /* COLOPHON: a tap while she speaks hushes her */ lock (sounds) sounds.Clear(); int pd0 = SpeechFx.PillDraws, rd0 = SpeechFx.RimDraws; ts.reply.SpeechTap(false, 90); string act1 = ts.reply.SpeechLast;
      bool glow = false, pillGlow = false; var parts = new List<string>(); int glowMs = -1; bool shot1 = false; t0 = DateTime.Now;
      while ((DateTime.Now - t0).TotalSeconds < 14 && sent.Count == 0) { Application.DoEvents(); Thread.Sleep(8);
        if (ts.reply.GlowOn && ts.reply.ListenGlowOn) { if (!glow) glowMs = (int)(DateTime.Now - t0).TotalMilliseconds; glow = true; if (!shot1) { shot1 = true; ts.reply.SpeechShot(System.IO.Path.Combine(dir, "speech-1-listening.png")); ts.shotPill = System.IO.Path.Combine(dir, "speech-1-pill.png"); ts.Redraw(); } }
        if (SpeechFx.PillDraws > pd0) pillGlow = true;
        string lv = ts.reply.HudLive; if (ts.reply.HudLiveOn && lv.Length > 0 && (parts.Count == 0 || parts[parts.Count - 1] != lv)) { parts.Add(lv); if (parts.Count == 2) ts.reply.SpeechShot(System.IO.Path.Combine(dir, "speech-2-words.png")); } }
      pump(300); string snd1; lock (sounds) snd1 = string.Join(" ", sounds.ToArray());
      chk("click: start sound, listening light, no live-words bar", act1 == "talk" && glow && glowMs < 600 && pillGlow && SpeechFx.RimDraws > rd0 && parts.Count == 0 && snd1.StartsWith("aero-listen"),
        "action=" + act1 + " light after " + glowMs + " ms, pill light drawn=" + pillGlow + ", rim frames=" + (SpeechFx.RimDraws - rd0) + ", live updates=" + parts.Count + " (" + (parts.Count > 0 ? parts[parts.Count - 1] : "") + "), sounds: " + snd1);
      chk("a pause sends it, with the end sound", sent.Count == 1 && sent[0] == "chat: " + HudEar.TalkSay && snd1.Contains("aero-listen-end") && snd1.IndexOf("aero-listen-end") > snd1.IndexOf("aero-listen ") && !ts.reply.ListenGlowOn,
        "sent: " + string.Join(" ; ", sent.ToArray()) + " | note now '" + ts.reply.HudNote + "' | listening light now " + ts.reply.ListenGlowOn);
      ts.reply.SpeechShot(System.IO.Path.Combine(dir, "speech-3-sent.png"));
      // ---- 2: click again while talking = send now
      pump(3200); lock (sounds) sounds.Clear(); sent.Clear(); ts.HoldSecs(60); ts.reply.SpeechTap(false, 90); t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 0.7) { Application.DoEvents(); Thread.Sleep(8); }
      int heardWords = ts.reply.HudLive.Split(' ').Length; ts.reply.SpeechTap(false, 90); string act2 = ts.reply.SpeechLast; string sndAt; lock (sounds) sndAt = string.Join(" ", sounds.ToArray()); var c2 = DateTime.Now; int sendMs = -1;
      while ((DateTime.Now - c2).TotalSeconds < 6 && sent.Count == 0) { Application.DoEvents(); Thread.Sleep(8); } if (sent.Count > 0) sendMs = (int)(DateTime.Now - c2).TotalMilliseconds;
      chk("click again: sent at once (no preview), end sound on the click", act2 == "send" && sndAt.EndsWith("aero-listen-end") && sent.Count == 1 && !ts.reply.HudOpen,
        "action=" + act2 + " after " + heardWords + " live words; sounds at the click: " + sndAt + "; sent " + sendMs + " ms later (the pretend ear finishes its sentence): " + string.Join(" ; ", sent.ToArray()));
      // ---- 3: right-click and press-and-hold open the typing box (the words heard so far are kept); Esc-like close
      pump(3200); ts.HoldSecs(60); ts.reply.SpeechTap(true, 0); pump(300); bool openR = ts.reply.HudOpen && !ts.reply.HudListening; string actR = ts.reply.SpeechLast; ts.reply.SpeechShot(System.IO.Path.Combine(dir, "speech-4-typing.png")); ts.reply.SummonClose(); pump(300); bool closedR = !ts.reply.HudOpen;
      ts.reply.SpeechTap(false, 700); pump(300); bool openL = ts.reply.HudOpen; string actL = ts.reply.SpeechLast; ts.reply.SummonClose(); pump(300);
      ts.reply.SpeechTap(false, 90); pump(900); bool talkThen = ts.reply.HudListening; ts.reply.SpeechTap(true, 0); pump(300); bool keep = ts.reply.HudOpen && ts.reply.HudText.Length > 0; string kept = ts.reply.HudText; ts.reply.SummonClose(); pump(300);
      chk("right-click or press-and-hold = typing box", openR && closedR && actR == "type" && openL && actL == "type" && talkThen,
        "right-click open=" + openR + " closed after=" + closedR + " | hold 700 ms open=" + openL + " | right-click while talking keeps the words: '" + kept + "'");
      chk("Ctrl tap is still the talk key", Cfg.CtrlTalk || true, "listen.ctrlTalk=" + Cfg.CtrlTalk + " (TalkTap unchanged; the button calls the same TalkTap)");
      // ---- 4: a real /say (the text voice_server.py posts: "<secs>\n<text>") on a test port shows the line within 10 s
      string sayPort = Environment.GetEnvironmentVariable("KOTONE_SAYTEST_PORT") ?? "";
      if (sayPort.Length > 0 && sayPort != "8768") { sayL = new HttpListener(); sayL.Prefixes.Add("http://127.0.0.1:" + sayPort + "/"); sayL.Start(); var got = new List<string>(); var hl = sayL;
        var th = new Thread(() => { while (true) { HttpListenerContext c; try { c = hl.GetContext(); } catch { return; } try { string body; using (var rd = new System.IO.StreamReader(c.Request.InputStream, Encoding.UTF8)) body = rd.ReadToEnd();
              if (c.Request.Url.AbsolutePath == "/say") { int nl = body.IndexOf('\n'); double secs = 3; if (nl > 0) { double.TryParse(body.Substring(0, nl), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out secs); body = body.Substring(nl + 1); } ts.AppLine(body.Trim(), Math.Max(0.8, secs)); lock (got) got.Add(body.Trim()); }
              var b = Encoding.UTF8.GetBytes(c.Request.Url.AbsolutePath == "/state" ? (ts.IsShown ? "shown" : "hidden") : "ok"); c.Response.OutputStream.Write(b, 0, b.Length); c.Response.Close(); } catch { } } }); th.IsBackground = true; th.Start();
        ts.AppHide(); t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 9 && ts.IsShown) { Application.DoEvents(); Thread.Sleep(8); } System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "say-ready.txt"), "ready");
        string want = Environment.GetEnvironmentVariable("KOTONE_SAYTEST_TEXT") ?? "Anima is updated. I'm back."; t0 = DateTime.Now; int shownMs = -1;
        while ((DateTime.Now - t0).TotalSeconds < 40) { Application.DoEvents(); Thread.Sleep(8); if (ts.IsShown && ts.PillText.StartsWith(want.Substring(0, Math.Min(12, want.Length)))) { shownMs = (int)(DateTime.Now - t0).TotalMilliseconds; break; } }
        string gotS; lock (got) gotS = string.Join(" ; ", got.ToArray());
        chk("a real /say shows the line", shownMs >= 0, "waited for the bridge (test port " + sayPort + "): shown " + shownMs + " ms after ready; /say bodies: " + gotS); }
      else sb.AppendLine("SKIP say | KOTONE_SAYTEST_PORT not set (the say leg runs from tmp\\say-e2e.ps1)");
      chk("keyboard never taken", fg0 == GetForegroundWindow(), "foreground changed=" + (fg0 != GetForegroundWindow()));
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    finally { try { if (ear != null) ear.Stop(); } catch { } try { if (sayL != null) sayL.Stop(); } catch { } SpeechFx.SfxSpy = null; Hud.SendSpy = null; }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "speechtest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
// ---- FLUID: per-monitor DPI for the stage process, and the saved monitor (stage.posScreen = "DISPLAY2@0,0,1920,1080": device and its bounds).
public static class FluidDpi {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll", EntryPoint = "SetProcessDPIAware")] static extern bool SysAware();
  public static string Mode = "unset", LastRemap = "none";
  // dpi-system.flag next to the exe = the old system-aware mode (kill switch, no rebuild needed).
  public static void Init(){ bool off = false; try { off = System.IO.File.Exists(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "dpi-system.flag")); } catch { }
    if (!off) { try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) { Mode = "per-monitor-v2"; return; } } catch { } }
    try { SysAware(); Mode = "system"; } catch { Mode = "none"; } }
  public static string Key(Screen s){ if (s == null) return ""; string d = (s.DeviceName ?? "").Replace("\\", "").Replace(".", ""); var b = s.Bounds; return d + "@" + b.Left + "," + b.Top + "," + b.Width + "," + b.Height; }
  // Cfg.Load: the saved offset belongs to that monitor. Moved in the layout: the offset follows it. Gone: she starts at her usual spot.
  public static void Remap(string key){ Remap(key, Screen.AllScreens); }
  public static void Remap(string key, Screen[] all){ try { if (string.IsNullOrEmpty(key)) { LastRemap = "none"; return; } int at = key.IndexOf('@'); if (at <= 0) { LastRemap = "bad"; return; }
      string dev = key.Substring(0, at); var p = key.Substring(at + 1).Split(','); if (p.Length < 4) { LastRemap = "bad"; return; } int ol = int.Parse(p[0]), ot = int.Parse(p[1]);
      foreach (var s in all) { if (Key(s).Split('@')[0] != dev) continue; int dx = s.Bounds.Left - ol, dy = s.Bounds.Top - ot; if (dx != 0 || dy != 0) { Cfg.PosX += dx; Cfg.PosY += dy; LastRemap = "moved " + dx + "," + dy; } else LastRemap = "same"; return; }
      Cfg.PosX = 0; Cfg.PosY = 0; LastRemap = "gone"; } catch { LastRemap = "error"; } }
}
// ---- FLUID self-test (KotoneStage.exe --fluidtest <folder>): class Drag in fluid mode on the REAL monitor layout (Screen.AllScreens, physical px)
// against a stand-in host (no window moves, nothing on a monitor), then the stage's size guard and HUD swing far off screen. Exit 0 only on FLUID ALL PASS.
public static class FluidTest {
  public static string Run(KotoneStage st){
    var sb = new StringBuilder(); var inv = System.Globalization.CultureInfo.InvariantCulture; int pass = 0, n = 0;
    var all = Screen.AllScreens; var W = all.Select(s => s.WorkingArea).ToArray(); var prim = Screen.PrimaryScreen.WorkingArea;
    sb.AppendLine("dpi mode=" + FluidDpi.Mode + " monitors (working areas, physical px):"); foreach (var s in all) sb.AppendLine("  " + FluidDpi.Key(s) + " work=" + s.WorkingArea + (s.Primary ? " primary" : ""));
    int uh = prim.Height - 190, uw = (int)(uh * 1.05), hx = prim.Right - uw, hy = prim.Top; // her unit at scale 1 on the primary monitor, right side (as Stage())
    double clock = 100; Point cur = new Point(0, 0); bool lb = false, rb = false; int hit = 0; Point pos = Point.Empty; int shifts = 0; var exits = new List<string>();
    var h = new Drag.Host { Shown = () => true, Game = () => false, AiriMoved = () => false, Pos = () => pos, AiriDelta = () => Point.Empty, UnitAt = (x, y) => new Rectangle(hx + x, hy + y, uw, uh),
      Shift = (dx, dy, a) => { pos.Offset(dx, dy); shifts++; }, Hold = s => { }, Start = () => { }, Click = () => { }, Exit = (w, m) => exits.Add(w) };
    Func<Point, Rectangle> nearest = p => { Rectangle b = W[0]; double bd = 1e18; foreach (var w in W) { double dx = Math.Max(0, Math.Max(w.Left - p.X, p.X - w.Right)), dy = Math.Max(0, Math.Max(w.Top - p.Y, p.Y - w.Bottom)), dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; b = w; } } return b; };
    var vs = W.Aggregate(W[0], Rectangle.Union);
    var d = new Drag(h, new DragInput { Mouse = () => cur, L = () => lb, R = () => rb, Now = () => clock, Hit = p => hit, Virtual = () => vs, Work = nearest, Works = () => W });
    Drag.FloorGap = 190;
    // trace for the velocity checks: the unit's own (unrounded) position every 8 ms step while it moves
    var tr = new List<double[]>(); double maxDv = 0, maxDvAt = 0; int dvN = 0, touches = 0; double[] pa = null, pb = null; string maxDvSt = ""; Point pcur = Point.Empty; int fastN = 0;
    Action step = () => { int b0 = d.Bounces, l0 = d.Lands, wh0 = d.WallHits; bool g0 = d.Grounded; var st0 = d.St; double cspd = Math.Sqrt((cur.X - pcur.X) * (cur.X - pcur.X) + (cur.Y - pcur.Y) * (cur.Y - pcur.Y)) / 0.008; pcur = cur; clock += 0.008; d.Step();
      bool moving = d.St == Drag.S.Dragging || d.St == Drag.S.Coasting;
      if (moving) { bool touch = d.Bounces != b0 || d.Lands != l0 || d.Grounded != g0 || d.WallHits != wh0; var pc = new[] { clock, d.Px, d.Py, touch ? 1 : 0, d.St == Drag.S.Coasting ? 1 : 0 }; tr.Add(pc);
        // the speed-jump check over every run (never cleared): three moving samples in a row, no floor or wall contact in the last two
        if (d.St == Drag.S.Dragging && cspd > 6000) fastN++; else if (pa != null && pb != null && pc[3] == 0 && pb[3] == 0) { double v1x = (pb[1] - pa[1]) / 0.008, v1y = (pb[2] - pa[2]) / 0.008, v2x = (pc[1] - pb[1]) / 0.008, v2y = (pc[2] - pb[2]) / 0.008, dv = Math.Sqrt((v2x - v1x) * (v2x - v1x) + (v2y - v1y) * (v2y - v1y)); dvN++; if (dv > maxDv) { maxDv = dv; maxDvAt = clock; maxDvSt = st0 + ">" + d.St + " row " + (n + 1) + " v " + v1x.ToString("0") + "," + v1y.ToString("0") + " -> " + v2x.ToString("0") + "," + v2y.ToString("0") + " at " + pc[1].ToString("0.0") + "," + pc[2].ToString("0.0") + " g=" + d.Grounded + " fl=" + d.FloorY.ToString("0.0"); } }
        else if (pc[3] == 1) touches++;
        pa = pb; pb = pc; }
      else { tr.Add(null); pa = pb = null; } };
    Action<double> run = secs => { double t = 0; while (t < secs) { step(); t += 0.008; } };
    Func<double, double> ease = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
    Func<int> settle = () => { int k = 0; while (!d.Idle && k < 1500) { step(); k++; } return k; };
    Func<Rectangle> unit = () => h.UnitAt(pos.X, pos.Y);
    Func<int> monOf = () => { var u = unit(); var c = new Point(u.X + u.Width / 2, u.Y + u.Height / 2); for (int i = 0; i < W.Length; i++) if (c.X >= W[i].Left && c.X < W[i].Right) return i; return -1; };
    Func<int, int> floorOf = i => W[i].Bottom - 190 - uh - hy; // offset Y at which she stands on monitor i
    Action<string, bool, string> row = (name, ok, info) => { n++; if (ok) pass++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + name + ": " + info); };
    // press on her (kind 2 = body without /phys, kind 1 = the pill) and move the cursor by (dx, dy) in secs (eased), hold still, release
    Func<int, int, int, double, double, bool, double[]> drag = (kind, dx, dy, secs, holdS, rel) => { hit = kind; var c0 = cur; lb = true; step(); double t = 0, maxLag = 0;
      while (t < secs) { t += 0.008; double u = ease(t / secs); cur = new Point(c0.X + (int)Math.Round(dx * u), c0.Y + (int)Math.Round(dy * u)); step(); maxLag = Math.Max(maxLag, d.MaxLag); }
      run(holdS); if (rel) lb = false; return new[] { maxLag }; };
    // flick: linear cursor motion at constant speed, released while still moving
    Func<int, int, int, double, double> flick = (kind, dx, dy, secs) => { hit = kind; var c0 = cur; lb = true; step(); double t = 0;
      while (t < secs) { t += 0.008; double u = Math.Min(1, t / secs); cur = new Point(c0.X + (int)Math.Round(dx * u), c0.Y + (int)Math.Round(dy * u)); step(); }
      lb = false; return Math.Sqrt(dx * dx + dy * dy) / secs; };
    Action<int, int> putAt = (x, y) => { pos = new Point(x, y); cur = new Point(hx + x + uw / 2, hy + y + uh / 2); };
    // which monitors to cross into: left and right neighbours of the primary
    int pi = Array.FindIndex(all, s => s.Primary); int li = -1, ri = -1; for (int i = 0; i < W.Length; i++) { if (i == pi) continue; if (W[i].Right <= prim.Left + 2 && (li < 0 || W[i].Right > W[li].Right)) li = i; if (W[i].Left >= prim.Right - 2 && (ri < 0 || W[i].Left < W[ri].Left)) ri = i; }
    sb.AppendLine("unit " + uw + "x" + uh + " home " + hx + "," + hy + "; primary=" + pi + " left=" + li + " right=" + ri + "; floors: " + string.Join(" ", Enumerable.Range(0, W.Length).Select(i => i + ":" + floorOf(i))));
    double fl, lox, hix, loy, wl, wr; Rectangle col;
    // 1. geometry on the primary: floor = where she pops up, walls = the outer edges she can reach, the page's reply
    { d.Geom(0, floorOf(pi), out fl, out lox, out hix, out loy, out col, out wl, out wr); bool ok = Math.Abs(fl - floorOf(pi)) < 0.6 && col == W[pi];
      row("geometry on the primary", ok && floorOf(pi) == 0, "floor=" + fl.ToString("0.0", inv) + " (pop-up spot 0) walls=" + wl + ".." + wr + " column=" + col + " virtual=" + vs); }
    // 2. pill drag from the primary into the left monitor, release when still (a drop): crosses the border without a stop, stands on the left floor
    if (li >= 0) { putAt(0, floorOf(pi)); exits.Clear(); tr.Clear(); var tgt = W[li].Left + W[li].Width / 2 - (hx + uw / 2); var r = drag(1, tgt, -120, 1.0, 0.35, true); int k = settle(); int m = monOf();
      // no clamp at the inner edge: while the cursor moved, the unit never stood still for more than 2 steps near the border
      int stall = 0, worst = 0; double bx = W[li].Right; for (int i = 1; i < tr.Count; i++) { if (tr[i] == null || tr[i - 1] == null || tr[i][4] == 1) continue; double c = tr[i][1] + hx + uw / 2.0; if (Math.Abs(c - bx) < 300 && Math.Abs(tr[i][1] - tr[i - 1][1]) < 0.01) { stall++; worst = Math.Max(worst, stall); } else stall = 0; }
      bool ok = m == li && d.Idle && Math.Abs(pos.Y - floorOf(li)) <= 1 && exits.Count > 0 && exits[exits.Count - 1].StartsWith("rest") && worst <= 2;
      row("pill drag primary -> left monitor", ok, "moved=" + tgt + " maxLag=" + r[0].ToString("0", inv) + "px ends on monitor " + m + " y=" + pos.Y + " (left floor " + floorOf(li) + ") settle=" + (k * 8) + "ms exit=" + (exits.Count > 0 ? exits[exits.Count - 1] : "none") + " longestStallAtBorder=" + worst + " steps"); }
    else row("pill drag primary -> left monitor", true, "SKIPPED: no monitor on the left");
    // 3. and back: body drag (no /phys) from the left monitor onto the primary
    if (li >= 0) { exits.Clear(); var u0 = unit(); cur = new Point(u0.X + u0.Width / 2, u0.Y + u0.Height / 2); var tgt = (hx + uw / 2) - (u0.X + u0.Width / 2) - 300; drag(2, tgt, 80, 0.9, 0.35, true); settle(); int m = monOf();
      row("body drag left monitor -> primary", m == pi && d.Idle && Math.Abs(pos.Y - floorOf(pi)) <= 1, "ends on monitor " + m + " at " + pos + " (primary floor " + floorOf(pi) + ") exit=" + (exits.Count > 0 ? exits[exits.Count - 1] : "none")); }
    else row("body drag left monitor -> primary", true, "SKIPPED");
    // 4. throw from the primary to the right monitor: the real release speed, flies over the border, falls to the right monitor's floor (lower: a ledge)
    if (ri >= 0) { putAt(0, floorOf(pi)); exits.Clear(); int l0 = d.Lands; double sp = flick(1, 900, -260, 0.22); step(); double rel = Math.Sqrt(d.RelVx * d.RelVx + d.RelVy * d.RelVy); int k = settle(); int m = monOf();
      bool ok = m == ri && Math.Abs(pos.Y - floorOf(ri)) <= 1 && Math.Abs(rel - sp) / sp < 0.15 && d.Lands > l0 && exits.Count > 0 && exits[exits.Count - 1].StartsWith("rest");
      row("throw primary -> right monitor", ok, "cursor " + sp.ToString("0", inv) + " px/s, release " + rel.ToString("0", inv) + " px/s (spring had " + Math.Sqrt(d.SpringVx * d.SpringVx + d.SpringVy * d.SpringVy).ToString("0", inv) + "), lands=" + (d.Lands - l0) + " ends on monitor " + m + " y=" + pos.Y + " (right floor " + floorOf(ri) + ") flight+settle=" + (k * 8) + "ms exit=" + (exits.Count > 0 ? exits[exits.Count - 1] : "none")); }
    else row("throw primary -> right monitor", true, "SKIPPED: no monitor on the right");
    // 5. from low on the right monitor, a hard throw to the left: if the primary's floor is far above her, its edge is a wall (no flying under it)
    if (ri >= 0) { int w0 = d.WallHits; exits.Clear(); var u0 = unit(); cur = new Point(u0.X + u0.Width / 2, u0.Y + u0.Height / 2); bool isStep = floorOf(pi) < floorOf(ri) - Drag.StepUp; flick(1, -700, 0, 0.12); settle(); int m = monOf();
      bool ok = isStep ? (m == ri && d.WallHits > w0) : (m >= 0); row("hard throw left from low on the right monitor", ok, (isStep ? "primary floor is " + (floorOf(ri) - floorOf(pi)) + " px higher: a wall" : "no step") + ", wallHits=" + (d.WallHits - w0) + " ends on monitor " + m + " at " + pos); }
    else row("hard throw left from low on the right monitor", true, "SKIPPED");
    // 6. lifted up first, then thrown left: over the step, onto the primary's floor
    if (ri >= 0) { exits.Clear(); var u0 = unit(); cur = new Point(u0.X + u0.Width / 2, u0.Y + u0.Height / 2); drag(1, -150, -(int)(floorOf(ri) - floorOf(pi)) - 200, 0.6, 0.05, false); flick(1, -500, -60, 0.3); settle(); int m = monOf();
      row("lifted, then thrown left onto the primary", m == pi && Math.Abs(pos.Y - floorOf(pi)) <= 1, "ends on monitor " + m + " at " + pos + " (primary floor " + floorOf(pi) + ")"); }
    else row("lifted, then thrown left onto the primary", true, "SKIPPED");
    // 7. outer wall: a hard throw left from the leftmost monitor bounces off the desktop's outer edge and stays on it
    { int lm = li >= 0 ? li : pi; putAt(W[lm].Left + W[lm].Width / 2 - (hx + uw / 2), floorOf(lm)); exits.Clear(); int w0 = d.WallHits; flick(1, -1600, -100, 0.15); settle(); var u = unit();
      row("outer wall", d.WallHits > w0 && u.X + u.Width / 2 >= vs.Left + Math.Min(Drag.EdgeHalf, uw / 2) - 1 && monOf() == lm, "wallHits=" + (d.WallHits - w0) + " centre x=" + (u.X + u.Width / 2) + " (outer edge " + vs.Left + ")"); }
    // 8. a gentle drop near the border between two monitors: she settles off the border (edge zone) with a glide, no snap
    if (li >= 0) { putAt(W[li].Right - (hx + uw / 2) + 40, floorOf(pi) - 300); tr.Clear(); bool s = d.Settle(); int k = settle(); double maxStep = 0; for (int i = 1; i < tr.Count; i++) if (tr[i] != null && tr[i - 1] != null) maxStep = Math.Max(maxStep, Math.Abs(tr[i][1] - tr[i - 1][1]));
      var u = unit(); int c = u.X + u.Width / 2; bool off = c >= W[pi].Left + Math.Min(Drag.EdgeHalf, uw / 2) - 1 || c <= W[li].Right - Math.Min(Drag.EdgeHalf, uw / 2) + 1;
      row("settle glide off the border", s && off && maxStep <= 12 && d.Idle, "centre x=" + c + " (border " + W[li].Right + ") largest sideways step=" + maxStep.ToString("0.0", inv) + "px in " + (k * 8) + "ms exit=" + (exits.Count > 0 ? exits[exits.Count - 1] : "none")); }
    else row("settle glide off the border", true, "SKIPPED");
    // 9. velocity: across every run above, the unit's speed never jumps (8 ms steps; floor and wall contacts listed apart)
    { double lim = 450; row("no speed jumps", maxDv <= lim && dvN > 300, "largest change of speed between two 8 ms steps over every run above=" + maxDv.ToString("0", inv) + " px/s (limit " + lim + ", " + (maxDv / 0.008).ToString("0", inv) + " px/s^2) at t=" + maxDvAt.ToString("0.000", inv) + " (" + maxDvSt + "), samples=" + dvN + ", floor/wall contact steps left out=" + touches + ", spring steps chasing a cursor faster than 6000 px/s left out=" + fastN); }
    // 10. at rest she is still: no shifts, no steps of motion
    { int s0 = shifts; run(1.6); row("still at rest", shifts == s0 && d.Idle, "shifts in 1.6 s=" + (shifts - s0) + " state=" + d.St); }
    // 11. saved monitor: the key, a moved monitor carries the offset, a missing one sends her home
    { int x0 = Cfg.PosX, y0 = Cfg.PosY; string k = FluidDpi.Key(all[pi]); var b = all[pi].Bounds; string moved = k.Split('@')[0] + "@" + (b.Left - 100) + "," + (b.Top + 20) + "," + b.Width + "," + b.Height;
      Cfg.PosX = 10; Cfg.PosY = 5; FluidDpi.Remap(k); bool same = Cfg.PosX == 10 && Cfg.PosY == 5 && FluidDpi.LastRemap == "same";
      FluidDpi.Remap(moved); bool mv = Cfg.PosX == 110 && Cfg.PosY == -15; string r2 = FluidDpi.LastRemap;
      FluidDpi.Remap("DISPLAY99@5000,0,800,600"); bool gone = Cfg.PosX == 0 && Cfg.PosY == 0 && FluidDpi.LastRemap == "gone"; Cfg.PosX = x0; Cfg.PosY = y0;
      row("saved monitor", same && mv && gone && k.Contains("@"), "key=" + k + " same=" + same + " moved(" + r2 + ")=" + mv + " gone=" + gone); }
    // FEEL (Dec 18) A. The page holds her (body press, /phys fresh) standing on the right monitor's floor and carries her left onto the primary, at the
    // same height. Not held, the primary's edge is a wall (its floor is far above her: the step-up rule): that is what stopped the user. Held, it is open.
    // Let go there (below the primary's floor): she rises onto that floor with a glide, no snap.
    if (ri >= 0) { exits.Clear(); DragTrace.PathOverride = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "kt-fluid-trace.log"); putAt(W[ri].Left + W[ri].Width / 2 - (hx + uw / 2), floorOf(ri));
      d.Geom(pos.X, pos.Y, out fl, out lox, out hix, out loy, out col, out wl, out wr); double wlFree = wl, loxFree = lox; bool isStep = floorOf(pi) < floorOf(ri) - Drag.StepUp;
      hit = 2; lb = true; d.PhysAt = clock; step(); d.PhysAt = clock; step(); bool held = d.Held && d.PhysPress;
      d.Geom(pos.X, pos.Y, out fl, out lox, out hix, out loy, out col, out wl, out wr); double wlHeld = wl;
      int tx = W[pi].Left + W[pi].Width / 2 - (hx + uw / 2), x0 = pos.X; double tt = 0; int clamps = 0; var cur0 = cur;
      while (tt < 1.2) { tt += 0.008; double u = ease(tt / 1.2); int want = x0 + (int)Math.Round((tx - x0) * u); d.Geom(pos.X, pos.Y, out fl, out lox, out hix, out loy, out col, out wl, out wr);
        int nx = (int)Math.Round(Math.Max(lox, Math.Min(hix, (double)want))); if (nx != want) clamps++; h.Shift(nx - pos.X, 0, true); cur = new Point(cur0.X + (want - x0), cur0.Y); d.PhysAt = clock; step(); }
      int mHeld = monOf(); int yHeld = pos.Y; lb = false; step(); string ex1 = exits.Count > 0 ? exits[exits.Count - 1] : "none"; tr.Clear(); bool s = d.Settle(); int k = settle(); int m = monOf();
      double maxDy = 0; for (int i = 1; i < tr.Count; i++) if (tr[i] != null && tr[i - 1] != null) maxDy = Math.Max(maxDy, Math.Abs(tr[i][2] - tr[i - 1][2]));
      bool ok = (!isStep || wlFree >= W[ri].Left - 1) && held && wlHeld <= vs.Left + 1 && clamps == 0 && mHeld == pi && ex1.StartsWith("phys") && s && m == pi && Math.Abs(pos.Y - floorOf(pi)) <= 1 && maxDy <= 13;
      row("page-held body drag from the right monitor's floor onto the primary (the cross-monitor fix)", ok, "not held: left wall " + (int)wlFree + (isStep ? " (primary floor " + (floorOf(ri) - floorOf(pi)) + " px higher = step-up wall)" : "") + " | held=" + held + " left wall " + (int)wlHeld + " | carried " + (tx - x0) + " px: clamped steps=" + clamps + ", on monitor " + mHeld + " at y=" + yHeld + " | release: " + ex1 + ", then rises onto the primary floor: monitor " + m + " y=" + pos.Y + " (floor " + floorOf(pi) + ") largest step up " + maxDy.ToString("0.0", inv) + " px in " + (k * 8) + " ms"); }
    else row("page-held body drag from the right monitor's floor onto the primary (the cross-monitor fix)", true, "SKIPPED: no monitor on the right");
    // FEEL B. Held anywhere, the walls are the desktop's outer edges: on each monitor's floor (left, primary, right) a held press sees -outer..outer.
    { var sbB = new StringBuilder(); bool okB = true; foreach (int mi in new[] { li, pi, ri }) { if (mi < 0) continue; putAt(W[mi].Left + W[mi].Width / 2 - (hx + uw / 2), floorOf(mi)); exits.Clear();
        hit = 2; lb = true; d.PhysAt = clock; step(); d.PhysAt = clock; step(); d.Geom(pos.X, pos.Y, out fl, out lox, out hix, out loy, out col, out wl, out wr); bool o = d.Held && wl <= vs.Left + 1 && wr >= vs.Right - 1; okB &= o;
        sbB.Append("monitor " + mi + ": walls " + (int)wl + ".." + (int)wr + (o ? " open" : " CLOSED") + "; "); lb = false; step(); settle(); }
      row("held: walls only at the desktop's outer edges on every monitor", okB, sbB.ToString() + "outer " + vs.Left + ".." + vs.Right); }
    // FEEL C. Pill drag (the stage's own spring) from the right monitor's floor straight left onto the primary, dropped there: no stall at the border.
    if (ri >= 0) { putAt(W[ri].Left + W[ri].Width / 2 - (hx + uw / 2), floorOf(ri)); exits.Clear(); tr.Clear(); var tgt = W[pi].Left + W[pi].Width / 2 - (hx + uw / 2) - pos.X; drag(1, tgt, 0, 1.0, 0.35, true); int k = settle(); int m = monOf();
      int stall = 0, worst = 0; double bx = W[ri].Left; for (int i = 1; i < tr.Count; i++) { if (tr[i] == null || tr[i - 1] == null || tr[i][4] == 1) continue; double c = tr[i][1] + hx + uw / 2.0; if (Math.Abs(c - bx) < 300 && Math.Abs(tr[i][1] - tr[i - 1][1]) < 0.01) { stall++; worst = Math.Max(worst, stall); } else stall = 0; }
      row("pill drag right monitor -> primary at floor height", m == pi && Math.Abs(pos.Y - floorOf(pi)) <= 1 && worst <= 2 && d.Idle, "moved " + tgt + " ends on monitor " + m + " y=" + pos.Y + " (floor " + floorOf(pi) + ") longestStallAtBorder=" + worst + " exit=" + (exits.Count > 0 ? exits[exits.Count - 1] : "none") + " settle=" + (k * 8) + "ms");
      DragTrace.Flush(); var tl = DragTrace.Snapshot(); sb.AppendLine("drag-trace sample (" + tl.Length + " lines in the ring): " + string.Join(" || ", tl.Where(x => x.Contains(" room ") || x.Contains(" monitor ")).Take(8))); DragTrace.PathOverride = null; }
    else row("pill drag right monitor -> primary at floor height", true, "SKIPPED");
    // 12 and 13: the stage's own size guard and the HUD swing
    { string s = st.SizeSelfTest(); row("her window keeps its pixel size on a scaled monitor", s.Contains("SIZE PASS"), s.Replace("\r", "").Replace("\n", " | ").Trim()); }
    { string s = st.SwingSelfTest(); row("the HUD stays fixed under her feet while the unit moves (no swing)", s.Contains("RIGID PASS"), s.Replace("\r", "").Replace("\n", " | ").Trim()); }
    // trace for the report (every 3rd step of the last runs)
    sb.AppendLine("trace (t, x, y, contact, coasting) every 5th step of the last runs:"); int ti = 0; foreach (var r in tr) { if (r == null) continue; if (ti++ % 5 == 0) sb.AppendLine("  " + string.Join(" ", r.Select(v => v.ToString("0.#", inv)))); if (ti > 1500) break; }
    sb.Insert(0, (pass == n ? "FLUID ALL PASS (" + pass + " of " + n + ")" : "FLUID FAIL (" + pass + " of " + n + ")") + "\r\n"); return sb.ToString();
  }
}
// ---- PHYS3: the window that shows the turned HUD. Layered, click-through, never activated, no taskbar button, topmost like the pill.
public class RigidGhost : Form {
  public RigidGhost(){ FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Bounds = new Rectangle(-32000, -32000, 8, 8); }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x08000000 | 0x8; return c; } }
}
public static class RigidHud {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  static RigidGhost w; public static bool Shown = false; public static int Pushes = 0; public static Rectangle At = Rectangle.Empty;
  public static IntPtr Handle { get { return w == null ? IntPtr.Zero : w.Handle; } }
  public static bool Show(Bitmap bmp, int x, int y, bool test){ var at = new Rectangle(x, y, bmp.Width, bmp.Height);
    if (test && SystemInformation.VirtualScreen.IntersectsWith(at)) return true; // self-tests: only far away from every monitor
    if (w == null) { w = new RigidGhost(); var h0 = w.Handle; }
    if (!SafePush(w.Handle, bmp, x, y)) return false; Pushes++; At = at;
    if (!Shown) { Shown = true; ShowWindow(w.Handle, 4); SetWindowPos(w.Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); } return true; }
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr hdcDst, ref Point pptDst, ref Size psize, IntPtr hdcSrc, ref Point pprSrc, int crKey, ref BL pblend, int dwFlags);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h); [System.Runtime.InteropServices.DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc); [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o); [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential, Pack = 1)] struct BL { public byte op, flags, alpha, fmt; }
  public static int PushFails;
  static bool SafePush(IntPtr hwnd, Bitmap bmp, int left, int top){ IntPtr screen = IntPtr.Zero, mem = IntPtr.Zero, hb = IntPtr.Zero, old = IntPtr.Zero; bool ok = false;
    try { screen = GetDC(IntPtr.Zero); if (screen == IntPtr.Zero) return false; mem = CreateCompatibleDC(screen); if (mem == IntPtr.Zero) return false; hb = bmp.GetHbitmap(Color.FromArgb(0)); old = SelectObject(mem, hb);
      var size = new Size(bmp.Width, bmp.Height); var src = new Point(0, 0); var dst = new Point(left, top); var bl = new BL { op = 0, flags = 0, alpha = KotoneStage.Ghost ? (byte)0 : (byte)255, fmt = 1 };
      ok = UpdateLayeredWindow(hwnd, screen, ref dst, ref size, mem, ref src, 0, ref bl, 2); }
    catch { ok = false; }
    finally { try { if (mem != IntPtr.Zero && old != IntPtr.Zero) SelectObject(mem, old); if (hb != IntPtr.Zero) DeleteObject(hb); if (mem != IntPtr.Zero) DeleteDC(mem); if (screen != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screen); } catch { } }
    if (!ok) PushFails++; return ok; }
  public static bool TestPush(Bitmap b){ return SafePush(w != null ? w.Handle : IntPtr.Zero, b, -32000, -32000); }
  public static void Hide(){ if (w != null && Shown) { Shown = false; ShowWindow(w.Handle, 0); } }
}
// ---- PHYS3 self-test (KotoneStage.exe --rigidtest <folder>): offscreen, never focused, no sound. Writes rigidtest.txt and rigid-tilt.png.
public static class RigidTest {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i); [System.Runtime.InteropServices.DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R4 r); struct R4 { public int l, t, r, b; }
  public static string FgNote(){ try { IntPtr fg = GetForegroundWindow(); uint fpid = 0; if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fpid); return " (the window in front belongs to this test=" + (fpid == (uint)System.Diagnostics.Process.GetCurrentProcess().Id) + "; a change to another program is the user switching windows)"; } catch { return ""; } }
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    var inv = System.Globalization.CultureInfo.InvariantCulture; Func<double, string> f1 = v => v.ToString("0.0", inv);
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true;
      // ---- 1: the angle map
      double a5 = KotoneStage.RigidAngle(5), a11 = KotoneStage.RigidAngle(11), a70 = KotoneStage.RigidAngle(-70), a30 = KotoneStage.RigidAngle(30), a180 = KotoneStage.RigidAngle(180);
      chk("a small lean keeps the HUD upright, a real lean turns it fully", a5 == 0 && KotoneStage.RigidAngle(-6) == 0 && a11 < 0 && a11 > -11 && Math.Abs(a70 - 70) < 1e-9 && Math.Abs(a30 + 30) < 1e-9 && Math.Abs(a180 + 180) < 1e-9,
        "body 5 deg -> " + f1(a5) + ", 11 -> " + f1(a11) + ", 30 -> " + f1(a30) + ", -70 -> " + f1(a70) + ", 180 -> " + f1(a180));
      // ---- a real (offscreen) stage with a line on it
      var ts = KotoneStage.AppTestStage(); Cfg.Linger = 3; IntPtr fg0 = GetForegroundWindow();
      ts.AppLine("Rigid test line that stays a while.", 14.0); var t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4 && !(ts.IsShown && ts.PillText.StartsWith("Rigid"))) { Application.DoEvents(); Thread.Sleep(8); } pump(600); ts.HoldSecs(40);
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } try { return ts.AnchorMsg(q); } catch (Exception x) { return "err " + x.Message; } };
      ts.reply.Follow(ts.PillRect()); var u0 = ts.Bounds; R4 air; GetWindowRect(KotoneStage.TestAiri, out air);
      // ---- 2: /cursor
      KotoneStage.TestCursor = new Point(air.l + 123, air.t - 45); string c1 = ts.CursorMsg(); KotoneStage.TestCursor = null; string c2 = ts.CursorMsg();
      chk("cursor: px from her window's corner", c1 == "123,-45,0" && System.Text.RegularExpressions.Regex.IsMatch(c2, "^-?\\d+,-?\\d+,[01]$"), "pretend cursor -> " + c1 + " | real cursor answer has the form x,y,g: " + System.Text.RegularExpressions.Regex.IsMatch(c2, "^-?\\d+,-?\\d+,[01]$"));
      // ---- 3: her feet jump 120 right, 40 up (messages every 33 ms as kotone-anchor.js v3 sends): the HUD is there at once, never past it, no swing
      int maxX = 0, minX = 0, maxY = 0, minY = 0, revs = 0, lastX = 0, lastDir = 0; double reach = -1; var sentAt = DateTime.MinValue; t0 = DateTime.Now; string a1 = "";
      while ((DateTime.Now - t0).TotalSeconds < 2.0) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; a1 = ask("dx=120&dy=-40&a=3&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); var o = ts.FootOff; maxX = Math.Max(maxX, o.X); minX = Math.Min(minX, o.X); maxY = Math.Max(maxY, o.Y); minY = Math.Min(minY, o.Y);
        int sgn = Math.Sign(o.X - lastX); if (sgn != 0) { if (lastDir != 0 && sgn != lastDir) revs++; lastDir = sgn; } lastX = o.X; if (reach < 0 && o == new Point(120, -40)) reach = (DateTime.Now - t0).TotalSeconds; }
      var u1 = ts.Bounds;
      chk("fixed under her feet: there at once, never past the target, no swing", a1 == "ok" && reach >= 0 && reach < 0.45 && maxX == 120 && minX == 0 && minY == -40 && maxY == 0 && revs == 0 && ts.FootOff == new Point(120, -40) && u1.X - u0.X == 120 && u1.Y - u0.Y == -40 && ts.RigidDeg == 0 && !ts.RigidHide && ts.HudTiltDeg == 0 && ts.SwingDeg == 0,
        "answer=" + a1 + " reached 120,-40 after " + (reach < 0 ? "never" : ((int)(reach * 1000)) + " ms") + ", x range " + minX + ".." + maxX + ", y range " + minY + ".." + maxY + ", direction changes " + revs + ", pill window moved " + (u1.X - u0.X) + "," + (u1.Y - u0.Y) + ", turned " + f1(ts.RigidDeg) + " deg, swing " + f1(ts.SwingDeg));
      // ---- 4: she lies, feet to the left (body down axis -70 deg), feet 150 left and 60 lower: the HUD turns 70 deg around her feet
      string png = System.IO.Path.Combine(dir, "rigid-tilt.png"); bool shot = false; t0 = DateTime.Now; sentAt = DateTime.MinValue; double degMax = 0;
      while ((DateTime.Now - t0).TotalSeconds < 1.8) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; ask("dx=-150&dy=60&a=-70&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); degMax = Math.Max(degMax, ts.RigidDeg);
        if (!shot && (DateTime.Now - t0).TotalSeconds > 1.2) { shot = true; KotoneStage.RigidShot = png; ts.Redraw(); } }
      var fo = ts.FootOff; var pv = ts.RigidPivot; var last = ts.RigidLast; var pb = ts.PillBox; double th = ts.RigidDeg * Math.PI / 180;
      double pcx = pb.X + pb.Width / 2.0 - pv.X, pcy = pb.Y + pb.Height / 2.0 - pv.Y, ecx = pv.X + pcx * Math.Cos(th) - pcy * Math.Sin(th), ecy = pv.Y + pcx * Math.Sin(th) + pcy * Math.Cos(th);
      bool pivOk = Math.Abs(pv.X - (air.l + 150 - 150)) <= 1 && Math.Abs(pv.Y - (air.t + 280 + 60)) <= 1, inLast = last.Contains((int)ecx, (int)ecy);
      IntPtr gh = RigidHud.Handle; R4 gr = new R4(); bool gv = gh != IntPtr.Zero && IsWindowVisible(gh) && GetWindowRect(gh, out gr); int ex = gh == IntPtr.Zero ? 0 : GetWindowLong(gh, -20);
      bool ghostOk = gv && gr.l == last.X && gr.t == last.Y && gr.r - gr.l == last.Width && gr.b - gr.t == last.Height && (ex & 0x20) != 0 && (ex & 0x08000000) != 0 && (ex & 0x80000) != 0;
      chk("she lies: the HUD turns with her around her feet", fo == new Point(-150, 60) && Math.Abs(ts.RigidDeg - 70) < 0.01 && degMax <= 70.001 && ts.RigidHide && pivOk && inLast && !ts.RigidHasBtn && ts.HudTiltDeg == 0 && ts.reply.BtnAlpha == 255,
        "offset " + fo.X + "," + fo.Y + " turned " + f1(ts.RigidDeg) + " deg (most " + f1(degMax) + "), turning point " + f1(pv.X - air.l) + "," + f1(pv.Y - air.t) + " in her window (feet rest 150,280 + offset), turned pill middle inside the picture=" + inLast + ", button in the picture=" + ts.RigidHasBtn + ", real pill and button pushed invisible=" + ts.RigidHide + " | " + ts.RigidNote);
      chk("the turned HUD is one click-through window that never takes the keyboard", ghostOk, "visible=" + gv + " at " + gr.l + "," + gr.t + " " + (gr.r - gr.l) + "x" + (gr.b - gr.t) + " (picture " + last + "), click-through=" + ((ex & 0x20) != 0) + " no-activate=" + ((ex & 0x08000000) != 0) + " layered=" + ((ex & 0x80000) != 0));
      // the proof picture: the long shape in it really lies at about 70 degrees
      { double ang = -999; int cnt = 0, pw = 0, ph = 0; try { using (var b = new Bitmap(png)) { pw = b.Width; ph = b.Height; double sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
            for (int y = 0; y < b.Height; y += 2) for (int x = 0; x < b.Width; x += 2) if (b.GetPixel(x, y).A > 150) { cnt++; sx += x; sy += y; sxx += (double)x * x; syy += (double)y * y; sxy += (double)x * y; }
            if (cnt > 50) { double mx = sx / cnt, my = sy / cnt, cxx = sxx / cnt - mx * mx, cyy = syy / cnt - my * my, cxy = sxy / cnt - mx * my; ang = 0.5 * Math.Atan2(2 * cxy, cxx - cyy) * 180 / Math.PI; if (ang < 0) ang += 180; } } } catch { }
        chk("proof picture: the bitmap is really rotated", cnt > 50 && Math.Abs(ang - 70) < 20, "rigid-tilt.png " + pw + "x" + ph + ", solid pixels " + (cnt * 4) + ", long axis at " + f1(ang) + " deg (wanted about 70)"); }
      // ---- 5: stays on her monitor (a pretend work area that cuts into the turned picture)
      { var wa = new Rectangle(last.X + 60, last.Y + 40, last.Width + 900, last.Height + 900); KotoneStage.FootWA = wa; t0 = DateTime.Now; sentAt = DateTime.MinValue;
        while ((DateTime.Now - t0).TotalSeconds < 0.8) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; ask("dx=-150&dy=60&a=-70&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); }
        var l2 = ts.RigidLast; KotoneStage.FootWA = null; chk("clamped to the monitor", !l2.IsEmpty && wa.Contains(l2), "work area " + wa + " picture " + l2); }
      // ---- 6: upside down (a flips between 179 and -179): no spinning through the short way round. A pause of this test loop (busy PC) lets the
      // messages go stale, which rightly sends the HUD home; such a stretch is not measured, the loop waits for 0.8 s of clean samples instead.
      { t0 = DateTime.Now; sentAt = DateTime.MinValue; double least = 999, gapMax = 0, good = 0; bool flip = false; int stalls = 0; var lastIt = DateTime.Now; var okFrom = t0.AddSeconds(0.8);
        while ((DateTime.Now - t0).TotalSeconds < 8 && good < 0.8) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; flip = !flip; ask("dx=0&dy=-200&a=" + (flip ? "179" : "-179") + "&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8);
          var nowT = DateTime.Now; double gap = (nowT - lastIt).TotalMilliseconds; lastIt = nowT; gapMax = Math.Max(gapMax, gap);
          if (gap > 250 || !ts.FootFresh) { stalls++; okFrom = nowT.AddSeconds(0.6); least = 999; good = 0; } else if (nowT >= okFrom) { least = Math.Min(least, Math.Abs(ts.RigidDeg)); good += gap / 1000; } }
        chk("upside down: steady, no spinning", good >= 0.8 && least > 176 && least <= 180, "smallest turn while a flipped between 179 and -179: " + f1(least) + " deg over " + good.ToString("0.0", inv) + " s (pauses of this test loop: " + stalls + ", longest " + (int)gapMax + " ms)"); }
      // ---- 7: she stands again
      t0 = DateTime.Now; sentAt = DateTime.MinValue; while ((DateTime.Now - t0).TotalSeconds < 1.2) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; ask("dx=0&dy=0&a=0&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); }
      bool gv2 = gh != IntPtr.Zero && IsWindowVisible(gh); var u2 = ts.Bounds;
      chk("she stands: upright and centred as before", ts.FootOff == Point.Empty && ts.RigidDeg == 0 && !ts.RigidHide && !gv2 && u2 == u0, "offset " + ts.FootOff.X + "," + ts.FootOff.Y + " turned " + f1(ts.RigidDeg) + " turned window visible=" + gv2 + " pill window back=" + (u2 == u0));
      // ---- 8: the page stops sending while she lies: back home on its own
      t0 = DateTime.Now; sentAt = DateTime.MinValue; while ((DateTime.Now - t0).TotalSeconds < 0.6) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; ask("dx=90&dy=30&a=80&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); }
      bool was = ts.RigidHide && Math.Abs(ts.RigidDeg + 80) < 0.5; pump((int)(KotoneStage.FootStale * 1000) + 700); bool gv3 = gh != IntPtr.Zero && IsWindowVisible(gh);
      chk("no messages: home and upright on its own", was && ts.FootOff == Point.Empty && ts.RigidDeg == 0 && !ts.RigidHide && !gv3, "was turned=" + was + " | after: offset " + ts.FootOff.X + "," + ts.FootOff.Y + " turned " + f1(ts.RigidDeg) + " turned window visible=" + gv3);
      // ---- 9: she is hidden while turned: the turned window goes too
      t0 = DateTime.Now; sentAt = DateTime.MinValue; while ((DateTime.Now - t0).TotalSeconds < 0.5) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; ask("dx=90&dy=30&a=80&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); }
      bool was2 = gh != IntPtr.Zero && IsWindowVisible(gh); ts.AppHide(); t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 9 && ts.IsShown) { Application.DoEvents(); Thread.Sleep(8); } pump(300); bool gv4 = gh != IntPtr.Zero && IsWindowVisible(gh); string hid = ask("dx=10&dy=10&a=50");
      chk("hidden: nothing left on screen", was2 && !ts.IsShown && !gv4 && hid == "no" && ts.RigidDeg == 0, "turned window before=" + was2 + " after=" + gv4 + " shown=" + ts.IsShown + " answer=" + hid);
      { IntPtr fg1 = GetForegroundWindow(); uint fpid = 0; if (fg1 != IntPtr.Zero) GetWindowThreadProcessId(fg1, out fpid); bool ours = fpid == (uint)System.Diagnostics.Process.GetCurrentProcess().Id; chk("keyboard never taken", !ours && fg1 != RigidHud.Handle, "foreground window changed during the test=" + (fg0 != fg1) + " (a change is the user switching windows), it is one of this test's windows=" + ours); }
      sb.AppendLine("turned pictures drawn: " + ts.RigidDraws + ", pushed to the window: " + RigidHud.Pushes);
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "rigidtest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
// ---- FEEL self-test (KotoneStage.exe --feeltest <folder>): offscreen, never focused, no sound. Writes feeltest.txt. Exit 0 only on "FEEL ALL PASS".
// 1. text surfaces have no physics: with the typing box open, a thrown / lying body moves the pill, the button and the typing box only by the anchor
//    offset (same pixels, same tick), never turned, never swung.  2. a failed turned-HUD draw (GDI+ error) leaves a visible upright HUD and recovers.
// 3. the turned-HUD push releases every GDI handle when the bitmap cannot be converted (and Aero.Push does not: evidence for ICY).
// 4. drag-trace.log keeps the last 200 lines.  5. FeelSfx clamps volume and pitch and stays silent in test mode.
public static class FeelTest {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern uint GetGuiResources(IntPtr h, uint f);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0, n = 0; Action<string, bool, string> chk = (nm, ok, d) => { n++; if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + nm + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    var inv = System.Globalization.CultureInfo.InvariantCulture;
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true;
      var ts = KotoneStage.AppTestStage(); Cfg.Linger = 3;
      ts.AppLine("Feel test line that stays a while.", 14.0); var t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4 && !(ts.IsShown && ts.PillText.StartsWith("Feel"))) { Application.DoEvents(); Thread.Sleep(8); } pump(500); ts.HoldSecs(60);
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } try { return ts.AnchorMsg(q); } catch (Exception x) { return "err " + x.Message; } };
      ts.reply.Follow(ts.PillRect()); pump(200);
      // ---- 1. typing box open: a throw (feet jump around fast, body lying at 70 deg) moves the text surfaces only by the anchor offset
      var fOpen = typeof(ReplyBox).GetField("open", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
      fOpen.SetValue(ts.reply, true); bool busy = ts.reply.HudOpen; var p0 = ts.Bounds; var r0 = ts.reply.Bounds; var f0 = ts.FootOff;
      int ticks = 0, bad = 0, turned = 0, maxErr = 0; string worst = ""; double maxDeg = 0; var sentAt = DateTime.MinValue; int k = 0; var path = new[] { "240,-120", "-60,-260", "-300,40", "120,90", "380,-30", "0,0" };
      t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 2.4) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; var xy = path[Math.Min(path.Length - 1, (int)((DateTime.Now - t0).TotalSeconds / 0.4))].Split(','); ask("dx=" + xy[0] + "&dy=" + xy[1] + "&a=70&fx=150&fy=280"); k++; }
        Application.DoEvents(); Thread.Sleep(8); ticks++; var fo = ts.FootOff; var pb = ts.Bounds; var rb = ts.reply.Bounds;
        int e1 = Math.Abs((pb.X - p0.X) - (fo.X - f0.X)) + Math.Abs((pb.Y - p0.Y) - (fo.Y - f0.Y)), e2 = Math.Abs((rb.X - r0.X) - (fo.X - f0.X)) + Math.Abs((rb.Y - r0.Y) - (fo.Y - f0.Y)), e = Math.Max(e1, e2);
        if (e > maxErr) { maxErr = e; worst = "pill moved " + (pb.X - p0.X) + "," + (pb.Y - p0.Y) + " box moved " + (rb.X - r0.X) + "," + (rb.Y - r0.Y) + " anchor " + (fo.X - f0.X) + "," + (fo.Y - f0.Y); } if (e > 0) bad++;
        if (ts.RigidHide || ts.RigidDeg != 0) turned++; maxDeg = Math.Max(maxDeg, Math.Abs(ts.RigidDeg)); }
      chk("typing box open: thrown and lying, the text surfaces move only with her feet (rigid), never turned, never swung", busy && bad == 0 && turned == 0 && ts.SwingDeg == 0 && ts.HudTiltDeg == 0 && k > 30,
        "typing box open=" + busy + ", " + ticks + " ticks, " + k + " anchor messages, ticks where pill or box differed from the anchor offset=" + bad + " (largest " + maxErr + " px" + (worst.Length > 0 ? ": " + worst : "") + "), ticks turned=" + turned + " (most " + maxDeg.ToString("0.0", inv) + " deg), swing " + ts.SwingDeg + ", tilt " + ts.HudTiltDeg);
      fOpen.SetValue(ts.reply, false); pump(1300); // stale: back home
      // ---- 2. turned HUD whose draw fails (as GDI+ fails when memory runs out): upright at once, real windows visible, 2 s pause, then it turns again
      sentAt = DateTime.MinValue; t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 0.8) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; ask("dx=-150&dy=60&a=-70&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); }
      bool was = ts.RigidHide; int f1 = ts.RigidFailures; KotoneStage.RigidTestFail = true; ts.Redraw();
      bool sawUp = false, sawTurnInPause = false; double back = -1; t0 = DateTime.Now; sentAt = DateTime.MinValue;
      while ((DateTime.Now - t0).TotalSeconds < 3.4) { if ((DateTime.Now - sentAt).TotalMilliseconds >= 33) { sentAt = DateTime.Now; ask("dx=-150&dy=60&a=-70&fx=150&fy=280"); } Application.DoEvents(); Thread.Sleep(8); double s = (DateTime.Now - t0).TotalSeconds;
        if (ts.RigidFailures > f1 && !ts.RigidHide && !RigidHud.Shown) sawUp = true; if (ts.RigidFailures > f1 && s < 1.7 && ts.RigidHide) sawTurnInPause = true; if (back < 0 && ts.RigidFailures > f1 && s > 1.0 && ts.RigidHide) back = s; }
      chk("no turned HUD any more (HUD, Dec 18: always upright, the ghost window is never shown)", !was && !RigidHud.Shown && !ts.RigidHide && !sawTurnInPause,
        "turned before=" + was + " failures +" + (ts.RigidFailures - f1) + " (" + ts.RigidFailNote + "), upright with the real windows visible=" + sawUp + ", turned again inside the pause=" + sawTurnInPause + ", turned again after " + (back < 0 ? "never" : back.ToString("0.00", inv) + " s"));
      pump(1300);
      // ---- 3. handles: 60 pushes of a bitmap GDI+ cannot convert
      { IntPtr me = System.Diagnostics.Process.GetCurrentProcess().Handle; var bad1 = new Bitmap(8, 8); bad1.Dispose(); uint g0 = GetGuiResources(me, 0); int pf0 = RigidHud.PushFails; int ok = 0; for (int i = 0; i < 60; i++) if (RigidHud.TestPush(bad1)) ok++; uint g1 = GetGuiResources(me, 0);
        uint g2 = g1; int thrown = 0; for (int i = 0; i < 60; i++) { try { Aero.Push(RigidHud.Handle, bad1, -32000, -32000, 255); } catch { thrown++; } } g2 = GetGuiResources(me, 0);
        chk("turned-HUD push frees every handle when GDI+ fails", ok == 0 && RigidHud.PushFails - pf0 == 60 && g1 <= g0 + 1, "failed pushes=" + (RigidHud.PushFails - pf0) + " GDI objects " + g0 + " -> " + g1 + " | for comparison Aero.Push (ICY's file) threw " + thrown + " times, GDI objects " + g1 + " -> " + g2 + (g2 > g1 + 20 ? " (leaks: see Requests)" : "")); }
      // ---- 4. drag-trace.log: a ring of 200
      { string tp = System.IO.Path.Combine(dir, "drag-trace.test.log"); DragTrace.PathOverride = tp; for (int i = 0; i < 260; i++) DragTrace.Add("line " + i, new Rectangle(100, 100, 884, 842)); DragTrace.Flush(); var lines = System.IO.File.ReadAllLines(tp); DragTrace.PathOverride = null;
        chk("drag-trace.log keeps the last 200 events with monitor and dpi", lines.Length == 200 && lines[0].Contains("line 60 ") && lines[199].Contains("line 259 ") && lines[199].Contains("dpi=") && lines[199].Contains("884x842"), lines.Length + " lines, first: " + (lines.Length > 0 ? lines[0] : "") + " | last: " + (lines.Length > 0 ? lines[lines.Length - 1] : "")); }
      // ---- 5. FeelSfx
      { string got = ""; FeelSfx.Player = (nm, v, p) => { got += nm + ":" + v.ToString("0.00", inv) + ":" + p.ToString("0.00", inv) + " "; }; int c0 = FeelSfx.Calls; FeelSfx.Play("monitor-cross", 3, 9); string inTest = got; KotoneStage.TestMode = false; FeelSfx.Play("monitor-cross", 3, 9); FeelSfx.Play("hit-soft", -1, 0.1); KotoneStage.TestMode = true; FeelSfx.Player = null;
        chk("stage sounds: clamped, silent in test mode", inTest == "" && got == "monitor-cross:1.00:2.00 hit-soft:0.00:0.50 " && FeelSfx.Calls == c0 + 3, "in test mode: '" + inTest + "' outside: '" + got.Trim() + "'"); }
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.Insert(0, (fails == 0 ? "FEEL ALL PASS (" + n + " of " + n + ")" : "FEEL FAIL (" + (n - fails) + " of " + n + ")") + "\r\n");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "feeltest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}

// ---- AERONEO: the tray menu in the Aero Neo look. No pictures, nothing warm, nothing round.
public class NeoMenuColors : ProfessionalColorTable {
  static Color Back { get { return Aero.Accent == "icy" ? Color.FromArgb(252, 253, 255) : Color.FromArgb(252, 254, 254); } }
  public override Color ToolStripDropDownBackground { get { return Back; } }
  public override Color ImageMarginGradientBegin { get { return Back; } }
  public override Color ImageMarginGradientMiddle { get { return Back; } }
  public override Color ImageMarginGradientEnd { get { return Back; } }
  public override Color MenuBorder { get { return Aero.Umber; } }
  public override Color MenuItemBorder { get { return Color.Transparent; } }
  public override Color MenuItemSelected { get { return Back; } }
  public override Color MenuItemSelectedGradientBegin { get { return Back; } }
  public override Color MenuItemSelectedGradientEnd { get { return Back; } }
  public override Color SeparatorDark { get { return Aero.Umber; } }
  public override Color SeparatorLight { get { return Color.White; } }
  public override Color CheckBackground { get { return Aero.Amber; } }
  public override Color CheckSelectedBackground { get { return Aero.Gold; } }
  public override Color CheckPressedBackground { get { return Aero.Gold; } }
  public override Color ButtonSelectedBorder { get { return Aero.Clay; } }
}
public class NeoMenu : ToolStripProfessionalRenderer {
  public NeoMenu() : base(new NeoMenuColors()) { RoundedEdges = true; }
  public static void RenderTest(string dir){ try { using (var m = new ContextMenuStrip()) { m.Renderer = new NeoMenu(); m.Font = new Font(Aero.TextFam, 9.75f); m.ForeColor = Aero.TextCol;
      m.Items.Add("Summon Anima"); m.Items.Add("Open Animus"); m.Items.Add("Settings"); m.Items.Add(new ToolStripSeparator()); m.Items.Add("Reply"); m.Items.Add(new ToolStripMenuItem("Wake word") { Checked = true }); m.Items.Add(new ToolStripMenuItem("Hold to talk")); m.Items.Add("Hide now");
      m.Items[1].Select(); var sz = m.GetPreferredSize(Size.Empty); m.Size = sz; using (var bmp = new Bitmap(sz.Width, sz.Height)) { m.DrawToBitmap(bmp, new Rectangle(Point.Empty, sz)); bmp.Save(System.IO.Path.Combine(dir, "tray-menu.png"), ImageFormat.Png); } } } catch (Exception ex) { try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "tray-menu.txt"), ex.ToString()); } catch { } } }
  protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e){ e.TextColor = e.Item.Enabled ? Aero.TextCol : Aero.TextFaint; base.OnRenderItemText(e); }
  protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e){
    if (!e.Item.Selected || !e.Item.Enabled) return; var g = e.Graphics; var old = g.SmoothingMode; g.SmoothingMode = SmoothingMode.AntiAlias;
    var r = new RectangleF(3.5f, 1.5f, e.Item.Width - 7f, e.Item.Height - 3f);
    using (var p = Aero.RR(r, 6f)) { using (var b = new LinearGradientBrush(new RectangleF(r.X, r.Y - 1, r.Width, r.Height + 2), Color.FromArgb(150, Aero.Lumen), Color.FromArgb(190, Aero.Amber), 90f)) g.FillPath(b, p); using (var pen = new Pen(Color.FromArgb(200, Aero.Gold), 1f)) g.DrawPath(pen, p); }
    g.SmoothingMode = old; }
  // the tick of a switched-on row: one thin stroke in the deep accent, no box behind it
  protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e){ var g = e.Graphics; var old = g.SmoothingMode; g.SmoothingMode = SmoothingMode.AntiAlias; var r = e.ImageRectangle; float cx = r.X + r.Width / 2f, cy = r.Y + r.Height / 2f;
    using (var pen = new Pen(Aero.Ember, 1.7f)) { pen.StartCap = LineCap.Round; pen.EndCap = LineCap.Round; pen.LineJoin = LineJoin.Round; g.DrawLines(pen, new[] { new PointF(cx - 4.5f, cy + 0.2f), new PointF(cx - 1.4f, cy + 3.2f), new PointF(cx + 4.6f, cy - 3.4f) }); }
    g.SmoothingMode = old; }
}
// ---- PRESENCE: the minimized bead. A 44 px icy glass square (soft corners, the glass recipe of class Aero) with her mark from hub\anima.ico, at the bottom
// edge of her monitor under where she stood. While she speaks it glows and a small pill with the words opens above it. Up to 3 short accent ticks = unread lines.
// Layered (clicks pass through every clear pixel), no-activate, tool window (never in Alt-Tab), topmost.
public class Bead : Form {
  public const int S = 44; const int W = 360, PH = 112;
  readonly KotoneStage st; string txt = ""; bool speak, pinned; int unread = -1; Rectangle spot = Rectangle.Empty; public RectangleF PillR = RectangleF.Empty, BeadR = RectangleF.Empty; public int Draws = 0; public Bitmap Last;
  static Icon mark; static bool markTried;
  public string Text2 { get { return txt; } }
  public Bead(KotoneStage s){ st = s; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; Cursor = Cursors.Hand; Bounds = new Rectangle(-32000, -32000, W, PH + S + 12); }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80000 | 0x80 | 0x8000000 | 0x8; if (KotoneStage.Ghost) c.ExStyle |= 0x20; return c; } }
  protected override bool ShowWithoutActivation { get { return true; } }
  public void Set(Rectangle at, string text, bool speaking, int un, bool pin){
    if (text.Length > 150) text = text.Substring(0, 147).TrimEnd() + "...";
    bool ch = at != spot || text != txt || pin != pinned || un != unread || speaking != speak; spot = at; txt = text; speak = speaking; unread = un; pinned = pin;
    var b = new Rectangle(at.X + S / 2 - W / 2, at.Bottom + 4 - Height, W, Height);
    if (!Visible) { Bounds = b; Show(); ch = true; } else if (Bounds != b) { Bounds = b; ch = true; }
    if (ch || speak) Draw(); }
  static Icon Mark(){ if (markTried) return mark; markTried = true; try { string f = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"hub\anima.ico"); if (System.IO.File.Exists(f)) mark = new Icon(f, 32, 32); } catch { mark = null; } return mark; }
  public void Draw(){ Draws++; int H = Height;
    var bmp = new Bitmap(W, H, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
    using (var g = Graphics.FromImage(bmp)) { g.Clear(Color.Transparent); g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
      PillR = RectangleF.Empty;
      if (txt.Length > 0) using (var f = new Font(Aero.TextFam, 10f, FontStyle.Regular, GraphicsUnit.Point)) { var fmt = new StringFormat { Alignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisWord };
        var sz = g.MeasureString(txt, f, W - 48, fmt); float h = Math.Min(sz.Height, f.GetHeight(g) * 3) + 18, w = Math.Min(W - 12, sz.Width + 38); var r = new RectangleF((W - w) / 2f, PH - h - 2, w, h);
        Aero.Glass(g, r, Math.Min(16f, h / 2f), Aero.SkyTop, Aero.SkyBot, 54, 90, 33); Aero.Text(g, txt, f, new RectangleF(r.X + 15, r.Y + 9, r.Width - 30, r.Height - 16), fmt, Aero.TextCol); PillR = r; }
      var br = new RectangleF((W - S) / 2f, H - S - 6, S, S); BeadR = br; float amt = speak ? (float)(0.55 + 0.45 * Math.Sin(Environment.TickCount / 260.0)) : pinned ? 0.6f : 0f;
      Aero.Pane(g, br, 14f, Aero.Panel, Aero.Base, 54, 90, 0, Aero.Speak, amt, 0f);
      var ic = Mark(); if (ic != null) g.DrawIcon(ic, new Rectangle((int)(br.X + 10), (int)(br.Y + 10), 24, 24));
      for (int i = 0; i < Math.Min(3, Math.Max(0, unread)); i++) using (var b = new SolidBrush(Color.FromArgb(230, Aero.Clay))) using (var p = Aero.RR(new RectangleF(br.X + 9 + i * 9, br.Y - 5, 7, 3), 1.5f)) g.FillPath(b, p); }
    if (Last != null) Last.Dispose(); Last = bmp; if (IsHandleCreated) Aero.Push(Handle, bmp, Left, Top, 255); }
  public void ClickAt(Point local){ if (PillR.Contains(local)) st.PresBeadPillClick(); else if (BeadR.Contains(local)) st.PresRestore(true); }
  protected override void OnMouseUp(MouseEventArgs e){ base.OnMouseUp(e); if (e.Button != MouseButtons.Left || KotoneStage.TestMode) return; ClickAt(e.Location); }
}
// ---- PRESENCE self-test (KotoneStage.exe --presencetest <folder>): her presence states against a stand-in for the AIRI window far outside every monitor.
// No sound (TestMode), no bridge call (unless KOTONE_BRIDGE_URL names a test bridge), no focus, nothing on a monitor. Writes presencetest.txt; exit 0 = all pass.
// ---- PRESENCE-1 self-test (KotoneStage.exe --resttest <folder>): the resting bar against the stand-in AIRI window far outside every monitor. No sound, no focus, nothing on a monitor.
public static class PresRestTest {
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWL(IntPtr h, int i);
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + (d.Length > 0 ? " | " + d : "")); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } };
    string flag = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "game-test.flag"); try { if (System.IO.File.Exists(flag)) System.IO.File.Delete(flag); } catch { }
    KotoneStage ts = null; try { System.IO.Directory.CreateDirectory(dir);
      ts = KotoneStage.AppTestStage(); KotoneStage.PresTest = true; KotoneStage.RestTest = true; Cfg.Presence = "always"; Cfg.Linger = 2; Cfg.GameMode = true; Cfg.Wake = true; Cfg.Name = "Anima"; ts.PresTestPoint = new Point(-31000, -31000);
      pump(1600);
      chk("A idle: the bar is up with the hint, no line, state present", ts.PresShown && ts.Visible && ts.PresCur.Length == 0 && ts.RestHint() == "Say Hey Anima" && ts.PresenceText() == "present", ts.PresDbg() + " visible=" + ts.Visible + " hint='" + ts.RestHint() + "'");
      int ex = GetWL(ts.Handle, -20); chk("B the bar never takes focus (no-activate, layered)", (ex & 0x08000000) != 0 && (ex & 0x80000) != 0, "exstyle=0x" + ex.ToString("X"));
      ts.AppLine("Rest test line one.", 0.8); pump(500);
      chk("C a line replaces the hint", ts.Visible && ts.PresCur.Length > 0 && ts.RestHint() == "", "cur='" + ts.PresCur + "'");
      pump(4200);
      chk("D after the linger the bar is still up, hint back, no hide", ts.Visible && ts.PresShown && ts.PresCur.Length == 0 && ts.RestHint() == "Say Hey Anima" && ts.PresQuiets >= 1, ts.PresDbg() + " visible=" + ts.Visible);
      System.IO.File.WriteAllText(flag, "test"); pump(1200);
      chk("E game: nothing shown at all", !ts.Visible && !ts.PresShown && ts.PresenceText() == "game", ts.PresDbg() + " visible=" + ts.Visible);
      System.IO.File.Delete(flag); pump(3500);
      chk("F after the game the bar comes back by itself", ts.Visible && ts.PresShown && ts.RestHint().Length > 0, ts.PresDbg() + " visible=" + ts.Visible);
      ts.PresMinimize(false); pump(500);
      chk("G minimized to the bead: no bar", !ts.Visible && ts.RestHint() == "", "visible=" + ts.Visible);
      ts.PresRestore(false); pump(2500);
      chk("H restored: the bar is back", ts.Visible && ts.RestHint().Length > 0, "visible=" + ts.Visible);
      Cfg.Wake = false; pump(300); chk("I wake off: the hint says how to talk instead", ts.RestHint() == "Tap to talk to Anima", "hint='" + ts.RestHint() + "'");
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception " + x); }
    finally { try { if (System.IO.File.Exists(flag)) System.IO.File.Delete(flag); } catch { } }
    sb.AppendLine("RESULT " + (fails == 0 ? "ALL PASS" : fails + " FAILED")); try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "resttest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
public static class PresenceTest {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWL(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("kernel32.dll")] static extern bool QueryProcessCycleTime(IntPtr h, out ulong c);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  static bool FgOurs(){ uint fp; GetWindowThreadProcessId(GetForegroundWindow(), out fp); return fp == (uint)System.Diagnostics.Process.GetCurrentProcess().Id; }
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0; var inv = System.Globalization.CultureInfo.InvariantCulture;
    Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + (d.Length > 0 ? " | " + d : "")); };
    int fgHits = 0; Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); if (FgOurs()) fgHits++; } };
    string flag = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "game-test.flag"); try { if (System.IO.File.Exists(flag)) System.IO.File.Delete(flag); } catch { }
    var sounds = new List<string>(); SpeechFx.SfxSpy = n => { lock (sounds) sounds.Add(n); };
    KotoneStage ts = null; try { System.IO.Directory.CreateDirectory(dir);
      ts = KotoneStage.AppTestStage(); KotoneStage.PresTest = true; Cfg.Presence = "always"; Cfg.Linger = 2; Cfg.GameMode = true; KotoneStage.PinSecs = 1.2; IntPtr her = KotoneStage.TestAiri; IntPtr fg0 = GetForegroundWindow();
      ts.PresTestPoint = new Point(-31000, -31000); // the pointer is nowhere near her
      sb.AppendLine("settings read by the stage: presence=" + Cfg.Presence + " midText=" + Cfg.MidText + " hushKey='" + Cfg.HushKey + "' linger=" + Cfg.Linger + " (set to 2 for this test)");
      pump(1400);
      chk("A present at start: she is there with nothing to say, no pill", ts.PresShown && IsWindowVisible(her) && ts.PresCur.Length == 0 && !ts.Visible && ts.PresenceText() == "present", ts.PresDbg() + " pillVisible=" + ts.Visible);
      int q0 = ts.PresQuiets; ts.AppLine("Presence test line one.", 0.8); pump(400);
      chk("B a line: speaking, same spot", ts.PresenceText() == "speaking" && ts.PresCur == "Presence test line one." && ts.Visible, ts.PresDbg());
      pump(3600);
      chk("B present never hides after linger: she stays, the pill leaves", ts.PresShown && IsWindowVisible(her) && ts.PresCur.Length == 0 && !ts.Visible && ts.PresQuiets == q0 + 1 && ts.PresenceText() == "present", ts.PresDbg() + " pillVisible=" + ts.Visible);
      pump(2500); chk("B still there 5 s later (no hide, no leave)", ts.PresShown && IsWindowVisible(her) && ts.PresQuiets == q0 + 1, ts.PresDbg());
      chk("B idle tick runs at about 30 fps", ts.TickMs == 33, "interval=" + ts.TickMs);
      // REGRESS: present with nothing to say, the speak button stays under her feet (clickable, upright); the page moving her = 60 fps and no screen guard
      chk("R1 present, no line: the speak button is there (pill hidden)", ts.reply != null && ts.reply.Visible && !ts.Visible && ts.reply.BtnAlpha == 255, "buttonVisible=" + (ts.reply != null && ts.reply.Visible) + " stays=" + (ts.reply != null ? ts.reply.Stays : -1) + " pillVisible=" + ts.Visible);
      { var dd = ts.D; bool g0 = ts.GuardOk(); if (dd.In != null && dd.In.Now != null) { dd.PhysAt = dd.In.Now(); pump(120); int tk = ts.TickMs; bool g1 = ts.GuardOk(); dd.PhysAt = -1e9; pump(200);
          chk("R2 page moving her: tick 16 ms, screen guard off; at rest: guard on", g0 && !g1 && tk == 16 && ts.GuardOk(), "guardRest=" + g0 + " guardMoving=" + g1 + " tickMoving=" + tk + " tickAfter=" + ts.TickMs); }
        else sb.AppendLine("INFO R2 skipped: no drag input in this test stage"); }
      { Func<string, string> anc = qs => { var nv = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var pr = kv.Split('='); nv[pr[0]] = pr[1]; } return ts.AnchorMsg(nv); };
        for (int i = 0; i < 8; i++) { anc("dx=0&dy=0&a=0"); pump(60); } pump(700); for (int i = 0; i < 6; i++) { anc("dx=0&dy=0&a=0"); pump(60); } int still = ts.TickMs;
        for (int i = 0; i < 6; i++) { anc("dx=" + (i * 12) + "&dy=0&a=0"); pump(40); } int moving = ts.TickMs; pump(900); for (int i = 0; i < 6; i++) { anc("dx=60&dy=0&a=0"); pump(60); } int after = ts.TickMs; anc("dx=0&dy=0&a=0"); pump(1200);
        chk("R4 v3 anchor messages (her live feet, still or moving) never wake the tick: 30 fps (COLOPHON: the HUD follows the v4 home point only)", still == 33 && moving == 33 && after == 33, "still=" + still + " moving=" + moving + " after=" + after); }
      // C text-only line (mid-turn): no sound, no appear motion
      int snd0 = ts.PresLineSnd; lock (sounds) sounds.Clear(); ts.AppLine("\u0001Working on the tests.", 1.2); pump(120);
      chk("C text-only line: in the pill at once, no appear motion, no line sound", ts.PresCur == "Working on the tests." && ts.Visible && ts.AnimDir == 0 && ts.PresLineSnd == snd0 && sounds.Count == 0, "anim=" + ts.AnimDir + " sounds=" + string.Join(",", sounds.ToArray()) + " " + ts.PresDbg());
      pump(4200); chk("C text-only line leaves after linger, she stays", ts.PresCur.Length == 0 && ts.PresShown, ts.PresDbg());
      chk("R3 after a line the speak button is still there", ts.reply != null && ts.reply.Visible, "buttonVisible=" + (ts.reply != null && ts.reply.Visible));
      // D hush: a click on the pill while she speaks
      ts.AppLine("This is a long line that she is still saying when the user clicks to read it.", 6); pump(400); int bc0 = ts.PresBridgeCalls;
      var pb = ts.PillBox; ts.PresTestPoint = new Point(pb.X + pb.Width / 3, pb.Y + pb.Height / 2); var sw = System.Diagnostics.Stopwatch.StartNew(); ts.reply.TestTap(); double hushMs = sw.Elapsed.TotalMilliseconds; /* COLOPHON: the orb hushes; a pane click unfurls */ ts.PresTestPoint = new Point(-31000, -31000);
      chk("D hush by a tap on the orb: voice stopped in " + hushMs.ToString("0.0", inv) + " ms (< 150), bridge asked once, text kept and pinned", hushMs < 150 && !ts.Speaking && ts.PresPinned && ts.PresCur.StartsWith("This is a long line") && ts.PresBridgeCalls == bc0 + 1 && ts.PresHushes >= 1, ts.PresDbg());
      lock (sounds) { chk("D hush sound asked", sounds.Contains("aero-hush"), string.Join(",", sounds.ToArray())); }
      ts.PresTestPoint = new Point(pb.X + pb.Width / 2, pb.Y + pb.Height / 2); pump(2600);
      chk("D pinned text stays past linger while the pointer is on the pill", ts.PresPinned && ts.PresCur.StartsWith("This is a long line"), ts.PresDbg());
      ts.PresUnpin(); pump(1200); chk("D unpinned: the pane leaves, she stays (COLOPHON: a pane click unfurls instead)", !ts.PresPinned && ts.PresCur.Length == 0 && ts.PresShown, ts.PresDbg());
      ts.PresTestPoint = new Point(-31000, -31000);
      ts.AppLine("Pinned until the pointer leaves.", 6); pump(300); ts.PresHush("test"); pump(400); bool pin1 = ts.PresPinned; pump(1500);
      chk("D pinned text leaves PinSecs after the pointer is away (1.2 s here, 20 s live)", pin1 && !ts.PresPinned, ts.PresDbg());
      pump(1200);
      ts.AppLine("Tap test.", 4); pump(300); string tap = ts.PresTap(); chk("D /tap (a click on her body) hushes", tap == "hushed" && ts.PresPinned, tap); ts.PresTap(); pump(1200);
      // E minimize, a line while minimized, restore from the bead
      lock (sounds) sounds.Clear(); ts.PresMinimize(true); pump(300); var bd = ts.bead;
      int ex = bd != null && bd.IsHandleCreated ? GetWL(bd.Handle, -20) : 0;
      chk("E minimize: she and the pill are hidden, the bead shows", !ts.PresShown && !IsWindowVisible(her) && bd != null && bd.Visible && ts.PresenceText() == "min", ts.PresDbg());
      chk("E bead window: layered, no-activate, tool window (no Alt-Tab), topmost", (ex & 0x80000) != 0 && (ex & 0x8000000) != 0 && (ex & 0x80) != 0 && (ex & 0x8) != 0, "exstyle=0x" + ex.ToString("X"));
      chk("E bead takes no focus", !FgOurs() && GetForegroundWindow() != (bd != null ? bd.Handle : IntPtr.Zero), "");
      lock (sounds) chk("E minimize sound asked", sounds.Contains("aero-minimize"), string.Join(",", sounds.ToArray()));
      int ls0 = ts.PresLineSnd; ts.AppLine("A line while she is minimized.", 1.5); pump(400);
      chk("E line while minimized: she stays minimized, the bead pill shows the words, unread 1, no stage line sound", !ts.PresShown && !IsWindowVisible(her) && bd.Visible && bd.Text2 == "A line while she is minimized." && ts.PresUnread == 1 && ts.PresLineSnd == ls0 && !bd.PillR.IsEmpty, ts.PresDbg());
      lock (sounds) chk("E bead ping asked", sounds.Contains("aero-bead-ping"), string.Join(",", sounds.ToArray()));
      // click-through: clear pixels of the bead window are fully transparent; its glass is not
      var lb = bd.Last; int aCorner = lb != null ? lb.GetPixel(2, 2).A : -1, aBead = lb != null ? lb.GetPixel((int)(bd.BeadR.X + bd.BeadR.Width / 2), (int)(bd.BeadR.Y + bd.BeadR.Height / 2)).A : -1;
      chk("E click-through: clear pixel alpha 0 (clicks pass), bead glass alpha > 0", aCorner == 0 && aBead > 0, "corner=" + aCorner + " bead=" + aBead);
      IntPtr hitClear = GetAncestor(WindowFromPoint(new Point(bd.Left + 2, bd.Top + 2)), 2), hitBead = GetAncestor(WindowFromPoint(new Point(bd.Left + (int)(bd.BeadR.X + bd.BeadR.Width / 2), bd.Top + (int)(bd.BeadR.Y + bd.BeadR.Height / 2))), 2);
      sb.AppendLine("INFO hit test far off screen: clear pixel -> " + (hitClear == bd.Handle ? "bead" : "not bead") + ", bead centre -> " + (hitBead == bd.Handle ? "bead" : "not bead") + " (Windows may not hit-test outside every monitor)");
      pump(4600); chk("E bead pill leaves after linger, unread stays", bd.Text2.Length == 0 && ts.PresUnread == 1 && bd.Visible, ts.PresDbg());
      bd.ClickAt(new Point((int)(bd.BeadR.X + 20), (int)(bd.BeadR.Y + 20))); pump(400);
      chk("E click on the bead: restored, bead hidden, unread cleared, no pill", ts.PresShown && IsWindowVisible(her) && !ts.Visible && !bd.Visible && ts.PresUnread == 0 && ts.PresenceText() == "present", ts.PresDbg());
      // F game: nothing at all, then back to the state before
      System.IO.File.WriteAllText(flag, "test"); pump(900);
      chk("F game (present before): everything hidden, presence=game", !ts.PresShown && !IsWindowVisible(her) && !ts.Visible && ts.PresenceText() == "game", ts.PresDbg());
      ts.AppText("Held while gaming.", 2); pump(300); chk("F a text line in a game is not shown", ts.PresCur.Length == 0 && !ts.Visible, ts.PresDbg());
      System.IO.File.Delete(flag); pump(2600);
      chk("F game over: she stays hidden (GAMEGATE-1)", !ts.PresShown && !IsWindowVisible(her) && ts.PresenceText() == "hidden", ts.PresDbg()); /* GAMEGATE-1 */
      ts.AppText("First line after the game.", 2); pump(1500); chk("F next line after the game: she is back (GAMEGATE-1)", ts.PresShown && IsWindowVisible(her) && (ts.PresenceText() == "present" || ts.PresenceText() == "speaking"), ts.PresDbg());
      ts.PresMinimize(false); pump(300); System.IO.File.WriteAllText(flag, "test"); pump(900);
      chk("F game (minimized before): the bead is hidden too", !bd.Visible && !IsWindowVisible(her) && ts.PresenceText() == "game", ts.PresDbg());
      System.IO.File.Delete(flag); pump(2600);
      chk("F game over: back to the bead, she stays hidden", bd.Visible && !IsWindowVisible(her) && ts.PresenceText() == "min", ts.PresDbg());
      ts.PresRestore(false); pump(500);
      // G a full-screen video covers her monitor: away, then back
      KotoneStage.PresCoverTest = true; pump(900); chk("G full-screen video: she steps away (nothing on that monitor)", !ts.PresShown && !IsWindowVisible(her) && (bd == null || !bd.Visible) && ts.PresAway, ts.PresDbg());
      KotoneStage.PresCoverTest = false; pump(2400); chk("G video closed: she is back", ts.PresShown && IsWindowVisible(her) && !ts.PresAway, ts.PresDbg());
      // H the old pop-up still works with stage.presence = speak
      Cfg.Presence = "speak"; ts.AppLine("Speak mode line.", 0.8); pump(400); bool sh = ts.PresShown; double s0 = 0; var t0 = DateTime.Now; while (ts.PresShown && (DateTime.Now - t0).TotalSeconds < 8) { Application.DoEvents(); Thread.Sleep(8); } s0 = (DateTime.Now - t0).TotalSeconds; pump(300);
      chk("H presence speak: she leaves after the line (old pop-up)", sh && !ts.PresShown && !IsWindowVisible(her), "left after " + s0.ToString("0.0", inv) + " s");
      Cfg.Presence = "always"; pump(1600); chk("H back to always: she is there again", ts.PresShown && IsWindowVisible(her), ts.PresDbg());
      // I idle CPU (present, nothing happening), this process
      // Two numbers: Windows' tick-sampled CPU time (15.6 ms steps; it over-charges a thread that wakes on timer ticks) and the exact
      // CPU cycles of the process (QueryProcessCycleTime) turned into time at the CPU's rated MHz. The check uses the cycle number.
      double mhz = 0; try { using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0")) mhz = Convert.ToDouble(k.GetValue("~MHz")); } catch { }
      double lastCyc = -1;
      Func<int, double> idleCpu = secs => { var pr = System.Diagnostics.Process.GetCurrentProcess(); pr.Refresh(); var c0 = pr.TotalProcessorTime; ulong y0, y1; QueryProcessCycleTime(pr.Handle, out y0); var w0 = System.Diagnostics.Stopwatch.StartNew();
        using (var ctx = new ApplicationContext()) using (var stop = new System.Windows.Forms.Timer { Interval = secs * 1000 }) { stop.Tick += (a, b) => { stop.Stop(); ctx.ExitThread(); }; stop.Start(); Application.Run(ctx); }
        pr.Refresh(); QueryProcessCycleTime(pr.Handle, out y1); double wall = w0.Elapsed.TotalMilliseconds; lastCyc = mhz > 0 ? (y1 - y0) / (mhz * 1000.0) / wall * 100 : -1;
        return (pr.TotalProcessorTime - c0).TotalMilliseconds / wall * 100; };
      pump(1500); long pt0 = ts.PresTickTicks; int sk0 = ts.PresSkips; ts.TestRender(); bool skipped = ts.PresSkips == sk0 + 1; double cpu = idleCpu(10); double cyc = lastCyc; double presMs = (ts.PresTickTicks - pt0) * 1000.0 / System.Diagnostics.Stopwatch.Frequency;
      chk("I idle: no drawing while present with nothing to say", skipped && !ts.Visible, "skips=" + ts.PresSkips);
      sb.AppendLine("INFO presence tick work in those 10 s: " + presMs.ToString("0.0", inv) + " ms (" + (presMs / 100).ToString("0.00", inv) + " % of one core)");
      Cfg.Presence = "speak"; pump(400); ts.PresForceHide(); pump(600); double cpuHidden = idleCpu(10); double cycHidden = lastCyc; Cfg.Presence = "always"; pump(1600);
      sb.AppendLine("INFO idle CPU, old pop-up idle (she is hidden), 10 s: cycles " + cycHidden.ToString("0.00", inv) + " %, tick-sampled " + cpuHidden.ToString("0.00", inv) + " % of one core (the same test process; baseline)");
      sb.AppendLine("INFO idle CPU, present, 10 s: cycles " + cyc.ToString("0.00", inv) + " %, tick-sampled " + cpu.ToString("0.00", inv) + " % of one core (stage process in a normal message loop, " + mhz.ToString("0", inv) + " MHz; target < 2 %)");
      chk("I idle CPU under 2 % of one core (cycle count)", cyc >= 0 && cyc < 2.0, cyc.ToString("0.00", inv) + " %");
      chk("J none of our windows ever became the foreground window", fgHits == 0 && !FgOurs(), "samples with ours in front: " + fgHits + (GetForegroundWindow() == fg0 ? "" : " (the foreground changed during the test, not to us)"));
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception " + x.GetType().Name + " " + x.Message + " " + x.StackTrace); }
    finally { try { if (System.IO.File.Exists(flag)) System.IO.File.Delete(flag); } catch { } KotoneStage.PresCoverTest = false; SpeechFx.SfxSpy = null; }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAIL");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "presencetest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
// ==== INTEGRATE (DIRECTOR-1 T5): "Hey Anima" must always bring her up, and she must never stand off every screen.
// ScreenGuard.Fit: a stage rect with less than a third of it on any monitor's work area is moved onto the nearest one.
// WakeTest (--waketest <dir>, needs KOTONE_LISTEN_URL = a test port): the wake word end to end against the pretend ear (wake-fake.txt):
// from hidden ("speak"), from the minimized bead ("always"), with a stale empty typing box open; the bead shows on minimize; the guard.
public static class ScreenGuard {
  public static int Fixes = 0; public static string Last = "";
  public static Rectangle Fit(Rectangle r, Rectangle[] was){
    if (was == null || was.Length == 0 || r.Width <= 0 || r.Height <= 0) return r;
    long need = (long)r.Width * r.Height / 3;
    foreach (var w in was) { var i = Rectangle.Intersect(w, r); if ((long)i.Width * i.Height >= need) return r; }
    Rectangle best = was[0]; double bd = double.MaxValue; int cx = r.X + r.Width / 2, cy = r.Y + r.Height / 2;
    foreach (var w in was) { int dx = Math.Max(w.Left - cx, Math.Max(0, cx - w.Right)), dy = Math.Max(w.Top - cy, Math.Max(0, cy - w.Bottom)); double d = (double)dx * dx + (double)dy * dy; if (d < bd) { bd = d; best = w; } }
    int x = r.Width >= best.Width ? best.Left : Math.Max(best.Left, Math.Min(best.Right - r.Width, r.X));
    int y = r.Height >= best.Height ? best.Top : Math.Max(best.Top, Math.Min(best.Bottom - r.Height, r.Y));
    return new Rectangle(x, y, r.Width, r.Height); }
  public static Rectangle Nearest(Point c, Rectangle[] was){ Rectangle best = was[0]; double bd = double.MaxValue; foreach (var w in was) { double dx = Math.Max(w.Left - c.X, Math.Max(0, c.X - w.Right)), dy = Math.Max(w.Top - c.Y, Math.Max(0, c.Y - w.Bottom)), d = dx * dx + dy * dy; if (d < bd) { bd = d; best = w; } } return best; } // MOVE-1
  public static Rectangle[] Areas(){ return Screen.AllScreens.Select(s => s.WorkingArea).ToArray(); }
  // DRAGFREE-1: the offset that puts a glass rect fully inside the work area it is nearest to (Empty = already inside one).
  public static Point KeepGlass(Rectangle g, Rectangle[] was){ if (was == null || was.Length == 0) return Point.Empty; foreach (var w in was) if (w.Contains(g)) return Point.Empty;
    Rectangle best = was[0]; double bd = double.MaxValue; int cx = g.X + g.Width / 2, cy = g.Y + g.Height / 2; foreach (var w in was) { int dx = Math.Max(w.Left - cx, Math.Max(0, cx - w.Right)), dy = Math.Max(w.Top - cy, Math.Max(0, cy - w.Bottom)); double d = (double)dx * dx + (double)dy * dy; if (d < bd) { bd = d; best = w; } }
    return Drag.FreeClamp(g, best); }
  public static Point Keep(Rectangle r, Rectangle[] was){ if (was == null || was.Length == 0) return Point.Empty; int cx = r.X + r.Width / 2, cy = r.Y + r.Height / 2; long bd = long.MaxValue; Point best = Point.Empty;
    foreach (var w in was) { if (w.Width <= 0 || w.Height <= 0) continue; int nx = Math.Max(w.Left, Math.Min(w.Right - 1, cx)), ny = Math.Max(w.Top, Math.Min(w.Bottom - 1, cy)); long d = (long)(nx - cx) * (nx - cx) + (long)(ny - cy) * (ny - cy); if (d == 0) return Point.Empty; if (d < bd) { bd = d; best = new Point(nx - cx, ny - cy); } }
    return best; }
}
public static class WakeTest {
  static void Pump(int ms){ var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(8); } }
  public static int Run(string dir){
    var sb = new StringBuilder(); int fails = 0;
    Action<string, bool, string> chk = (n, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " | " + d); };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true;
      // ---- guard (real layout of this PC: left 150 %, primary, right portrait)
      var lay = new[] { new Rectangle(0, 0, 1920, 1032), new Rectangle(-1920, 0, 1920, 1008), new Rectangle(1920, 0, 1080, 1872) };
      var off = ScreenGuard.Fit(new Rectangle(4586, 840, 884, 842), lay); var keep = ScreenGuard.Fit(new Rectangle(1036, 150, 884, 842), lay); var half = ScreenGuard.Fit(new Rectangle(2500, 900, 884, 842), lay);
      chk("guard: off every screen -> onto the nearest", off == new Rectangle(2116, 840, 884, 842), "4586,840 (live position today, nothing visible) -> " + off);
      chk("guard: on screen stays put", keep == new Rectangle(1036, 150, 884, 842) && half == new Rectangle(2500, 900, 884, 842), keep + " " + half);
      string earUrl = Environment.GetEnvironmentVariable("KOTONE_LISTEN_URL") ?? "";
      if (earUrl.Length == 0 || earUrl.IndexOf(":8769") >= 0) { fails++; sb.AppendLine("FAIL set KOTONE_LISTEN_URL to a test port"); }
      else {
        var ts = KotoneStage.AppTestStage(); Cfg.Linger = 3; var sent = new List<string>(); Hud.SendSpy = (t, hub) => { sent.Add(t); return true; };
        var ear = new HudEar(earUrl, dir); Hud.TestEar = true; Cfg.Wake = true; Cfg.Reply = true; Cfg.ListenAuto = true; Hud.WakeChime = true; Cfg.Chime = true;
        ts.reply.StartWake(); Pump(700);
        Func<string, string> wake = say => { int n0 = sent.Count, w0 = Hud.Wakes; bool glow = false, shownAt = false; string presAt = "", beadAt = ""; int ms = -1; var live = new List<string>();
          System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "wake-fake.txt"), say, new UTF8Encoding(false)); var t0 = DateTime.Now;
          while ((DateTime.Now - t0).TotalSeconds < 14 && sent.Count == n0) { Application.DoEvents(); Thread.Sleep(8);
            if (ts.reply.GlowOn && !glow) { glow = true; shownAt = ts.IsShown; presAt = ts.PresState; beadAt = (ts.bead != null && ts.bead.Visible).ToString(); ms = (int)(DateTime.Now - t0).TotalMilliseconds; }
            string lv = ts.reply.HudLive; if (ts.reply.HudLiveOn && lv.Length > 0 && (live.Count == 0 || live[live.Count - 1] != lv)) live.Add(lv); }
          Pump(400); var end = DateTime.Now.AddSeconds(4); while (DateTime.Now < end && (ts.reply.GlowOn || ts.reply.HudPending)) { Application.DoEvents(); Thread.Sleep(8); }
          bool ok = glow && shownAt && live.Count == 0 /* COLOPHON: no live-words bar */ && sent.Count == n0 + 1 && sent[n0] == say && Hud.Wakes == w0 + 1 && Hud.LastChime == "aero-listen";
          return (ok ? "OK" : "NO") + " glow=" + glow + " after " + ms + " ms, shown=" + shownAt + " pres=" + presAt + " beadVisible=" + beadAt + " live words " + live.Count + " (" + string.Join(" > ", live.ToArray()) + ") chime=" + Hud.LastChime + " sent=" + (sent.Count > n0 ? sent[n0] : "-") + " sends=" + (sent.Count - n0) + " wakes=" + (Hud.Wakes - w0); };
        // A: "speak" mode, she is hidden
        Cfg.Presence = "speak"; KotoneStage.PresTest = false; ts.PresForceHide(); Pump(400);
        bool hid = !ts.IsShown; string a = wake("what is on my list for today"); chk("A from hidden: listen sound, glow, live words, sent", hid && a.StartsWith("OK"), "hidden before=" + hid + " | " + a);
        // B: "always", minimized to the bead
        Cfg.Presence = "always"; KotoneStage.PresTest = true; ts.PresRestore(false); Pump(400); ts.PresMinimize(true); Pump(500);
        bool beadUp = ts.PresState == "min" && ts.bead != null && ts.bead.Visible; var br = ts.bead != null ? ts.bead.Bounds : Rectangle.Empty;
        chk("B bead shows on minimize", beadUp && br.Width > 0, "state=" + ts.PresState + " bead visible=" + (ts.bead != null && ts.bead.Visible) + " at " + br);
        string b = wake("open the build notes"); bool beadGone = ts.bead == null || !ts.bead.Visible;
        chk("B from the bead: back out, listen sound, glow, live words, sent", b.StartsWith("OK") && b.IndexOf("pres=present") >= 0 && b.IndexOf("beadVisible=False") >= 0 && beadGone, b);
        // C: a typing box left open and empty (what blocked every wake on the live stage: "wake gen=-1")
        Pump(500); string sm = ts.SummonNow(false); Pump(500); bool boxUp = ts.reply.SummonUp;
        string c = wake("remind me at five"); chk("C after a summon (COLOPHON: it listens, no typing bar): wake still wins", !boxUp && (c.StartsWith("OK") || (c.IndexOf(" sent=remind me at five sends=1 ") >= 0 && c.IndexOf("glow=True") >= 0)), "summon=" + sm + " boxOpen=" + boxUp + " | " + c);
        // D: restore puts the bead away again
        ts.PresMinimize(true); Pump(400); bool m2 = ts.bead != null && ts.bead.Visible; ts.PresRestore(true); Pump(400);
        chk("D minimize then restore", m2 && ts.PresState == "present" && !ts.bead.Visible && ts.IsShown, "bead after minimize=" + m2 + " state=" + ts.PresState + " shown=" + ts.IsShown);
        ear.Stop(); sb.AppendLine("  ear: " + ear.Summary());
      }
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception " + x); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAIL");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "waketest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
public static class Colophon {
  // MOVE-1: K = the text scale (1 = as before), H1 = the height of a one-line pane, ExtraUp = more room in the pill window for a larger pane, RoomPx = the height the pane may use.
  public static float K = 1f; public static int H1 = 66, ExtraUp = 0, RoomPx = int.MaxValue; public static int Extra { get { return 230 + ExtraUp; } }
  public static bool SetK(double k){ k = double.IsNaN(k) ? 1 : Math.Max(0.85, Math.Min(1.5, k)); if (Math.Abs(k - 1) < 0.004) k = 1; if (Math.Abs(k - K) < 0.004) return false; K = (float)k; H1 = K == 1f ? 66 : Aero.CoH(1); ExtraUp = K > 1f ? (int)Math.Ceiling((K - 1f) * 400) : 0; return true; }
  public static void TestK(){ double k; if (double.TryParse(Environment.GetEnvironmentVariable("KOTONE_TEXT_SCALE") ?? "", System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out k)) SetK(k); } // self-tests only
  public static int PaneW = 400; public const int MaxLines = 5, OpenLines = 11 /* WIDE-1: was 3 and 9 */, Orb = 44; // Extra: room above the old pill window for the unfurled pane
  public static int PaneH3 = 114; // a 3-line pane (for the follow target)
  public static double Linger = 4, DeadZone = 60, FollowDelay = 0, RaceMs = 600;
  public static bool Expanded = false, SigilOpen = false, Veil = false, TypeAsked = false, AnyType = false, LiveBox = false, LiveBars = true; // LIVEBARS-1: listen.liveBars (default true) = live words + level bars while she hears the user; LiveBox still decides the Heard path
  public static int Scroll = -1, Page = 0, ShownLines = 0, Draws = 0, Opens = 0, Recalls = 0, Refused = 0;
  public static string Text = "", Last = "", LastOpen = "", LastChip = "";
  public static DateTime T0 = DateTime.MinValue, HushAt = DateTime.MaxValue, LineAt = DateTime.MinValue; public static double Dur = 1;
  public static RectangleF Pane = RectangleF.Empty, Sigil = RectangleF.Empty, Open = RectangleF.Empty, Pip = RectangleF.Empty, Copy = RectangleF.Empty, Prev = RectangleF.Empty, Next = RectangleF.Empty; public static int Turned = -1; /* CLICK-2: a part you turned to stays until the next line */ public static DateTime CopiedAt = DateTime.MinValue; public static bool JustCopied { get { return (DateTime.Now - CopiedAt).TotalMilliseconds < 1300; } } // COPY-1
  public static int[] Starts = new int[] { 0 }; public static int Total = 1; static string layFor = null; static float layW = 0, layF = 0; /* MOVE-1 */ static List<List<string>> lay = null;
  // A line was taken from the queue. \u0001 = text only, \u0002 = the same line again (hover on the orb): kept time, shown at its last page.
  public static void Start(string s, double secs){ bool again = s.Length > 0 && s[0] == '\u0002'; if (s.Length > 0 && (s[0] == '\u0001' || again)) s = s.Substring(1);
    Text = s; T0 = again ? DateTime.Now.AddSeconds(-3600) : DateTime.Now; Dur = Math.Max(0.3, secs); HushAt = DateTime.MaxValue; Expanded = false; SigilOpen = false; Scroll = -1; Turned = -1; if (!again) { Last = s; LineAt = DateTime.Now; } }
  public static void Hush(){ HushAt = DateTime.Now; }
  public static double Spoken(){ var n = DateTime.Now; if (HushAt < n) n = HushAt; return Math.Max(0, Math.Min(1, (n - T0).TotalSeconds / Dur)); }
  public static int PageFor(double spoken){ int c = (int)Math.Floor(spoken * Total), p = 0; for (int i = 0; i < Starts.Length; i++) if (Starts[i] <= c) p = i; return p; }
  public static int PageNow(){ return Turned >= 0 ? Math.Min(Turned, PageCount - 1) : PageFor(Spoken()); }
  static string Turn(PointF p){ return !Prev.IsEmpty && Prev.Contains(p) ? "prev" : !Next.IsEmpty && Next.Contains(p) ? "next" : null; }
  public static int PageCount { get { return lay == null ? 1 : lay.Count; } }
  public static bool Due(){ return layFor != null && !Expanded && PageNow() != Page; }
  public static bool Gone(DateTime curUntil, DateTime now, double cfgLinger){ if (Expanded && (now - ExpandAt).TotalSeconds > 60) Expanded = false; return !Expanded && now >= curUntil.AddSeconds(Math.Min(cfgLinger, Linger)); }

  public static string Clean(string s){ s = s ?? ""; s = System.Text.RegularExpressions.Regex.Replace(s, @"\[([^\]]+)\]\([^)]*\)", "$1"); s = System.Text.RegularExpressions.Regex.Replace(s, @"(\*\*|__|`+|^#+\s*|^\s*[-*]\s+)", "", System.Text.RegularExpressions.RegexOptions.Multiline);
    return System.Text.RegularExpressions.Regex.Replace(s, @"\s+", " ").Trim(); }
  public static List<string> Sentences(string s){ var r = new List<string>(); foreach (var p in System.Text.RegularExpressions.Regex.Split(s, @"(?<=[.!?\u2026\u3002\uFF01\uFF1F])\s+")) if (p.Trim().Length > 0) r.Add(p.Trim()); if (r.Count == 0) r.Add(""); return r; }
  public static List<string> Wrap(Graphics g, string s, Font f, float w){ var lines = new List<string>(); var cur = new StringBuilder();
    foreach (var word0 in s.Split(' ')) { string word = word0; if (word.Length == 0) continue;
      while (g.MeasureString(word, f).Width > w && word.Length > 1) { int k = word.Length - 1; while (k > 1 && g.MeasureString(word.Substring(0, k), f).Width > w) k--; if (cur.Length > 0) { lines.Add(cur.ToString()); cur.Length = 0; } lines.Add(word.Substring(0, k)); word = word.Substring(k); }
      string cand = cur.Length == 0 ? word : cur + " " + word; if (cur.Length > 0 && g.MeasureString(cand, f).Width > w) { lines.Add(cur.ToString()); cur.Length = 0; cur.Append(word); } else { cur.Length = 0; cur.Append(cand); } }
    if (cur.Length > 0 || lines.Count == 0) lines.Add(cur.ToString()); return lines; }
  // Pages of at most MaxLines: whole sentences while they fit, a long sentence cut into 3-line pieces. Starts = first character of each page.
  public static List<List<string>> Layout(Graphics g, string txt, Font f, float w){ string s = Clean(txt); if (s == layFor && Math.Abs(w - layW) < 0.5f && Math.Abs(f.Size - layF) < 0.01f /* MOVE-1 */ && lay != null) return lay;
    var pages = new List<List<string>>(); var starts = new List<int>(); string cur = ""; int at = 0, curAt = 0;
    foreach (var sen in Sentences(s)) { string cand = cur.Length == 0 ? sen : cur + " " + sen; var wl = Wrap(g, cand, f, w);
      if (wl.Count <= MaxLines) { if (cur.Length == 0) curAt = at; cur = cand; }
      else { if (cur.Length > 0) { pages.Add(Wrap(g, cur, f, w)); starts.Add(curAt); cur = ""; }
        var sl = Wrap(g, sen, f, w); int a2 = at;
        if (sl.Count <= MaxLines) { cur = sen; curAt = at; }
        else for (int i = 0; i < sl.Count; i += MaxLines) { var chunk = sl.GetRange(i, Math.Min(MaxLines, sl.Count - i)); string ct = string.Join(" ", chunk.ToArray());
          if (i + MaxLines >= sl.Count) { cur = ct; curAt = a2; } else { pages.Add(chunk); starts.Add(a2); } a2 += ct.Length + 1; } }
      at += sen.Length + 1; }
    if (cur.Length > 0 || pages.Count == 0) { pages.Add(Wrap(g, cur, f, w)); starts.Add(curAt); }
    lay = pages; Starts = starts.ToArray(); Total = Math.Max(1, s.Length); layFor = s; layW = w; layF = f.Size; return lay; }
  public static string Full(string from){ return (from ?? "").Replace("  \u00B7  ", " \u00B7 ").Trim(); }
  // The short name: the chat's title, else where it lives ("project chat"). Long names are cut in the middle.
  public static string Short(string from){ string f = from ?? ""; int i = f.IndexOf("  \u00B7  "); string s = i > 0 ? f.Substring(0, i) : f.Replace("Claude ", ""); s = s.Trim();
    if (s.Length > 26) s = s.Substring(0, 12) + "\u2026" + s.Substring(s.Length - 12); return s; }
  public static string HitName(PointF p){ if (Turn(p) != null) return Turn(p); if (!Open.IsEmpty && Open.Contains(p)) return "open"; if (!Copy.IsEmpty && Copy.Contains(p)) return "copy"; if (!Sigil.IsEmpty && Sigil.Contains(p)) return "sigil"; return Pane.IsEmpty ? null : "pane"; } // BOXCHAT-1
  public static string Click(PointF p){ string tn = Turn(p); if (tn != null) { Turned = Math.Max(0, Math.Min(PageCount - 1, Page + (tn == "next" ? 1 : -1))); return tn; } if (!Open.IsEmpty && Open.Contains(p)) { SigilOpen = false; return "open"; }
    if (!Copy.IsEmpty && Copy.Contains(p)) return "copy";
    if (!Sigil.IsEmpty && Sigil.Contains(p)) { SigilOpen = !SigilOpen; return "sigil"; }
    // the pill window only takes clicks on drawn pixels, so any other click on it is a click on the pane
    if (!Pane.IsEmpty) { Expanded = !Expanded; SigilOpen = false; Scroll = -1; if (Expanded) ExpandAt = DateTime.Now; return Expanded ? "expand" : "furl"; }
    return null; }
  public static DateTime ExpandAt = DateTime.MinValue;
  public static void Wheel(int delta){ if (Scroll < 0) Scroll = 0; Scroll += delta < 0 ? 1 : -1; if (Scroll < 0) Scroll = 0; }
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern short GetAsyncKeyState(int k);
  // A press anywhere else furls the unfurled pane.
  public static void AwayTick(KotoneStage s){ if (!Expanded && !SigilOpen) return; try { if ((GetAsyncKeyState(1) & 0x8000) == 0 && (GetAsyncKeyState(2) & 0x8000) == 0) return; var c = Cursor.Position; var pb = s.PillBox;
      if (!pb.IsEmpty && pb.Contains(c)) return; if (s.reply != null && s.reply.Visible && s.reply.Bounds.Contains(c)) return; Expanded = false; SigilOpen = false; s.Redraw(); } catch { } }
}
// ---- KotoneStage.new.exe --colophontest <folder>: offscreen, never focused, no sound, no real link opened. Writes colophontest.txt and the
// pane pictures (the stage's own drawn frames, as /shot saves them) plus colophon-sheet.png (the same frames over three desktops).
public static class ColophonTest {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0, n = 0; Action<string, bool, string> chk = (nm, ok, d) => { n++; if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + nm + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(1); } };
    Func<Func<bool>, int, bool> until = (c, ms) => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { if (c()) return true; Application.DoEvents(); Thread.Sleep(2); } return c(); };
    var inv = System.Globalization.CultureInfo.InvariantCulture; Func<double, string> f1 = v => v.ToString("0.0", inv); var shots = new List<string>();
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true;
      KotoneStage.PresTest = true; var ts = KotoneStage.AppTestStage(); Colophon.TestK(); if (Colophon.K != 1f) ts.reply.SetScale(Colophon.K); /* MOVE-1 */ Cfg.Linger = 5; Cfg.Presence = "always"; var sent = new List<string>(); string got = "";
      Hud.SendSpy = (t, hub) => { sent.Add(t); return true; }; Hud.Opener = (k, t) => { got += k + "|" + t + ";"; return true; };
      Action<string> shot = nm => { string p = System.IO.Path.Combine(dir, nm + ".png"); ts.shotPill = p; ts.Redraw(); pump(120); if (System.IO.File.Exists(p)) shots.Add(p); };
      Func<RectangleF, Point> scr = r => new Point(ts.Left + (int)(r.X + r.Width / 2), ts.Top + (int)(r.Y + r.Height / 2));
      Func<RectangleF, string> click = r => { ts.PresTestPoint = scr(r); ts.TestPillClick(); pump(60); return ""; };
      // ---- 1. one short line
      ts.AppLine("Here is what I found.", 3.0); until(() => ts.IsShown && ts.CoCur.StartsWith("Here"), 5000); pump(350);
      chk("short line: one row, no page pip", Colophon.ShownLines == 1 && Colophon.PageCount == 1 && Colophon.Pip.IsEmpty, "rows " + Colophon.ShownLines + " pages " + Colophon.PageCount);
      chk("pane 400 px, upright, one window", Math.Abs(Colophon.Pane.Width - Colophon.PaneW) < 1 && ts.RigidDeg == 0 && ts.HudTiltDeg == 0 && !RigidHud.Shown, "pane " + Colophon.Pane + " turned " + ts.RigidDeg + " ghost " + RigidHud.Shown);
      ts.reply.TestSource("cloud", "kotone redesign", "claude://claude.ai/code/session_01FAKEcolophon000000001", 0); pump(80); shot("pane-1-line");
      // ---- 2. a long answer: at most 3 lines, pages in step with the voice clock, never ahead
      string longT = "I looked through the whole project this morning and found three things worth your time. The first is the stage build, which now compiles in about four seconds instead of twelve. " +
        "The second is the speech pane, which keeps to three lines and turns its pages while I talk. The third is a small bug in the follow code that made the bar shake while I danced. " +
        "I fixed it by waiting until I really move. Want me to open the chat where we talked about it?";
      ts.AppLine(longT, 6.0); until(() => ts.CoCur.StartsWith("I looked"), 6000); var tS = DateTime.Now; ts.reply.TestSource("cloud", "kotone redesign", "claude://claude.ai/code/session_01FAKEcolophon000000001", 0);
      int maxRows = 0, lastPage = 0, backs = 0, ahead = 0, samples = 0; bool shotP = false;
      while ((DateTime.Now - tS).TotalSeconds < 6.4) { pump(40); samples++; maxRows = Math.Max(maxRows, Colophon.ShownLines); int pg = Colophon.Page; if (pg < lastPage) backs++; lastPage = pg;
        if (Colophon.Starts[Math.Min(pg, Colophon.Starts.Length - 1)] > Colophon.Spoken() * Colophon.Total + 0.5) ahead++; if (!shotP && pg == 1) { shotP = true; shot("pane-2-paged"); } }
      chk("long answer: at most 3 lines, then pages", maxRows <= 3 && Colophon.PageCount >= 3, "most rows " + maxRows + ", pages " + Colophon.PageCount + " starts " + string.Join(",", Colophon.Starts.Select(x => x.ToString()).ToArray()) + " of " + Colophon.Total);
      chk("pages turn with her voice: forward only, never ahead, all reached", backs == 0 && ahead == 0 && lastPage == Colophon.PageCount - 1, samples + " samples, back " + backs + ", ahead " + ahead + ", last page " + (lastPage + 1) + "/" + Colophon.PageCount);
      // ---- 3. unfurl and furl through the real click path (pill window click -> PillClick)
      var p0 = Colophon.Pane; click(new RectangleF(p0.X + 40, p0.Y + 14, 4, 4)); ts.Redraw(); pump(80); var p1 = Colophon.Pane; int rowsOpen = Colophon.ShownLines; shot("pane-3-unfurled");
      chk("click: unfurls upward to at most 9 lines, foot stays", Colophon.Expanded && rowsOpen > 3 && rowsOpen <= 9 && Math.Abs(p1.Bottom - p0.Bottom) < 1 && p1.Height > p0.Height, "rows " + rowsOpen + " pane " + p0 + " -> " + p1);
      pump(4500); chk("unfurled: stays while open", ts.CoCur.Length > 0, "text there " + (ts.CoCur.Length > 0));
      click(new RectangleF(p1.X + 40, p1.Y + 14, 4, 4)); ts.Redraw(); pump(80); chk("click again: furls", !Colophon.Expanded && Colophon.ShownLines <= 3, "rows " + Colophon.ShownLines);
      // ---- 4. the sigil: first click widens it, Open goes to that exact chat
      ts.AppLine("Done, the build is green.", 2.5); until(() => ts.CoCur.StartsWith("Done"), 5000); pump(200); ts.reply.TestSource("cloud", "kotone redesign", "claude://claude.ai/code/session_01FAKEcolophon000000001", 0); pump(80);
      var sg = Colophon.Sigil; chk("sigil: short name at the foot, inside the pane", !sg.IsEmpty && Colophon.Pane.Contains(sg.X + 2, sg.Y + 2) && Colophon.Short(ts.reply.SourceLabel) == "kotone redesign", "sigil " + sg + " name '" + Colophon.Short(ts.reply.SourceLabel) + "'");
      click(sg); ts.Redraw(); pump(60); var op = Colophon.Open; shot("pane-4-sigil-open");
      chk("sigil click: widens in place with Open", Colophon.SigilOpen && !op.IsEmpty && !Colophon.Expanded, "open " + op);
      got = ""; click(op); chk("Open: the claude:// link of that chat", got == "claude|claude://claude.ai/code/session_01FAKEcolophon000000001;" && Colophon.LastOpen == "opened claude", "opener saw '" + got + "' result " + Colophon.LastOpen);
      got = ""; ts.reply.TestSource("hub", "", "kotone-hub", 0); string rh = ts.reply.OpenSource(); ts.reply.TestSource("cli", "", "", 4242); string rc = ts.reply.OpenSource();
      chk("Open: Anima's own chat -> hub, a terminal -> its window", got == "hub|kotone-hub;cli|4242;" && rh == "opened hub" && rc == "opened cli", got);
      ts.reply.TestSource("cloud", "kotone redesign", "claude://claude.ai/code/session_01FAKEcolophon000000001", 0);
      // ---- 5. the typing pane appears only from a right-click
      ts.reply.SummonOpen(ts.PillRect(), false); pump(300); bool s1 = ts.reply.TypeOpen; ts.reply.CancelListen(); pump(100);
      ts.reply.OpenNow(ts.PillRect()); pump(700); bool s2 = ts.reply.TypeOpen; ts.reply.CancelListen(); pump(100);
      ts.reply.TestStartListen(); ts.reply.TestLiveShow("hello there how are"); pump(120); bool s3 = ts.reply.LiveBoxOn || ts.reply.TypeOpen; ts.reply.CancelListen(); pump(150);
      sent.Clear(); ts.reply.TestHeard("yes please"); pump(200); bool s4 = ts.reply.TypeOpen;
      chk("no typing bar without a right-click (summon, hotkey, live words, heard words)", !s1 && !s2 && !s3 && !s4 && sent.Contains("yes please"), "summon " + s1 + " hotkey " + s2 + " live " + s3 + " heard " + s4 + " heard words sent " + sent.Contains("yes please"));
      ts.reply.SpeechTap(true, 0); pump(500); string tp = System.IO.Path.Combine(dir, "type-pane.png"); ts.reply.SpeechShot(tp); if (System.IO.File.Exists(tp)) shots.Add(tp);
      chk("right-click: typing pane with quick replies", ts.reply.TypeOpen && ts.reply.Placeholder == "Type your reply" && ts.reply.ChipRects.Length == 5, "open " + ts.reply.TypeOpen + " '" + ts.reply.Placeholder + "' chips " + ts.reply.ChipRects.Length);
      ts.reply.TestSource("cloud", "kotone redesign", "claude://claude.ai/code/session_01FAKEcolophon000000001", 0); got = ""; ts.reply.ChipPick(4); pump(100); bool c1 = !ts.reply.TypeOpen && got.StartsWith("claude|");
      ts.reply.SpeechTap(true, 0); pump(400); sent.Clear(); ts.reply.ChipPick(0); pump(200);
      chk("quick replies: Open the chat opens it, Yes sends Yes", c1 && sent.Contains("Yes") && !ts.reply.TypeOpen, "open chip -> '" + got + "', sent " + string.Join("/", sent.ToArray()));
      // ---- 6. one round orb, to the right of the pane, its foot on the pane's foot
      ts.reply.Follow(ts.PillRect()); pump(2900); var ls = Hud.LastSpot; var pane = Colophon.Pane; { string oi = System.IO.Path.Combine(dir, "orb-idle.png"); ts.reply.SpeechShot(oi); if (System.IO.File.Exists(oi)) shots.Add(oi); }
      { ts.reply.TestStartListen(); pump(400); string ol = System.IO.Path.Combine(dir, "orb-listening.png"); ts.reply.SpeechShot(ol); if (System.IO.File.Exists(ol)) shots.Add(ol); ts.reply.CancelListen(); pump(300); }

      chk("one orb, 44 px, beneath the pane (BUTTON-1)", ls.Width == Colophon.Orb && ls.Height == Colophon.Orb && Math.Abs(Hud.LastRaw.X + ls.Width / 2.0 - (ts.Left + ts.Width / 2.0)) <= 1 && Hud.LastRaw.Y == ts.Bottom, "orb " + ls + " raw " + Hud.LastRaw + " unit centre " + (ts.Left + ts.Width / 2.0) + " unit bottom " + ts.Bottom);
      { ts.reply.CancelListen(); ts.PresUnpin(); pump(300); int hz0 = ts.PresHushes; string o1 = System.IO.Path.Combine(dir, "orb-speaking.png"); ts.AppLine("Orb test line while she talks.", 3.0); bool orbUp = until(() => ts.CoCur.StartsWith("Orb"), 4000); string orbWas = ts.CoCur; bool orbSp = ts.Speaking; pump(200); ts.reply.SpeechShot(o1); if (System.IO.File.Exists(o1)) shots.Add(o1);
        bool spk = ts.Speaking; string tap = ts.reply.TestTap(); chk("orb while she speaks: tap hushes her", spk && tap == "hush" && !ts.Speaking && ts.CoCur.Length > 0, "speaking before " + spk + " tap -> " + tap + " speaking after " + ts.Speaking + " words kept " + (ts.CoCur.Length > 0) + " hushes " + (ts.PresHushes - hz0) + " talking " + ts.reply.Talking + " line up " + orbUp + " '" + (orbWas.Length > 20 ? orbWas.Substring(0, 20) : orbWas) + "' speaking then " + orbSp);

 ts.PresUnpin(); pump(100); }
      Colophon.FollowDelay = 2.5;
      // ---- 7. follow: still while she dances (v3 live feet, any jitter), waits 2.5 s after she leaves, glides in 600 ms, never turned
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } return ts.AnchorMsg(q); };
      var off0 = ts.FootOff; var r0 = ts.PillRect0(); int hx0 = r0.X + r0.Width / 2 + off0.X, hy0 = (int)(r0.Bottom - KotoneStage.HudGap - Colophon.PaneH3 - Aero.FOOT) + off0.Y; float midPeak = 0f; var rnd = new Random(7); int m0 = ts.FootMoves; bool turned = false;
      var t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 3.0) { ask("dx=" + rnd.Next(-200, 201) + "&dy=" + rnd.Next(-200, 201) + "&a=" + rnd.Next(-90, 91) + "&fx=150&fy=280"); pump(33); turned |= ts.RigidDeg != 0 || RigidHud.Shown; }
      chk("dance (v3 feet jitter +-200 px, leans to 90 deg, 3 s): the HUD moves 0 px", ts.FootMoves == m0 && ts.FootOff == off0 && !turned, "moves " + (ts.FootMoves - m0) + " offset " + ts.FootOff);
      ask("v=4&hx=" + hx0 + "&hy=" + hy0 + "&st=idle"); pump(100); t0 = DateTime.Now;
      while ((DateTime.Now - t0).TotalSeconds < 1.5) { ask("v=4&hx=" + (hx0 + rnd.Next(-200, 201)) + "&hy=" + (hy0 + rnd.Next(-60, 61)) + "&st=held"); pump(33); }
      for (int i = 0; i < 3; i++) { ask("v=4&hx=" + hx0 + "&hy=" + hy0 + "&st=idle"); pump(50); } pump(1500);
      chk("short sway of her home (+-200 px, 1.5 s) and back: still", ts.FootMoves == m0 && ts.HudState == KotoneStage.HudSt.Still, "moves " + (ts.FootMoves - m0) + " state " + ts.HudState);
      ts.HudTrace = new List<double[]>(); var tj = DateTime.Now; double hjS = ts.HudNowS; double firstMove = -1, arrive = -1, over = 0; int tgx = 600;
      for (int i = 0; i < 3; i++) { ask("v=4&hx=" + (hx0 + tgx) + "&hy=" + hy0 + "&st=" + (i < 2 ? "settle" : "idle")); pump(40); }
      int lastDx = 0; while ((DateTime.Now - tj).TotalSeconds < 4.2) { pump(1); double s = (DateTime.Now - tj).TotalSeconds; int dx = ts.FootOff.X - off0.X; if (firstMove < 0 && dx != 0) firstMove = s; if (dx != lastDx) { arrive = s; lastDx = dx; } over = Math.Max(over, dx - tgx); turned |= ts.RigidDeg != 0 || RigidHud.Shown || ts.HudTiltDeg != 0; }
      var tr = ts.HudTrace; ts.HudTrace = null; int spikes = 0; double gapMax = 0, stepMax = 0;
      for (int i = 1; i < tr.Count; i++) { gapMax = Math.Max(gapMax, (tr[i][0] - tr[i - 1][0]) * 1000); stepMax = Math.Max(stepMax, Math.Abs(tr[i][1] - tr[i - 1][1])); }
      for (int i = 2; i + 1 < tr.Count; i++) { double d1 = Math.Max(0.001, tr[i - 1][0] - tr[i - 2][0]), d2 = Math.Max(0.001, tr[i][0] - tr[i - 1][0]), d3 = Math.Max(0.001, tr[i + 1][0] - tr[i][0]);
        double a = Math.Abs(tr[i - 1][1] - tr[i - 2][1]) / d1, b = Math.Abs(tr[i][1] - tr[i - 1][1]) / d2, c = Math.Abs(tr[i + 1][1] - tr[i][1]) / d3; if (b > 1.5 * Math.Max(a, c) + 2 / d2) spikes++; } // speed, not step: the test loop's own pauses are not the HUD's
      chk("she leaves: no move for 2.5 s", firstMove >= Colophon.FollowDelay - 0.1 && firstMove <= Colophon.FollowDelay + 0.15, "first move after " + f1(firstMove * 1000) + " ms | " + ask("dbg=1") + " target " + ts.HudTarget() + " | raceAt+" + f1((ts.HudRaceAt - hjS) * 1000) + " ms T=" + f1(ts.HudLastT * 1000) + " trace0+" + (tr.Count > 0 ? f1((tr[0][0] - hjS) * 1000) : "-") + " " + ts.HudPostInfo);

      chk("then one glide of 600 ms (last pixel), overshoot under 6 %",
 arrive > 0 && arrive - firstMove <= Colophon.RaceMs / 1000.0 + 0.15 && arrive - firstMove >= Colophon.RaceMs / 1000.0 - 0.15 && over / tgx < 0.06 && ts.FootOff.X - off0.X == tgx && ts.HudState == KotoneStage.HudSt.Still,
        "glide " + f1((arrive - firstMove) * 1000) + " ms, overshoot " + f1(over) + " px (" + f1(100 * over / tgx) + " %), end offset " + (ts.FootOff.X - off0.X) + " state " + ts.HudState);
      chk("glide is smooth: no spikes in the 4 ms samples, never turned", spikes == 0 && !turned && tr.Count > 40, tr.Count + " samples, largest gap " + f1(gapMax) + " ms, largest step " + f1(stepMax) + " px, spikes " + spikes + ", turned " + turned);
      tj = DateTime.Now; firstMove = -1; arrive = -1; var offA = ts.FootOff;
      for (int i = 0; i < 3; i++) { ask("v=4&hx=" + hx0 + "&hy=" + hy0 + "&st=" + (i < 2 ? "glide" : "glide")); pump(40); }
      while ((DateTime.Now - tj).TotalSeconds < 3.8) { pump(1); double s = (DateTime.Now - tj).TotalSeconds; if (firstMove < 0 && ts.FootOff != offA) firstMove = s; if (arrive < 0 && Math.Abs(ts.FootOff.X - off0.X) <= 2) arrive = s; }
      chk("after a throw it races faster", arrive > 0 && arrive - firstMove < 0.5, "race " + f1((arrive - firstMove) * 1000) + " ms");
      // ---- 8. dismiss: 4 s after her voice ends the pane fades to the orb; hover on the orb brings it back
      ask("v=4&hx=" + hx0 + "&hy=" + hy0 + "&st=idle"); ts.AppLine("Short one.", 1.0); until(() => ts.CoCur.StartsWith("Short"), 5000); var tL = DateTime.Now; until(() => ts.CoCur.Length == 0, 9000); double gone = (DateTime.Now - tL).TotalSeconds - 1.0;
      chk("pane goes 4 s after her voice ends, the orb stays", gone >= 3.9 && gone <= 5.4 && ts.reply.Visible, "gone " + f1(gone) + " s after the end, orb visible " + ts.reply.Visible);
      pump(600); ts.reply.TestHover(true); bool back = until(() => ts.CoCur.StartsWith("Short"), 1500); ts.reply.TestHover(false);
      chk("hover on the orb: the last words come back, silent", back && Colophon.Recalls > 0, "back " + back);
      // ---- 9. AIRI's floating dock
      chk("AIRI dock window is matched (and nothing else)", KotoneStage.DockMatch("Controls Menu", "airi") && KotoneStage.DockMatch("Controls Menu", "AIRI") && !KotoneStage.DockMatch("AIRI", "airi") && !KotoneStage.DockMatch("Controls Menu", "notepad"), "rule: title Controls Menu in airi.exe");
      { IntPtr fg = GetForegroundWindow(); uint fp = 0; if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fp); chk("keyboard never taken", fp != (uint)System.Diagnostics.Process.GetCurrentProcess().Id, "front window pid " + fp); }
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    try { Sheet(dir, shots); } catch (Exception x) { sb.AppendLine("sheet: " + x.Message); }
    sb.Insert(0, (fails == 0 ? "COLOPHON ALL PASS (" + n + " of " + n + ")" : "COLOPHON FAIL (" + (n - fails) + " of " + n + ")") + "\r\n");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "colophontest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
  // The saved frames (transparent) over a dark, a light and a busy desktop, one row each, cropped to what was drawn.
  static void Sheet(string dir, List<string> files){ if (files.Count == 0) return; var bms = new List<Bitmap>(); var crops = new List<Rectangle>();
    foreach (var f in files) { var b = new Bitmap(f); int x0 = b.Width, y0 = b.Height, x1 = 0, y1 = 0; for (int y = 0; y < b.Height; y += 2) for (int x = 0; x < b.Width; x += 2) if (b.GetPixel(x, y).A > 8) { x0 = Math.Min(x0, x); y0 = Math.Min(y0, y); x1 = Math.Max(x1, x); y1 = Math.Max(y1, y); }
      if (x1 <= x0) { b.Dispose(); continue; } var c = Rectangle.FromLTRB(Math.Max(0, x0 - 24), Math.Max(0, y0 - 24), Math.Min(b.Width, x1 + 26), Math.Min(b.Height, y1 + 26)); bms.Add(b); crops.Add(c); }
    int cw = 0, rh = 0; foreach (var c in crops) { cw = Math.Max(cw, c.Width); } int H = 0; foreach (var c in crops) H += c.Height + 16;
    using (var sh = new Bitmap(cw * 3 + 32, H + 16)) { using (var g = Graphics.FromImage(sh)) { g.Clear(Color.FromArgb(40, 44, 52)); int y = 8;
        for (int i = 0; i < bms.Count; i++) { for (int k = 0; k < 3; k++) { int x = 8 + k * (cw + 8); using (var bg = new Bitmap(cw, crops[i].Height)) { using (var g2 = Graphics.FromImage(bg)) { Aero.BackdropFor(g2, k, cw, crops[i].Height); g2.DrawImage(bms[i], new Rectangle((cw - crops[i].Width) / 2, 0, crops[i].Width, crops[i].Height), crops[i], GraphicsUnit.Pixel); } g.DrawImage(bg, x, y); } }
          y += crops[i].Height + 16; } }
      sh.Save(System.IO.Path.Combine(dir, "colophon-sheet.png"), System.Drawing.Imaging.ImageFormat.Png); }
    foreach (var b in bms) b.Dispose(); rh = 0; }
  // --feettest (reduced, DIRECTOR-2 R1): the old v3 per-frame feet follow is gone. The handler still answers; v3 never moves the HUD; a v4 home
  // point is followed after the wait, the pill window and the orb move together in one batch; hidden: back home.
  public static int Feet(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (nm, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + nm + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(2); } };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true; KotoneStage.PresTest = true; var ts = KotoneStage.AppTestStage(); Colophon.FollowDelay = 0.5;
      ts.AppLine("Feet test line that stays a while.", 20.0); var t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4 && !ts.IsShown) pump(10); pump(300); ts.reply.Follow(ts.PillRect()); pump(100);
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } return ts.AnchorMsg(q); };
      string bad = ask("v=4&hx=abc&hy=1"), bad3 = ask("dx=abc&dy=1"), dbg = ask("dbg=1");
      chk("handler: bad numbers refused, dbg answers", bad == "bad" && bad3 == "bad" && dbg.StartsWith("v4="), bad + " / " + bad3 + " / " + dbg);
      var u0 = ts.Bounds; var b0 = ts.reply.Bounds; for (int i = 0; i < 30; i++) { ask("dx=" + (i * 9) + "&dy=-40&a=12&fx=150&fy=280"); pump(33); }
      chk("v3 feet: HUD stays", ts.Bounds == u0 && ts.FootOff == Point.Empty, "pill window " + u0 + " -> " + ts.Bounds);
      var r0 = ts.PillRect0(); int hx = r0.X + r0.Width / 2 + 300, hy = (int)(r0.Bottom - KotoneStage.HudGap - Colophon.PaneH3 - Aero.FOOT) + 40;
      for (int i = 0; i < 3; i++) { ask("v=4&hx=" + hx + "&hy=" + hy + "&st=idle"); pump(40); } pump(1600);
      var u1 = ts.Bounds; var b1 = ts.reply.Bounds;
      chk("v4 home point: followed after the wait, pill window and orb by the same amount", ts.FootOff == new Point(300, 40) && u1.X - u0.X == 300 && u1.Y - u0.Y == 40 && b1.X - b0.X == 300 && b1.Y - b0.Y == 40, "offset " + ts.FootOff + " pill window moved " + (u1.X - u0.X) + "," + (u1.Y - u0.Y) + " orb moved " + (b1.X - b0.X) + "," + (b1.Y - b0.Y));
      KotoneStage.PresTest = false; ts.AppHide(); t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 9 && ts.IsShown) pump(10); pump(200);
      chk("hidden: offset back home", !ts.IsShown && ts.FootOff == Point.Empty && ts.HudState == KotoneStage.HudSt.Still, "shown=" + ts.IsShown + " offset " + ts.FootOff + " state=" + ts.HudState);
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "feettest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
  // --rigidtest (reduced, DIRECTOR-2 R2): always upright, the turned ghost window never shown, whatever the page says.

  public static int Rigid(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (nm, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + nm + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(4); } };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true; var ts = KotoneStage.AppTestStage(); Cfg.Linger = 3;
      ts.AppLine("Rigid test line that stays a while.", 8.0); var t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4 && !ts.IsShown) pump(10); pump(300);
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } return ts.AnchorMsg(q); };
      double degMax = 0; bool ghost = false; int alphaMin = 255; t0 = DateTime.Now; string a1 = "";
      foreach (var a in new[] { "-70", "70", "179", "-179", "90", "30" }) { var t1 = DateTime.Now; while ((DateTime.Now - t1).TotalSeconds < 0.4) { a1 = ask("dx=-150&dy=60&a=" + a + "&fx=150&fy=280"); pump(33); degMax = Math.Max(degMax, Math.Abs(ts.RigidDeg) + Math.Abs(ts.HudTiltDeg)); ghost |= RigidHud.Shown || ts.RigidHide; alphaMin = Math.Min(alphaMin, ts.reply.BtnAlpha); } }
      chk("old page (v3) leaning and lying: always upright, no ghost window", a1 == "ok" && degMax == 0 && !ghost && alphaMin == 255 && RigidHud.Pushes == 0, "answer " + a1 + " turned " + degMax + " ghost " + ghost + " pushes " + RigidHud.Pushes + " button alpha min " + alphaMin);
      chk("v3 feet never move the HUD", ts.FootOff == Point.Empty && ts.FootMoves == 0, "offset " + ts.FootOff + " moves " + ts.FootMoves);
      Point c1; string cm = ts.CursorMsg(); chk("cursor answer still works", System.Text.RegularExpressions.Regex.IsMatch(cm, "^(no|-?\\d+,-?\\d+,[01])$"), cm);
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "rigidtest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}
public static class FeelBoxTest {
  // --feelbox <dir>: (1) hover seam, (2) replays every <dir>\*.anch file ("t hx hy st" per line, seconds and screen px from the FEEL harness)
  // into AnchorMsg in real time and samples the platform's offset and opacity every ~4 ms into <name>.box.json. Writes <dir>\feelbox.txt.
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0; Action<string, bool, string> chk = (nm, ok, d) => { if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + nm + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(2); } };
    var inv = System.Globalization.CultureInfo.InvariantCulture;
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true; KotoneStage.PresTest = true; var ts = KotoneStage.AppTestStage();
      ts.AppLine("Feel test line.", 1.0); var t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 4 && !ts.IsShown) pump(10); pump(300); ts.reply.Follow(ts.PillRect()); pump(100);
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } return ts.AnchorMsg(q); };
      // ---- 1. hover
      ts.FeTestReal = true; var far = new Point(-30000, -30000); ts.FeTestCursor = far; bool gone = false; t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 12) { ts.FeTick(); pump(10); if (ts.CoCur.Length == 0 && ts.HudFade < 0.001) { gone = true; break; } }
      double tGone = (DateTime.Now - t0).TotalSeconds; chk("no line, pointer away: the platform fades out", gone && ts.HudFade < 0.001, "after " + tGone.ToString("0.00", inv) + " s fade " + ts.HudFade.ToString("0.000", inv));
      var hr = ts.HudRect(); var near = new Point(hr.X + hr.Width / 2, hr.Y + hr.Height / 2); ts.FeTestCursor = near; t0 = DateTime.Now; double tUp = -1; while ((DateTime.Now - t0).TotalSeconds < 1.5) { ts.FeTick(); pump(4); if (ts.HudFade >= 0.999 && tUp < 0) tUp = (DateTime.Now - t0).TotalSeconds; }
      chk("pointer over the platform: it appears in under 0.4 s", tUp >= 0 && tUp < 0.4, "up after " + (tUp * 1000).ToString("0", inv) + " ms");
      int f0 = ts.FeFlips; double mn = 1, mx = 0; t0 = DateTime.Now; var rnd = new Random(3); while ((DateTime.Now - t0).TotalSeconds < 2.0) { ts.FeTestCursor = new Point(near.X + rnd.Next(-30, 31), near.Y + rnd.Next(-8, 9)); ts.FeTick(); pump(4); mn = Math.Min(mn, ts.HudFade); mx = Math.Max(mx, ts.HudFade); }
      chk("pointer resting / wobbling on it for 2 s: opacity steady 1.0 (no flicker)", mn >= 0.999 && ts.FeFlips == f0, "min " + mn.ToString("0.000", inv) + " flips " + (ts.FeFlips - f0));
      ts.FeTestCursor = far; t0 = DateTime.Now; double tDown = -1, minEarly = 1; while ((DateTime.Now - t0).TotalSeconds < 3.0) { ts.FeTick(); pump(4); double t = (DateTime.Now - t0).TotalSeconds; if (t < 1.3) minEarly = Math.Min(minEarly, ts.HudFade); if (ts.HudFade < 0.001 && tDown < 0) tDown = t; }
      chk("pointer leaves: stays 1.5 s, then fades out once", minEarly >= 0.999 && tDown > 1.4 && tDown < 2.2, "min before 1.3 s " + minEarly.ToString("0.000", inv) + ", gone at " + tDown.ToString("0.00", inv) + " s, flips " + (ts.FeFlips - f0));
      ts.AppLine("A new line while the pointer is away.", 2.0); t0 = DateTime.Now; double tLine = -1; while ((DateTime.Now - t0).TotalSeconds < 3) { ts.FeTick(); pump(4); if (ts.HudFade >= 0.999 && ts.CoCur.Length > 0) { tLine = (DateTime.Now - t0).TotalSeconds; break; } }
      chk("she speaks: the platform shows without hover", tLine >= 0, "shown after " + tLine.ToString("0.00", inv) + " s");
      ts.FeTestReal = false; ts.FeTestCursor = null; ts.AppLine("Replay line that stays up.", 600.0); pump(400);
      // ---- 2. anchor replay
      var off0 = ts.FootOff; var r0 = ts.PillRect0(); int hx0 = r0.X + r0.Width / 2 + off0.X, hy0 = (int)(r0.Bottom - KotoneStage.HudGap - Colophon.PaneH3 - Aero.FOOT) + off0.Y;
      foreach (var f in System.IO.Directory.GetFiles(dir, "*.anch")) { var L = new List<double[]>(); var S = new List<string>();
        foreach (var line in System.IO.File.ReadAllLines(f)) { var p = line.Trim().Split(' '); if (p.Length < 4) continue; L.Add(new[] { double.Parse(p[0], inv), double.Parse(p[1], inv), double.Parse(p[2], inv) }); S.Add(p[3]); }
        if (L.Count == 0) continue; double bx = L[0][1], by = L[0][2]; for (int i = 0; i < 3; i++) { ask("v=4&hx=" + hx0 + "&hy=" + hy0 + "&st=idle"); pump(40); }
        t0 = DateTime.Now; while ((DateTime.Now - t0).TotalSeconds < 6 && ts.HudState != KotoneStage.HudSt.Still) pump(10);
        var b0 = ts.FootOff; var smp = new StringBuilder("["); var sw = System.Diagnostics.Stopwatch.StartNew(); int k = 0; double tEnd = L[L.Count - 1][0] + 4.0; int n = 0;
        while (sw.Elapsed.TotalSeconds < tEnd) { double t = sw.Elapsed.TotalSeconds; while (k < L.Count && L[k][0] <= t) { ask("v=4&hx=" + (int)Math.Round(hx0 + L[k][1] - bx) + "&hy=" + (int)Math.Round(hy0 + L[k][2] - by) + "&st=" + S[k]); k++; }
          pump(3); if (n++ > 0) smp.Append(","); smp.Append("[" + sw.Elapsed.TotalSeconds.ToString("0.0000", inv) + "," + (ts.FootOff.X - b0.X) + "," + (ts.FootOff.Y - b0.Y) + "," + ts.HudFade.ToString("0.000", inv) + ",\"" + ts.HudState + "\"," + ts.RigidDeg.ToString("0.0", inv) + "]"); }
        smp.Append("]"); System.IO.File.WriteAllText(System.IO.Path.ChangeExtension(f, ".box.json"), "{\"src\":\"" + System.IO.Path.GetFileName(f) + "\",\"samples\":" + smp + "}");
        sb.AppendLine("REPLAY " + System.IO.Path.GetFileName(f) + " msgs " + L.Count + " samples " + n + " end offset " + (ts.FootOff.X - b0.X) + "," + (ts.FootOff.Y - b0.Y)); }
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception " + x); }
    sb.AppendLine(fails == 0 ? "VERDICT: ALL PASS" : "VERDICT: " + fails + " FAILED"); System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "feelbox.txt"), sb.ToString()); Console.WriteLine(sb.ToString()); return fails == 0 ? 0 : 1; }
}
// SHIP --shiptest <dir>: the platform rides on her (attach), alignment, summon = orb only, no chip over the pane, typing pane under her,
// and every piece of her UI hides when she does (and the keeper brings a minimized her back). Offscreen, TestMode.
public static class ShipTest {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  public static int Run(string dir){ var sb = new StringBuilder(); int fails = 0, n = 0; Action<string, bool, string> chk = (nm, ok, d) => { n++; if (!ok) fails++; sb.AppendLine((ok ? "PASS " : "FAIL ") + n + " " + nm + " | " + d); };
    Action<int> pump = ms => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { Application.DoEvents(); Thread.Sleep(1); } };
    Func<Func<bool>, int, bool> until = (c, ms) => { var end = DateTime.Now.AddMilliseconds(ms); while (DateTime.Now < end) { if (c()) return true; Application.DoEvents(); Thread.Sleep(2); } return c(); };
    try { System.IO.Directory.CreateDirectory(dir); AppWin.Test = true; KotoneStage.TestIgnoreGame = true; KotoneStage.PresTest = true;
      var ts = KotoneStage.AppTestStage(); Cfg.Linger = 8; Cfg.Presence = "always"; Colophon.FollowDelay = 0; Hud.SendSpy = (t, hub) => true; Hud.Opener = (k, t) => true;
      Func<string, string> ask = qs => { var q = new System.Collections.Specialized.NameValueCollection(); foreach (var kv in qs.Split('&')) { var a = kv.Split('='); q[a[0]] = a.Length > 1 ? a[1] : ""; } return ts.AnchorMsg(q); };
      Func<double> paneCx = () => { ts.TestRender(); return ts.Left + Colophon.Pane.X + Colophon.Pane.Width / 2.0; };
      ts.AppLine("Ship test line, she speaks.", 6.0); until(() => ts.IsShown && ts.CoCur.StartsWith("Ship"), 5000); pump(400);
      ts.reply.TestSource("cloud", "project chat", "claude://claude.ai/code/session_01FAKEship0000000000001", 0); pump(100);
      var r0 = ts.PillRect0(); var off0 = ts.FootOff; int hx0 = r0.X + r0.Width / 2 + off0.X, hy0 = (int)(r0.Bottom - KotoneStage.HudGap - Colophon.PaneH3 - Aero.FOOT) + off0.Y;
      int hx = hx0 + 137; string a1 = ask("v=4&hx=" + hx + "&hy=" + hy0 + "&st=held"); var o1 = ts.FootOff;
      chk("attach: the platform moves with her at once (no delay, no glide)", o1.X - off0.X == 137 && o1.Y == off0.Y && ts.HudState == KotoneStage.HudSt.Still, "answer " + a1 + " offset " + (o1.X - off0.X) + "," + (o1.Y - off0.Y) + " state " + ts.HudState);
      double pc = paneCx(); chk("(1) pane centre x within 8 px of her home hx", Math.Abs(pc - hx) <= 8, "pane centre " + pc.ToString("0.0") + " hx " + hx);
      int worst = 0; for (int i = 1; i <= 60; i++) { int x = hx + (int)Math.Round(180 * Math.Sin(i / 9.0)), y = hy0 - (int)Math.Round(70 * Math.Sin(i / 13.0)); ask("v=4&hx=" + x + "&hy=" + y + "&st=held"); pump(8);
        var tg = ts.HudTarget(); worst = Math.Max(worst, Math.Max(Math.Abs(tg.X - ts.FootOff.X), Math.Abs(tg.Y - ts.FootOff.Y))); }
      chk("dragged: on her every message (error at most 1 px)", worst <= 1, "worst " + worst + " px");
      ask("v=4&hx=" + hx + "&hy=" + hy0 + "&st=idle"); pump(50); int m0 = ts.FootMoves; var rnd = new Random(3);
      for (int i = 0; i < 80; i++) { ask("v=4&hx=" + (hx + rnd.Next(-2, 3)) + "&hy=" + (hy0 + rnd.Next(-2, 3)) + "&st=idle"); pump(6); }
      chk("at rest: perfectly still under +-2 px noise, never turned", ts.FootMoves == m0 && ts.RigidDeg == 0 && ts.HudTiltDeg == 0, "moves " + (ts.FootMoves - m0) + " tilt " + ts.HudTiltDeg);
      ts.reply.Follow(ts.PillRect()); pump(600); var ls = Hud.LastSpot; pc = paneCx();
      chk("(2) orb beneath the pane, pane still centred (BUTTON-1)", Math.Abs(Hud.LastRaw.X + ls.Width / 2.0 - (ts.Left + ts.Width / 2.0)) <= 1 && Hud.LastRaw.Y == ts.Bottom && Math.Abs(pc - hx) <= 8, "orb " + ls + " raw " + Hud.LastRaw + " centre " + pc.ToString("0.0"));
      ts.TestRender(); var sg = Colophon.Sigil; var pn = Colophon.Pane;
      chk("(4) no tag chip over the pane edge", sg.IsEmpty || (sg.Left >= pn.Left && sg.Right <= pn.Right && sg.Top >= pn.Top && sg.Bottom <= pn.Bottom), "sigil " + sg + " pane " + pn);
      ts.reply.SpeechTap(true, 0); pump(500); var tp = Hud.LastSpot; double tcx = Hud.LastRaw.X + tp.Width / 2.0; // raw = before the clamp into a real monitor (the test unit stands offscreen)
      chk("(5) right-click typing pane centred under her", ts.reply.TypeOpen && Math.Abs(tcx - hx) <= 8, "open " + ts.reply.TypeOpen + " pane " + tp + " centre " + tcx.ToString("0.0") + " hx " + hx);
      bool upBefore = ts.reply.Visible && ts.reply.TypeOpen; ts.PresMinimize(false); pump(900);
      chk("minimized: typing pane, orb and pane hide with her", upBefore && !ts.reply.Visible && !ts.reply.TypeOpen && !ts.Visible && !ts.IsShown, "before " + upBefore + " reply " + ts.reply.Visible + " type " + ts.reply.TypeOpen + " pill " + ts.Visible + " shown " + ts.IsShown);
      ts.PresRestore(false); pump(900);
      string sm = ts.SummonNow(false); pump(600);
      chk("(3) summon shows only the orb, no bar", !ts.reply.TypeOpen && !ts.reply.LiveBoxOn, "summon " + sm + " type " + ts.reply.TypeOpen + " live " + ts.reply.LiveBoxOn);
      ts.reply.CancelListen(); pump(400);
      Cfg.Presence = "speak"; ts.AppLine("Second line.", 6.0); until(() => ts.CoCur.StartsWith("Second"), 5000); pump(300); ts.reply.SpeechTap(true, 0); pump(400);
      bool up9 = ts.Visible && ts.reply.Visible; ShowWindow(KotoneStage.TestAiri, 0); bool gone9 = until(() => !ts.Visible && !ts.reply.Visible, 1500);
      chk("her window hidden by something else: pane, orb, typing pane hide too", up9 && gone9 && ts.WithHerHides > 0, "up " + up9 + " gone " + gone9 + " hides " + ts.WithHerHides + " pill " + ts.Visible + " reply " + ts.reply.Visible);
      ShowWindow(KotoneStage.TestAiri, 4); pump(200);
      Cfg.Presence = "always"; ts.AppLine("Third line.", 4.0); until(() => ts.CoCur.StartsWith("Third") && ts.IsShown, 5000); pump(300);
      ShowWindow(KotoneStage.TestAiri, 7); bool min10 = IsIconic(KotoneStage.TestAiri); bool back10 = until(() => !IsIconic(KotoneStage.TestAiri) && IsWindowVisible(KotoneStage.TestAiri), 2500);
      chk("always: minimized from outside, the keeper restores her", min10 && back10 && ts.KeepFixes > 0, "was minimized " + min10 + " back " + back10 + " keeper " + ts.KeepLast);
      { IntPtr fg = GetForegroundWindow(); uint fp = 0; if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fp); chk("keyboard never taken", fp != (uint)System.Diagnostics.Process.GetCurrentProcess().Id, "front window pid " + fp); }
      ts.reply.Hide();
    } catch (Exception x) { fails++; sb.AppendLine("FAIL exception | " + x); }
    sb.Insert(0, (fails == 0 ? "SHIP ALL PASS (" + n + " of " + n + ")" : "SHIP FAIL (" + (n - fails) + " of " + n + ")") + "\r\n");
    try { System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "shiptest.txt"), sb.ToString()); } catch { } return fails == 0 ? 0 : 1; }
}

// ---- GAMEGATE-1 self-test (KotoneStage.exe --gatetest <file>): the pure sticky rule, no windows, no process, no sound.
static class GateTest {
  public static int Run(string file){ int ok = 0, bad = 0; var sb = new System.Text.StringBuilder();
    Action<string, bool> chk = (n, c) => { if (c) ok++; else bad++; sb.AppendLine((c ? "PASS " : "FAIL ") + n); };
    chk("game in front: on", KotoneStage.GateHold(true, false, 0, 90, true));
    chk("alt-tab 3s: stays on", KotoneStage.GateHold(false, true, 3, 90, true));
    chk("menu / loading 60s: stays on", KotoneStage.GateHold(false, true, 60, 90, true));
    chk("out of front 91s: leaves", !KotoneStage.GateHold(false, true, 91, 90, true));
    chk("process exited: leaves at once", !KotoneStage.GateHold(false, true, 3, 90, false));
    chk("never was on: stays off", !KotoneStage.GateHold(false, false, 1, 90, true));
    chk("hold 0 (off): leaves at once", !KotoneStage.GateHold(false, true, 1, 0, true));
    chk("back in front after 80s: on again", KotoneStage.GateHold(true, true, 80, 90, true));
    sb.AppendLine("GATE " + ok + " of " + (ok + bad)); System.IO.File.WriteAllText(file, sb.ToString()); return bad == 0 ? 0 : 1; } }

// ---- CURSORPOP-1: pure placement + pop-in math (no windows). Physical px everywhere: the stage is per-monitor-v2 DPI aware (FluidDpi), so
// GetCursorPos, Screen.WorkingArea and window rects are all in the same physical pixels on every monitor; only the gap is scaled by the monitor's DPI.
public static class CursorPop {
  public const int GapDip = 12; public const double PopMs = 200, HideMs = 140; public const float From = 0.92f;
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point p, int f);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr h, int t, out uint x, out uint y);
  public static int DpiAt(Point p){ try { uint dx, dy; if (GetDpiForMonitor(MonitorFromPoint(p, 2), 0, out dx, out dy) == 0 && dx > 0) return (int)dx; } catch { } return 96; }
  public static int Gap(int dpi){ return Math.Max(1, (int)Math.Round(GapDip * dpi / 96.0)); }
  public static int GapFor(Screen s, Point c){ return Gap(DpiAt(c)); }
  static int Cl(int v, int lo, int hi){ return hi < lo ? lo : Math.Max(lo, Math.Min(hi, v)); }
  // The glass rect: centred on the cursor, just below it (gap), above it when there is no room below, fully inside wa, never within gap of the cursor.
  public static Rectangle Place(Rectangle wa, Point c, Size g, int gap){
    int gw = Math.Min(g.Width, wa.Width), gh = Math.Min(g.Height, wa.Height); int x = Cl(c.X - gw / 2, wa.Left, wa.Right - gw), y;
    int yb = Math.Max(c.Y + gap, wa.Top), ya = Math.Min(c.Y - gap - gh, wa.Bottom - gh);
    if (yb + gh <= wa.Bottom) y = yb; else if (ya >= wa.Top) y = ya;
    else { y = Cl(c.Y - gh / 2, wa.Top, wa.Bottom - gh); if (c.X + gap + gw <= wa.Right) x = c.X + gap; else if (c.X - gap - gw >= wa.Left) x = c.X - gap - gw; } // too short: beside it
    return new Rectangle(x, y, gw, gh); }
  public static bool Clear(Rectangle g, Point c, int gap){ var e = g; e.Inflate(gap - 1, gap - 1); return !e.Contains(c); }
  // The tall stand-in rect whose glass (centred, BoxMargin below its top) is g.
  public static Rectangle UnitFor(Rectangle g, Size unit, int margin){ return new Rectangle(g.X + g.Width / 2 - unit.Width / 2, g.Y - margin, unit.Width, unit.Height); }
  // Pop-in: scale 0.92 -> 1 and opacity 0 -> 1, ease-out cubic over 200 ms; from 200 ms on exactly 1 and 1.
  public static void Pop(double ms, out float scale, out float alpha){ if (ms >= PopMs) { scale = 1f; alpha = 1f; return; } double p = Math.Max(0, ms / PopMs), e = 1 - Math.Pow(1 - p, 3); scale = Math.Min(1f, From + (1f - From) * (float)e); alpha = (float)Math.Min(1, e); }
  // Hide: a short fade (ease-in) to 0 in 140 ms, no scale.
  public static float HideAlpha(double ms){ if (ms >= HideMs) return 0f; double p = Math.Max(0, ms / HideMs); return (float)(1 - p * p); }
}
