# Small window helpers for the apps video, with no mouse or keyboard input:
#   win.ps1 find <processId>    prints the process's main window handle (0 when none yet)
#   win.ps1 close <processId>   asks its window to close (WM_CLOSE), as the window's X button does
#   win.ps1 rect <processId>    prints the window's position and size in screen pixels
#   win.ps1 show <processId>    shows the app's hidden window on the small recording monitor (\\.\DISPLAY2, or
#                               any monitor that is not the main one), filling its work area, without activating
#                               it; prints the handle (0 when the window isn't made yet). Never touches the main monitor.
param([string]$what, [int]$processId)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class DemoWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  public static IntPtr MainWindow(uint want, bool hiddenToo) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
      if (p == want && (hiddenToo || IsWindowVisible(h)) && GetWindowTextLength(h) > 0) { found = h; return false; } return true; }, IntPtr.Zero);
    return found;
  }
}
"@
# screen pixels, not the scaled ones a program unaware of display scaling would see
[void][DemoWin]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
$h = [DemoWin]::MainWindow([uint32]$processId, $what -eq "show")
switch ($what) {
  "find" { [int64]$h }
  "close" { if ($h -ne [IntPtr]::Zero) { [void][DemoWin]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) } }
  "show" {
    if ($h -eq [IntPtr]::Zero) { 0; break }
    Add-Type -AssemblyName System.Windows.Forms
    $small = [System.Windows.Forms.Screen]::AllScreens | Where-Object { -not $_.Primary } | Sort-Object { $_.DeviceName -ne "\\.\DISPLAY2" } | Select-Object -First 1
    if (-not $small) { throw "No second monitor: the demo window is only ever shown on the small recording monitor." }
    $a = $small.WorkingArea
    # HWND_TOP, SWP_NOACTIVATE (0x10) | SWP_SHOWWINDOW (0x40): shown and on top there, focus stays where it is
    # twice: moving between monitors with different display scaling makes the app rescale itself once
    foreach ($i in 1..2) {
      [void][DemoWin]::SetWindowPos($h, [IntPtr]::Zero, $a.X, $a.Y, $a.Width, $a.Height, 0x0010 -bor 0x0040)
      Start-Sleep -Milliseconds 150
    }
    [int64]$h
  }
  "rect" { $r = New-Object DemoWin+RECT; [void][DemoWin]::GetWindowRect($h, [ref]$r); "$($r.L) $($r.T) $($r.R - $r.L) $($r.B - $r.T)" }
}
