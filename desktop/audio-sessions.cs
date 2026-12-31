using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Collections.Generic;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, [MarshalAs(UnmanagedType.Interface)] out IMMDevice device);
  [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, [MarshalAs(UnmanagedType.Interface)] out IMMDevice device);
  [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
  [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.Interface)] out object iface);
  [PreserveSig] int OpenPropertyStore(int stgmAccess, out IntPtr properties);
  [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  [PreserveSig] int GetState(out int state);
}

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
  [PreserveSig] int GetAudioSessionControl(IntPtr audioSessionGuid, uint streamFlags, [MarshalAs(UnmanagedType.Interface)] out object sessionControl);
  [PreserveSig] int GetSimpleAudioVolume(IntPtr audioSessionGuid, uint streamFlags, [MarshalAs(UnmanagedType.Interface)] out object audioVolume);
  [PreserveSig] int GetSessionEnumerator([MarshalAs(UnmanagedType.Interface)] out IAudioSessionEnumerator sessionEnum);
  [PreserveSig] int RegisterSessionNotification(IntPtr sessionNotification);
  [PreserveSig] int UnregisterSessionNotification(IntPtr sessionNotification);
  [PreserveSig] int RegisterDuckNotification([MarshalAs(UnmanagedType.LPWStr)] string sessionId, IntPtr duckNotification);
  [PreserveSig] int UnregisterDuckNotification(IntPtr duckNotification);
}

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
  [PreserveSig] int GetCount(out int sessionCount);
  [PreserveSig] int GetSession(int sessionCount, [MarshalAs(UnmanagedType.Interface)] out IAudioSessionControl2 session);
}

[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  [PreserveSig] int GetState(out int state);
  [PreserveSig] int GetDisplayName(out IntPtr name);
  [PreserveSig] int SetDisplayName(IntPtr value, ref Guid eventContext);
  [PreserveSig] int GetIconPath(out IntPtr path);
  [PreserveSig] int SetIconPath(IntPtr value, ref Guid eventContext);
  [PreserveSig] int GetGroupingParam(out Guid groupingId);
  [PreserveSig] int SetGroupingParam(ref Guid groupingId, ref Guid eventContext);
  [PreserveSig] int RegisterAudioSessionNotification(IntPtr newNotifications);
  [PreserveSig] int UnregisterAudioSessionNotification(IntPtr newNotifications);
  [PreserveSig] int GetSessionIdentifier(out IntPtr retVal);
  [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr retVal);
  [PreserveSig] int GetProcessId(out uint retVal);
  [PreserveSig] int IsSystemSoundsSession();
  [PreserveSig] int SetDuckingPreference(bool optOut);
}

public class AudioSessions {
  public static string GetString() {
    var result = new List<string>();
    try {
      var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
      IMMDevice device;
      if (enumerator.GetDefaultAudioEndpoint(0, 0, out device) != 0) return "";
      Guid iid = typeof(IAudioSessionManager2).GUID;
      object obj;
      if (device.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0) return "";
      var mgr = (IAudioSessionManager2)obj;
      IAudioSessionEnumerator sessions;
      if (mgr.GetSessionEnumerator(out sessions) != 0) return "";
      int count;
      sessions.GetCount(out count);
      for (int i = 0; i < count; i++) {
        IAudioSessionControl2 c;
        if (sessions.GetSession(i, out c) != 0) continue;
        int state;
        c.GetState(out state);
        uint pid;
        c.GetProcessId(out pid);
        bool sys = c.IsSystemSoundsSession() == 0;
        string name = "";
        try { name = Process.GetProcessById((int)pid).ProcessName; } catch {}
        result.Add(string.Format("{0}|{1}|{2}|{3}", name, pid, state, sys ? "sys" : "app"));
      }
    } catch {}
    return string.Join(";", result.ToArray());
  }
}
