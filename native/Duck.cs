using System; using System.IO; using System.Runtime.InteropServices; using System.Collections.Generic;
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"),ComImport] class MMDE6{}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDE6{int a(); int GetDefaultAudioEndpoint(int f,int r,out IMMD6 d);}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMD6{int Activate(ref Guid i,int c,IntPtr p,[MarshalAs(UnmanagedType.IUnknown)] out object o);}
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IASM6{int a();int b();int GetSessionEnumerator(out IASE6 e);}
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IASE6{int GetCount(out int c);int GetSession(int i,out IASC6 s);}
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IASC6{int a();int b();int c();int d();int e();int f();int g();int h();int i();int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);int GetProcessId(out uint p);}
[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISAV{int SetMasterVolume(float v,ref Guid g);int GetMasterVolume(out float v);}
// Duck.exe down <level> : lowers every other app's volume (saves the old levels)
// Duck.exe up           : restores them. AIRI and the voice server are left alone.
public static class Duck {
  static string State = Path.Combine(Path.GetTempPath(),"kotone-duck-state.txt");
  static string[] Keep = {"airi","pythonw","python","ClaudePointer"};
  public static void Main(string[] a){ string mode=a.Length>0?a[0]:"down"; if(mode=="down" && File.Exists(State)) return; float level=a.Length>1?float.Parse(a[1],System.Globalization.CultureInfo.InvariantCulture):0.25f;
    var e=(IMMDE6)new MMDE6(); IMMD6 d; e.GetDefaultAudioEndpoint(0,1,out d); var g=typeof(IASM6).GUID; object o; d.Activate(ref g,23,IntPtr.Zero,out o); IASE6 en; ((IASM6)o).GetSessionEnumerator(out en); int n; en.GetCount(out n);
    var saved=new Dictionary<string,float>(); if(mode=="up" && File.Exists(State)) foreach(var l in File.ReadAllLines(State)){ var p=l.Split('\t'); if(p.Length==2) saved[p[0]]=float.Parse(p[1],System.Globalization.CultureInfo.InvariantCulture); }
    var outLines=new List<string>(); var empty=Guid.Empty;
    for(int i=0;i<n;i++){ IASC6 s; en.GetSession(i,out s); uint pid; s.GetProcessId(out pid); if(pid==0) continue; string name=""; try{ name=System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; }catch{ continue; }
      if(Array.IndexOf(Keep,name)>=0) continue; string id; s.GetSessionInstanceIdentifier(out id); var v=(ISAV)s; float cur; v.GetMasterVolume(out cur);
      if(mode=="down"){ outLines.Add(id+"\t"+cur.ToString(System.Globalization.CultureInfo.InvariantCulture)); v.SetMasterVolume(cur*level,ref empty); }
      else if(saved.ContainsKey(id)) v.SetMasterVolume(saved[id],ref empty); }
    if(mode=="down" && !File.Exists(State)) File.WriteAllLines(State,outLines.ToArray()); else if(mode=="up" && File.Exists(State)) File.Delete(State);
  } }

