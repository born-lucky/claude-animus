using System; using System.Text; using System.Runtime.InteropServices;
public struct NR { public int l,t,r,b; }
public static class NeedW {
  public delegate bool CB(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(CB c, IntPtr p);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out NR r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  public static IntPtr Find(string part){ IntPtr found = IntPtr.Zero; EnumWindows((h,p)=>{ if(!IsWindowVisible(h)) return true; var s=new StringBuilder(512); GetWindowText(h,s,512); if(s.Length>0 && s.ToString().IndexOf(part, StringComparison.OrdinalIgnoreCase)>=0){ found=h; return false; } return true; }, IntPtr.Zero); return found; }
  public static void Force(IntPtr h){ ShowWindow(h, 9); keybd_event(0x12,0,0,UIntPtr.Zero); keybd_event(0x12,0,2,UIntPtr.Zero); SetWindowPos(h,new IntPtr(-1),0,0,0,0,0x0003); SetWindowPos(h,new IntPtr(-2),0,0,0,0,0x0003); BringWindowToTop(h); SetForegroundWindow(h); }
}

