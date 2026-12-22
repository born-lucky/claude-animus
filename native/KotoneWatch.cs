// KotoneWatch: reads new Claude replies from the Claude app window (accessibility tree) and has
// Kotone say them, for chats that have no Claude Code hook on this PC (claude.ai chats, cloud sessions,
// project chats). It reads the Claude desktop app and a claude.ai tab showing in Edge or Chrome.
// No AI, no tokens: it only reads what is already on screen. Turn it off on the settings page
// ("Read chats on screen", settings.json reader.enabled).
using System;using System.Collections.Generic;using System.Diagnostics;using System.IO;using System.Net;using System.Text;using System.Threading;using System.Windows.Automation;

static class KotoneWatch {
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);   // the pop-up card's own background page is disabled: never read it aloud
  class Ctx { public int last; public int pendN; public string pend=""; public int stable; public int seenTick; }
  class F { public bool web; public string title="", feed="", head; public int n=-1; public AutomationElement art; }
  static string Dir = Root();
  static string Root(){ string b=AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\','/'); return Path.GetFileName(b).ToLower()=="bin" ? Path.GetDirectoryName(b) : b; }
  static bool On(){ try{ var m=System.Text.RegularExpressions.Regex.Match(File.ReadAllText(Path.Combine(Dir,"settings.json")), "\"reader\"\\s*:\\s*\\{[^{}]*\"enabled\"\\s*:\\s*(true|false)"); return !m.Success || m.Groups[1].Value=="true"; }catch{ return true; } }
  static Dictionary<string,Ctx> ctxs = new Dictionary<string,Ctx>();
  static HashSet<string> said = new HashSet<string>();
  static int tick; static bool dump;
  const string CR = "Claude responded:";
  static void Log(string m){ try{ Directory.CreateDirectory(Path.Combine(Dir,"logs")); File.AppendAllText(Path.Combine(Dir,"logs","watch.log"), DateTime.Now.ToString("HH:mm:ss")+" "+m+"\r\n"); }catch{} }
  static Condition P(string s){ return new PropertyCondition(AutomationElement.LocalizedControlTypeProperty, s); }

  static void Main(string[] a){
    dump = a.Length>0 && a[0]=="--dump";
    if(dump){ Scan(); return; }
    bool created; var mx=new Mutex(true,"KotoneWatchOnce",out created); if(!created) return;
    Log("watch started");
    while(true){
      try{ if(On()) Scan(); }catch(Exception e){ Log("err "+e.Message); }
      Thread.Sleep(1500);
    }
  }

  static void Scan(){
    tick++;
    var pids=new HashSet<int>(); foreach(var p in Process.GetProcessesByName("claude")){ pids.Add(p.Id); p.Dispose(); } var edge=new HashSet<int>(); foreach(var p in Process.GetProcessesByName("msedge")){ edge.Add(p.Id); p.Dispose(); } foreach(var p in Process.GetProcessesByName("chrome")){ edge.Add(p.Id); p.Dispose(); }
    if(pids.Count==0&&edge.Count==0) return;
    var cr=new CacheRequest(); cr.Add(AutomationElement.NameProperty); cr.Add(AutomationElement.LocalizedControlTypeProperty); cr.Add(AutomationElement.ProcessIdProperty);
    var done=new HashSet<string>(); var sw=Stopwatch.StartNew();
    using(cr.Activate()){
      var wins=AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition);
      foreach(AutomationElement w in wins){
        string wn=w.Cached.Name??""; bool web=false; if(!pids.Contains(w.Cached.ProcessId)){ if(!edge.Contains(w.Cached.ProcessId)||wn.IndexOf(" - Claude")<0||!IsWindowEnabled(new IntPtr(w.Current.NativeWindowHandle))) continue; web=true; }
        var els=w.FindAll(TreeScope.Descendants, new OrCondition(P("feed"),P("heading"),P("article"),P("main")));
        string title=""; var feeds=new List<F>(); F cur=null;
        foreach(AutomationElement e in els){
          string t=e.Cached.LocalizedControlType, n=e.Cached.Name??"";
          if(t=="heading"){
            if(n.StartsWith(CR)||n.StartsWith("You said:")){ if(cur!=null&&cur.art!=null&&cur.head==null) cur.head=n; }
            else if(n.Length>0 && (cur==null||cur.art==null)) title=n;
            else if(n.Length>0) title=n;
          }
          else if(t=="main"){ title=""; }
          else if(t=="feed"){ cur=new F{title=title,feed=n}; feeds.Add(cur); }
          else if(t=="article"&&cur!=null){ int k; if(n.StartsWith("Message ")&&int.TryParse(n.Substring(8).Split(' ')[0],out k)&&k>=cur.n){ cur.n=k; cur.art=e; cur.head=null; } }
        }
        foreach(var f in feeds){ if(f.art==null) continue; if(web){ string tt=wn.Substring(0,wn.IndexOf(" - Claude")).Trim(); if(tt.Length>0) f.title=tt; } else if(f.title==""){ int d=wn.IndexOf(" \u2014 Claude"); f.title=d>0?wn.Substring(0,d):wn; } f.web=web; string key=f.feed+"|"+f.title; if(!done.Add(key)) continue;
          if(dump){ Console.WriteLine(key+" last="+f.n+" head="+f.head+" :: "+Clean(Text(f.art),f.head)); continue; }
          Handle(key,f,w); }
      }
    }
    if(dump) Console.WriteLine("scan ms="+sw.ElapsedMilliseconds);
  }

  static string Text(AutomationElement art){
    var sb=new StringBuilder();
    foreach(AutomationElement t in art.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text))){ sb.Append(t.Cached.Name).Append(' '); }
    return sb.ToString().Trim();
  }
  static string Norm(string s){ return s.Replace('\u2019','\'').Replace('\u2018','\'').Replace('\u201C','"').Replace('\u201D','"'); }
  static string Clean(string text,string head){
    if(!text.StartsWith(CR)) return "";
    string s=text.Substring(CR.Length).Trim();
    string h=(head!=null&&head.StartsWith(CR))?head.Substring(CR.Length).Trim().TrimEnd('\u2026').Trim():"";
    if(h.Length>0 && s.Length>=h.Length && Norm(s).StartsWith(Norm(h))){ string rest=s.Substring(h.Length).Trim().TrimStart('\u2026',' '); if(rest.Length>0) s=rest; int again=Norm(s).IndexOf(Norm(h)); if(again>0 && again<600) s=s.Substring(again); }
    s=System.Text.RegularExpressions.Regex.Replace(s, @"\s+(?:\d+\s*[smhd]\s+ago|just now|now)\s+(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, .*$", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();
    s=System.Text.RegularExpressions.Regex.Replace(s, @"\s+(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, \w+ \d+, \d{4} at \d+:\d+ [AP]M$", "").Trim();
    return s;
  }

  static bool Done(AutomationElement a){ try{ foreach(AutomationElement b in a.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button))){ if((b.Cached.Name??"")=="Copy") return true; } }catch{} return false; }
  static void Handle(string key,F f,AutomationElement w){
    Ctx c;
    if(!ctxs.TryGetValue(key,out c) || c.seenTick<tick-1 || f.n>c.last+3){ c=new Ctx{last=f.n,seenTick=tick}; ctxs[key]=c; return; }
    c.seenTick=tick;
    if(f.n<=c.last) return;
    string text=Text(f.art);
    if(!text.StartsWith(CR)){ c.last=f.n; c.pendN=0; return; }
    if(c.pendN==f.n && c.pend==text) c.stable++; else { c.pendN=f.n; c.pend=text; c.stable=0; }
    if(c.stable<2) return;
    if(f.web && !Done(f.art)){ c.stable=0; return; }   // claude.ai shows Copy only when the reply is complete
    c.last=f.n;
    string body=Clean(text,f.head);
    if(body.Length<2) return;
    if(!said.Add(key+"|"+body)) return;
    if(SpokeItself(f.title)){ Log("skip (chat spoke itself) "+key+" #"+f.n); return; }
    bool ok=Say(body,f.title);
    Log((ok?"said ":"FAILED ")+key+" #"+f.n+" :: "+(body.Length>80?body.Substring(0,80):body));
  }

  // A chat that speaks by itself (hooks or say.ps1) logs its name in logs\origins.log; do not say it twice.
  static HashSet<string> used=new HashSet<string>();
  static bool SpokeItself(string title){
    try{
      var lines=File.ReadAllLines(Path.Combine(Dir,"logs","origins.log")); var now=DateTime.Now;
      for(int i=lines.Length-1;i>=0&&i>=lines.Length-25;i--){
        string l=lines[i]; int b=l.IndexOf(" {"); if(b<0) continue;
        DateTime t; if(!DateTime.TryParse(l.Substring(0,b),out t)) continue;
        double age=(now-t).TotalSeconds; if(age<0) age+=86400; if(age>180) break;
        if(l.Contains("\"name\":\""+title.Replace("\\","\\\\").Replace("\"","\\\"")+"\"") && used.Add(l)) return true;  // one spoken line covers one posted message
      }
    }catch{}
    return false;
  }

  static string J(string s){ var sb=new StringBuilder("\""); foreach(char ch in s){ if(ch=='"'||ch=='\\') sb.Append('\\').Append(ch); else if(ch<32) sb.Append(' '); else if(ch>126) sb.Append("\\u"+((int)ch).ToString("x4")); else sb.Append(ch);} return sb.Append('"').ToString(); }
  static bool Say(string text,string from){
    try{
      string body="{\"text\":"+J(text)+",\"source\":{\"entry\":\"cloud-chat\",\"cwd\":"+J("cloud:"+from+"|")+"}}";
      var rq=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:8765/say"); rq.Method="POST"; rq.ContentType="application/json; charset=utf-8"; rq.Timeout=3000; rq.Proxy=null;
      var bytes=Encoding.UTF8.GetBytes(body); using(var st=rq.GetRequestStream()) st.Write(bytes,0,bytes.Length);
      using(var rs=(HttpWebResponse)rq.GetResponse()) return (int)rs.StatusCode<300;
    }catch(Exception e){ Log("say err "+e.Message); return false; }
  }
}