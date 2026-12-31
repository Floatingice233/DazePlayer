param([string]$TopFile = '')
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class TbLayout {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWndParent, EnumProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public static string Get() {
    IntPtr tray = FindWindow("Shell_TrayWnd", null);
    if (tray == IntPtr.Zero) return null;
    RECT tr; GetWindowRect(tray, out tr);
    var items = new List<string>();
    EnumChildWindows(tray, (h, l) => {
      if (!IsWindowVisible(h)) return true;
      var cls = new StringBuilder(128); GetClassName(h, cls, 128);
      RECT r; GetWindowRect(h, out r);
      int w = r.Right - r.Left, hgt = r.Bottom - r.Top;
      if (w > 20 && hgt > 20) items.Add(string.Format("{0}|{1},{2},{3},{4}", cls, r.Left, r.Top, r.Right, r.Bottom));
      return true;
    }, IntPtr.Zero);
    return string.Format("{0},{1},{2},{3};{4}", tr.Left, tr.Top, tr.Right, tr.Bottom, string.Join(";", items));
  }
}
public class TopKeeper {
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")] public static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
  [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  public static void Raise(long h) {
    if (h == 0 || !IsWindow(new IntPtr(h))) return;
    IntPtr tray = FindWindow("Shell_TrayWnd", null);
    if (tray != IntPtr.Zero) SetWindowLongPtr(new IntPtr(h), -8, tray);
    SetWindowPos(new IntPtr(h), new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0040);
  }
  public static void Hide(long h) {
    if (h == 0 || !IsWindow(new IntPtr(h))) return;
    ShowWindow(new IntPtr(h), 0);
  }
}
"@
try { Add-Type -Path (Join-Path $PSScriptRoot "audio-sessions.cs") } catch {}
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
  function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
  }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  while ($true) {
    $sessions = @()
    try {
      foreach ($s in $mgr.GetSessions()) {
        try {
          $info = $s.GetPlaybackInfo()
          $sessions += [pscustomobject]@{
            app = [string]$s.SourceAppUserModelId
            status = [string]$info.PlaybackStatus
          }
        } catch {}
      }
    } catch {}
    $tb = $null
    try { $tb = [TbLayout]::Get() } catch {}
    $audio = ""
    try { $audio = [AudioSessions]::GetString() } catch {}
    [pscustomobject]@{ sessions = $sessions; audio = $audio; taskbar = $tb } | ConvertTo-Json -Compress -Depth 4
    if ($TopFile) {
      try {
        if (Test-Path -LiteralPath $TopFile) {
          $st = Get-Content -LiteralPath $TopFile -Raw -ErrorAction Stop | ConvertFrom-Json
          if ($st -and $st.hwnd) {
            if ($st.show) { [TopKeeper]::Raise([long]$st.hwnd) } else { [TopKeeper]::Hide([long]$st.hwnd) }
          }
        }
      } catch {}
    }
    Start-Sleep -Milliseconds 500
  }
} catch {
  [pscustomobject]@{ error = [string]$_.Exception.Message; sessions = @(); audio = ""; taskbar = $null } | ConvertTo-Json -Compress -Depth 4
  exit 1
}
