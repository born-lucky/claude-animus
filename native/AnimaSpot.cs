// AnimaSpot: an empty, invisible, click-through window titled "Anima spot" (bin\AnimaSpot.exe).
// KotoneStage places the glass box under the window it calls the stage; the Anima avatar app then stands on the box.
// This stand-in gives the stage that window without any other app. Started by scripts\watchdog.ps1.
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

class AnimaSpot : Form
{
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
    AnimaSpot()
    {
        Text = "Anima spot"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual; Left = -32000; Top = -32000; Width = 10; Height = 10;
    }
    protected override CreateParams CreateParams
    {
        get
        {
            var c = base.CreateParams;
            c.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x8000000;   // layered, click-through, tool window, never activates
            return c;
        }
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); SetLayeredWindowAttributes(Handle, 0, 0, 2); }   // fully see-through
    [STAThread]
    static void Main()
    {
        bool fresh; var m = new Mutex(true, "Local\\AnimaSpot", out fresh);
        if (!fresh) return;
        Application.Run(new AnimaSpot());
        GC.KeepAlive(m);
    }
}
