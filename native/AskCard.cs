// AskCard (Dec 21): the whole question on the pop-up itself. Which chat and project it is from, Claude's full message, its choices,
// and a box to type the answer. Enter or Send sends exactly that to that chat (AskWindow.Send). SignCard: the user draws their
// signature for one document. Both appear without taking the focus; it is only taken when the user clicks into them.
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging; using System.Drawing.Text; using System.Linq; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Forms;

public static class Icy {
  public static readonly Color Ice = Color.FromArgb(0x4F, 0xA3, 0xE0), Ink = Color.FromArgb(0x1E, 0x29, 0x33), Dim = Color.FromArgb(0x55, 0x66, 0x75), Top = Color.White, Bot = Color.FromArgb(0xEC, 0xF5, 0xFC), Field = Color.FromArgb(0xFA, 0xFD, 0xFF);
  static string Fam(string a){ return new InstalledFontCollection().Families.Any(f => f.Name == a) ? a : "Segoe UI"; }
  static readonly string D = Fam("Segoe UI Variable Display"), T = Fam("Segoe UI Variable Text");
  public static Font Head(float s){ return new Font(D, s, FontStyle.Bold); } public static Font Body(float s, bool bold = false){ return new Font(T, s, bold ? FontStyle.Bold : FontStyle.Regular); }
  public static GraphicsPath Round(RectangleF r, float rad){ var p = new GraphicsPath(); float d = rad * 2; p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p; }
}

public class IcePill : Control { bool hov; public bool Primary; public string Act = "";
  public IcePill(string text, bool primary){ SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.SupportsTransparentBackColor, true); SetStyle(ControlStyles.Selectable, false); BackColor = Color.Transparent; Text = text; Primary = primary; Font = Icy.Body(11f, true); Cursor = Cursors.Hand; }
  public Size Fit(int maxW){ var s = TextRenderer.MeasureText(Text, Font, new Size(maxW - 32, 0), TextFormatFlags.WordBreak); return new Size(Math.Min(maxW, s.Width + 34), Math.Max(38, s.Height + 16)); }
  public void Up(){ OnMouseUp(new MouseEventArgs(MouseButtons.Left, 1, 4, 4, 0)); }
  protected override void OnMouseEnter(EventArgs e){ hov = true; Invalidate(); } protected override void OnMouseLeave(EventArgs e){ hov = false; Invalidate(); }
  protected override void OnPaint(PaintEventArgs e){ var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; var r = new RectangleF(1, 1, Width - 3, Height - 3);
    using (var p = Icy.Round(r, 11)) { bool pr = Primary && Enabled;
      if (pr) using (var b = new LinearGradientBrush(r, Color.FromArgb(0x6A, 0xB8, 0xF0), hov ? Color.FromArgb(0x3C, 0x92, 0xD2) : Icy.Ice, 90f)) g.FillPath(b, p); else using (var b = new SolidBrush(Color.FromArgb(hov ? 70 : 28, Icy.Ice))) g.FillPath(b, p);
      using (var pen = new Pen(pr ? Color.White : Color.FromArgb(160, Icy.Ice), 1.4f)) g.DrawPath(pen, p);
      TextRenderer.DrawText(g, Text, Font, Rectangle.Round(r), pr ? Color.White : Enabled ? Icy.Ink : Icy.Dim, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.WordBreak); } } }

public class GlassForm : Form {
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [StructLayout(LayoutKind.Sequential)] struct IMS { public int device, origin; } [DllImport("user32.dll")] static extern bool GetCurrentInputMessageSource(out IMS s);
  protected static bool HardwareKey(){ IMS s; return GetCurrentInputMessageSource(out s) && s.origin == 1; }   // 1 = a real device; keys injected by a program are not
  protected const int W = 760, In = 30; public Func<bool> RealClick = () => false; public int TopOffset = 18;
  public GlassForm(){ FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None; BackColor = Icy.Bot; DoubleBuffered = true; Text = "Animus needs you"; Location = new Point(-9000, -9000); }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80 | 0x8; c.ClassStyle |= 0x20000; return c; } }   // tool window, topmost, soft shadow
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override void OnPaintBackground(PaintEventArgs e){ var g = e.Graphics; using (var b = new LinearGradientBrush(new Rectangle(0, 0, Math.Max(1, Width), Math.Max(1, Height)), Icy.Top, Icy.Bot, 90f)) g.FillRectangle(b, ClientRectangle); g.SmoothingMode = SmoothingMode.AntiAlias;
    using (var p = Icy.Round(new RectangleF(1, 1, Width - 3, Height - 3), 20)) using (var pen = new Pen(Color.FromArgb(190, Icy.Ice), 2f)) g.DrawPath(pen, p); using (var p = Icy.Round(new RectangleF(12, 24, 4, Math.Max(20, Height - 48)), 2)) using (var b = new SolidBrush(Icy.Ice)) g.FillPath(b, p); }
  protected void Place(int h){ var s = Screen.PrimaryScreen.WorkingArea; h = Math.Min(h, s.Height - TopOffset - 10); Size = new Size(W, h); using (var p = Icy.Round(new RectangleF(0, 0, W, h), 21)) Region = new Region(p); SetWindowPos(Handle, new IntPtr(-1), s.X + (s.Width - W) / 2, s.Y + TopOffset, W, h, 0x10); Invalidate(true); }
  protected Label Lab(Font f, Color c){ var l = new Label { Font = f, ForeColor = c, BackColor = Color.Transparent, AutoSize = false, UseMnemonic = false }; Controls.Add(l); return l; }
  protected static int H(string s, Font f, int w){ return TextRenderer.MeasureText(s.Length == 0 ? " " : s, f, new Size(w, 0), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix).Height; }
}

public class AskCard : GlassForm {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, string l);
  readonly List<AskItem> items = new List<AskItem>(); readonly Dictionary<string, string> drafts = new Dictionary<string, string>(); int at; bool busy; string note = "";
  readonly Label chip, where, count, title, status; readonly RichTextBox msg; readonly TextBox answer; readonly Panel answerBack; readonly IcePill send, later, open, full, prev, next; bool showFull; readonly List<IcePill> opts = new List<IcePill>();
  public string Id = ""; public Action<string> OnRefuse; public Action<AskItem> OnOpen; public Action OnLater; public Action<string, string, AskItem, string, bool> OnResult;   // act, result, item, why, nothing left
  public Func<AskItem, string, bool, string[]> Sender = (it, a, pick) => { string w; string r = AskWindow.Send(it, a, pick, out w); return new[] { r, w }; };
  public AskCard(){
    chip = Lab(Icy.Body(9f, true), Color.White); chip.Text = "NEEDS YOU"; chip.BackColor = Icy.Ice; chip.TextAlign = ContentAlignment.MiddleCenter; where = Lab(Icy.Body(10.5f, true), Icy.Dim); where.AutoEllipsis = true; count = Lab(Icy.Body(10f), Icy.Dim); count.TextAlign = ContentAlignment.MiddleCenter;
    title = Lab(Icy.Head(16f), Icy.Ink); status = Lab(Icy.Body(10.5f), Icy.Dim);
    msg = new RichTextBox { ReadOnly = true, BorderStyle = BorderStyle.None, BackColor = Icy.Field, ForeColor = Icy.Ink, Font = Icy.Body(11f), ScrollBars = RichTextBoxScrollBars.Vertical, DetectUrls = false, TabStop = false }; Controls.Add(msg);
    answerBack = new Panel { BackColor = Color.FromArgb(0x8F, 0xC6, 0xEE) }; answer = new TextBox { Multiline = true, BorderStyle = BorderStyle.None, BackColor = Color.White, ForeColor = Icy.Ink, Font = Icy.Body(12f), ScrollBars = ScrollBars.None, AcceptsReturn = true }; answerBack.Controls.Add(answer); Controls.Add(answerBack);
    answer.HandleCreated += (s, e) => SendMessage(answer.Handle, 0x1501, (IntPtr)1, "Type your answer here"); answerBack.MouseDown += (s, e) => answer.Focus();
    answer.KeyDown += (s, e) => { if (e.KeyCode == Keys.Enter && !e.Shift) { e.SuppressKeyPress = true; if (HardwareKey()) Submit(answer.Text, false); else Refuse("That Enter did not come from your keyboard, so nothing was sent. Your text is still here: press Send."); } };
    answer.TextChanged += (s, e) => { if (Cur != null) drafts[Cur.Url] = answer.Text; send.Enabled = !busy && answer.Text.Trim().Length > 0; send.Invalidate(); };
    send = Pill("Send", true, () => Submit(answer.Text, false)); later = Pill("Later", false, () => { PutAway(false); if (OnLater != null) OnLater(); }); open = Pill("Open the chat", false, () => { if (Cur != null && OnOpen != null) OnOpen(Cur); });
    full = Pill("Full message", false, () => { showFull = !showFull; Fill(); });
    prev = Pill("\u2039", false, () => Turn(-1)); next = Pill("\u203a", false, () => Turn(1)); }
  IcePill Pill(string t, bool primary, Action a){ var p = new IcePill(t, primary); p.MouseUp += (s, e) => { if (e.Button != MouseButtons.Left || !p.Enabled || !p.ClientRectangle.Contains(e.Location)) return; if (busy) { Say("Still sending your answer. One moment\u2026"); return; } if (!RealClick()) { Refuse("That click did not come from your mouse, so nothing was done. Please click it again."); return; } a(); }; Controls.Add(p); return p; }
  AskItem Cur { get { return at >= 0 && at < items.Count ? items[at] : null; } }
  public bool HasDraft { get { return busy || drafts.Any(d => d.Value.Trim().Length > 0 && items.Any(i => i.Url == d.Key)); } }
  void Turn(int by){ if (items.Count < 2) return; at = (at + by + items.Count) % items.Count; note = ""; showFull = false; Fill(); }
  // for --test-card only: what is on the card, and a press that goes through the same checks as a mouse press
  public string Typed { get { return answer.Text; } set { answer.Text = value; } } public string Showing { get { return Cur == null ? "" : Cur.Chat; } } public string Note { get { return status.Text; } }
  public void Press(string pill){ foreach (var p in Controls.OfType<IcePill>()) if (p.Text == pill && p.Enabled) { p.Up(); return; } }
  void Refuse(string s){ if (OnRefuse != null) OnRefuse(s); Say(s); }
  void Say(string s){ note = s; Arrange(); }
  // A new request never touches what is on the screen: its questions join as "2 of 2". Only a card that was already put away starts empty.
  public void Begin(string id){ Id = id; live.Add(id); if (!Visible && !HasDraft) { items.Clear(); at = 0; note = ""; } }
  public bool Has(string need){ return items.Any(i => i.Need == need); }
  public string[] Needs { get { return items.Select(i => i.Need).Distinct().ToArray(); } }
  readonly HashSet<string> live = new HashSet<string>();   // requests that still want their questions shown
  public void PutAway(bool all){ if (all) live.Clear(); else foreach (var n in Needs) live.Remove(n); Hide(); }
  public void Drop(string need){ live.Remove(need); var cur = Cur; if (busy || cur == null) return; string d; items.RemoveAll(i => i.Need == need && !(drafts.TryGetValue(i.Url, out d) && d.Trim().Length > 0)); if (items.Count == 0) { Hide(); return; } int k = items.IndexOf(cur); at = k >= 0 ? k : 0; if (k < 0) { note = ""; Fill(); } else Arrange(); }
  public void Put(AskItem it){ if (it.Need.Length > 0 && !live.Contains(it.Need)) return; int i = items.FindIndex(x => x.Url == it.Url && x.Chat == it.Chat); if (i >= 0) { if (busy || (i == at && items[i].Text == it.Text && items[i].Err == it.Err && items[i].Plain == it.Plain)) return; items[i] = it; if (i != at) return; } else items.Add(it); if (items.Count == 1 || i >= 0) Fill(); else Arrange(); if (!Visible) { Show(); Arrange(); } }
  void Fill(){ var it = Cur; if (it == null) return; chip.Text = "NEEDS YOU"; foreach (var o in opts) { Controls.Remove(o); o.Dispose(); } opts.Clear();
    if (it.Err.Length == 0) foreach (var o in it.Options) { string v = o; bool pick = it.Card; opts.Add(Pill(v, !pick && v == "Yes", () => Submit(v, pick))); }
    where.Text = it.Where; bool err = it.Err.Length > 0; bool plain = !err && it.Plain.Length > 0; title.Text = err ? "I could not read this question" : plain ? it.Head : it.Question.Length > 0 ? (it.Question.Length > 260 ? it.Question.Substring(0, 257) + "\u2026" : it.Question) : "It did not ask a question. It left this for you to read";
    msg.Text = err ? "What went wrong: " + it.Err + "." : plain && !showFull ? it.Plain + (it.Question.Length > 0 ? "\n\nIn its own words: \u201C" + it.Question + "\u201D" : "") : it.Text; full.Visible = plain; full.Text = showFull ? "Short version" : "Full message"; msg.SelectionStart = 0; msg.ScrollToCaret(); string d; answer.Text = drafts.TryGetValue(it.Url, out d) ? d : ""; answer.SelectionStart = answer.TextLength; Arrange(); }
  void Arrange(){ var it = Cur; if (it == null) return; SuspendLayout(); int w = W - 2 * In, y = 22; bool err = it.Err.Length > 0, many = items.Count > 1;
    chip.SetBounds(In, y, 88, 24); int nav = many ? 150 : 0; where.SetBounds(In + 98, y + 2, w - 98 - nav, 22); prev.Visible = next.Visible = count.Visible = many; if (many) { prev.SetBounds(W - In - 146, y - 6, 36, 34); count.Text = (at + 1) + " of " + items.Count; count.SetBounds(W - In - 108, y - 2, 68, 26); next.SetBounds(W - In - 38, y - 6, 36, 34); } y += 36;
    int th = H(title.Text, title.Font, w - 8); title.SetBounds(In - 3, y, w + 6, th + 4); y += th + 10;
    bool showMsg = err || it.Plain.Length > 0 || it.Text != it.Question; msg.Visible = showMsg; if (showMsg) { int mh = Math.Min(Math.Max(30, H(msg.Text, msg.Font, w - 30) + 14), Math.Max(120, Screen.PrimaryScreen.WorkingArea.Height - 520)); msg.SetBounds(In, y, w, mh); y += mh + 12; }
    int x = In, row = 0; foreach (var o in opts) { var s = o.Fit(w); if (x > In && x + s.Width > In + w) { x = In; y += row + 8; row = 0; } o.SetBounds(x, y, s.Width, s.Height); o.Enabled = !busy; x += s.Width + 8; row = Math.Max(row, s.Height); } if (opts.Count > 0) y += row + 12;
    answerBack.Visible = send.Visible = !err; if (!err) { int ah = Math.Min(150, Math.Max(50, H(answer.Text + "x", answer.Font, w - 130) + 24)); answerBack.SetBounds(In, y, w - 96, ah); answer.SetBounds(2, 2, w - 100, ah - 4); answer.ReadOnly = busy; send.SetBounds(In + w - 86, y, 86, Math.Min(ah, 50)); send.Enabled = !busy && answer.Text.Trim().Length > 0; y += ah + 10; }
    status.Text = note.Length > 0 ? note : err ? "" : "Enter sends it to this chat. Nothing is sent until you do."; var os = open.Fit(200); var ls = later.Fit(120); later.SetBounds(In + w - ls.Width, y, ls.Width, 38); open.SetBounds(later.Left - os.Width - 8, y, os.Width, 38); int left = open.Left; if (full.Visible) { var fs = full.Fit(170); full.SetBounds(open.Left - fs.Width - 8, y, fs.Width, 38); left = full.Left; }
    int sw = left - In - 8, sh = status.Text.Length > 0 ? H(status.Text, status.Font, sw) : 0; status.SetBounds(In - 2, y + (sh > 26 ? 0 : 8), sw, Math.Max(24, sh + 4)); y += Math.Max(38, sh + 12) + 20;
    ResumeLayout(); if (IsHandleCreated) Place(y); }
  public void Shift(int top){ if (top != TopOffset) { TopOffset = top; if (Visible) Arrange(); } }
  void Submit(string text, bool pick){ var it = Cur; text = text.Trim(); if (busy) { Say("Still sending your answer. One moment\u2026"); return; } if (text.Length == 0) { Say("Type your answer first, then press Enter or Send."); return; } if (it == null) { Refuse("There is no question on this card any more, so nothing was sent."); return; } busy = true; Say("Sending to " + it.Chat + "\u2026");
    var t = new Thread(() => { var r = Sender(it, text, pick); try { BeginInvoke((Action)(() => { busy = false;
        if (r[0] == "ok") { drafts.Remove(it.Url); items.Remove(it); if (at >= items.Count) at = 0; bool done = items.Count == 0; if (done) { chip.Text = "SENT"; note = ""; answer.Text = ""; status.Text = "Sent to " + it.Chat + "."; var bye = new System.Windows.Forms.Timer { Interval = 1800 }; bye.Tick += (s2, e2) => { bye.Dispose(); if (items.Count == 0) Hide(); }; bye.Start(); } else { note = "Sent to " + it.Chat + ". Next one:"; Fill(); } if (OnResult != null) OnResult(pick ? "pick" : "answer", "ok", it, r[1], done); }
        else { note = r[1].Substring(0, 1).ToUpper() + r[1].Substring(1) + (r[1].EndsWith(".") ? "" : "."); if (r[0] == "changed") { string keep = answer.Text; drafts[it.Url] = keep; Fill(); } else Arrange(); if (OnResult != null) OnResult(pick ? "pick" : "answer", r[0], it, r[1], false); } })); } catch { } });
    t.SetApartmentState(ApartmentState.MTA); t.IsBackground = true; t.Start(); }
}

public class SignCard : GlassForm {
  readonly Label chip, where, title, hint; readonly Pad pad; readonly PictureBox page; readonly IcePill sign, clear, no; public Action<string, string> OnDone; string outFile;
  class Pad : Control { public readonly List<List<PointF>> Lines = new List<List<PointF>>(); public event Action Changed;
    public Pad(){ DoubleBuffered = true; BackColor = Color.White; Cursor = Cursors.Cross; }
    protected override void OnMouseDown(MouseEventArgs e){ if (e.Button == MouseButtons.Left) Lines.Add(new List<PointF> { e.Location }); } protected override void OnMouseMove(MouseEventArgs e){ if (e.Button == MouseButtons.Left && Lines.Count > 0) { Lines[Lines.Count - 1].Add(e.Location); Invalidate(); if (Changed != null) Changed(); } }
    public void Ink(Graphics g, float k){ g.SmoothingMode = SmoothingMode.AntiAlias; using (var p = new Pen(Color.FromArgb(0x12, 0x1E, 0x4A), 2.6f * k) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }) foreach (var l in Lines) if (l.Count > 1) g.DrawLines(p, l.Select(q => new PointF(q.X * k, q.Y * k)).ToArray()); }
    protected override void OnPaint(PaintEventArgs e){ using (var pen = new Pen(Color.FromArgb(0x8F, 0xC6, 0xEE), 2f)) { e.Graphics.DrawRectangle(pen, 1, 1, Width - 3, Height - 3); e.Graphics.DrawLine(pen, 24, Height - 34, Width - 24, Height - 34); } Ink(e.Graphics, 1); } }
  public SignCard(){ chip = Lab(Icy.Body(9f, true), Color.White); chip.Text = "SIGN HERE"; chip.BackColor = Icy.Ice; chip.TextAlign = ContentAlignment.MiddleCenter; where = Lab(Icy.Body(10.5f, true), Icy.Dim); title = Lab(Icy.Head(16f), Icy.Ink); hint = Lab(Icy.Body(10.5f), Icy.Dim); page = new PictureBox { SizeMode = PictureBoxSizeMode.Zoom, BackColor = Color.White }; Controls.Add(page); pad = new Pad(); Controls.Add(pad);
    sign = Btn("Sign it", true, () => { Save(); Finish("ok"); }); clear = Btn("Clear", false, () => { pad.Lines.Clear(); pad.Invalidate(); sign.Enabled = false; sign.Invalidate(); }); no = Btn("Not now", false, () => Finish("later")); pad.Changed += () => { if (!sign.Enabled) { sign.Enabled = true; sign.Invalidate(); } }; }
  IcePill Btn(string t, bool p, Action a){ var b = new IcePill(t, p); b.MouseUp += (s, e) => { if (e.Button == MouseButtons.Left && b.Enabled && b.ClientRectangle.Contains(e.Location)) { if (RealClick()) a(); else hint.Text = "That click did not come from your mouse, so nothing was signed."; } }; Controls.Add(b); return b; }
  public void Ask(string head, string from, string preview, string sigOut){ outFile = sigOut; pad.Lines.Clear(); title.Text = head; where.Text = from; hint.Text = "The blue box on the page is where it goes. Draw with your mouse. It is used once, for this document only.";
    using (var f = Image.FromFile(preview)) { var old = page.Image; page.Image = new Bitmap(f); if (old != null) old.Dispose(); }
    int w = W - 2 * In, y = 22; chip.SetBounds(In, y, 88, 24); where.SetBounds(In + 98, y + 2, w - 98, 22); y += 36; int th = H(title.Text, title.Font, w); title.SetBounds(In - 3, y, w + 6, th + 4); y += th + 10;
    int ph = Math.Min(page.Image.Height * w / page.Image.Width, Math.Max(200, Screen.PrimaryScreen.WorkingArea.Height - 460)); page.SetBounds(In, y, w, ph); y += ph + 12; pad.SetBounds(In, y, w, 150); y += 160; hint.SetBounds(In - 2, y, w, 24); y += 30;
    var s1 = sign.Fit(200); sign.Enabled = false; sign.SetBounds(In, y, s1.Width, 40); clear.SetBounds(sign.Right + 8, y, clear.Fit(200).Width, 40); no.SetBounds(clear.Right + 8, y, no.Fit(200).Width, 40); y += 62; if (!Visible) Show(); Place(y); pad.Invalidate(); }
  void Save(){ float x0 = pad.Lines.SelectMany(l => l).Min(p => p.X) - 4, y0 = pad.Lines.SelectMany(l => l).Min(p => p.Y) - 4, x1 = pad.Lines.SelectMany(l => l).Max(p => p.X) + 4, y1 = pad.Lines.SelectMany(l => l).Max(p => p.Y) + 4; const float k = 3; using (var b = new Bitmap((int)((x1 - x0) * k), (int)((y1 - y0) * k), PixelFormat.Format32bppArgb)) { using (var g = Graphics.FromImage(b)) { g.Clear(Color.Transparent); g.TranslateTransform(-x0 * k, -y0 * k); pad.Ink(g, k); } b.Save(outFile, ImageFormat.Png); } }
  void Finish(string r){ pad.Lines.Clear(); Hide(); if (OnDone != null) OnDone(r, title.Text); }
}
