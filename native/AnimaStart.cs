// Starts one of Anima's background programs without showing a window:  AnimaStart.exe watchdog | bridge | voice
// (The small .vbs starters did this before, but Windows no longer always has VBScript.)
using System; using System.Diagnostics; using System.IO;
static class AnimaStart {
  static int Main(string[] a) {
    string root = Path.GetDirectoryName(Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location));
    string what = a.Length > 0 ? a[0] : "watchdog", sys = Environment.SystemDirectory, exe, args;
    Directory.CreateDirectory(Path.Combine(root, "logs"));
    if (what == "watchdog") { exe = Path.Combine(sys, @"WindowsPowerShell\v1.0\powershell.exe"); args = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"" + root + "\\scripts\\watchdog.ps1\""; }
    else if (what == "bridge") { exe = Path.Combine(sys, "cmd.exe"); args = "/c node \"" + root + "\\bridge.mjs\" >> logs\\bridge.log 2>&1"; }
    else if (what == "voice") { exe = Path.Combine(root, @".venv\Scripts\pythonw.exe"); args = "\"" + root + "\\voice_server.py\""; }
    else return 2;
    try { Process.Start(new ProcessStartInfo(exe, args) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true }); return 0; }
    catch (Exception e) { File.AppendAllText(Path.Combine(root, @"logs\start.log"), DateTime.Now + " " + what + ": " + e.Message + "\r\n"); return 1; }
  }
}
