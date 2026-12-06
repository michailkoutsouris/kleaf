# Makes a named pipe under the local connector's name before the app does, one anyone may
# open, and prints who made it, then what the first client to connect sent in five seconds.
# With KORVIN_SECOND_ACCOUNT and its password set it makes the pipe as that local account;
# with -Self, as the account running this script; with -Closed, as that account and open to
# nobody but Windows itself. For tests/local/mcp-windows-pipe.test.ts.
param([Parameter(Mandatory = $true)][string]$Pipe, [switch]$Self, [switch]$Closed)
$ErrorActionPreference = "Stop"

Add-Type -ReferencedAssemblies System.Core -TypeDefinition @'
using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class PipeSquatter {
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool LogonUser(string user, string domain, string password, int type, int provider, out SafeAccessTokenHandle token);

  public static string Serve(string pipe, bool closed) {
    WindowsIdentity me = WindowsIdentity.GetCurrent();
    PipeSecurity open = new PipeSecurity();
    if (closed) {
      open.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
    } else {
      open.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.WorldSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
      open.AddAccessRule(new PipeAccessRule(me.User, PipeAccessRights.FullControl, AccessControlType.Allow));
    }
    // An administrator's pipe would otherwise belong to the Administrators group.
    open.SetOwner(me.User);
    using (NamedPipeServerStream server = new NamedPipeServerStream(pipe, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 0, 0, open)) {
      Console.Out.WriteLine(me.Name + " listening");
      Console.Out.Flush();
      IAsyncResult coming = server.BeginWaitForConnection(null, null);
      if (!coming.AsyncWaitHandle.WaitOne(120000)) return me.Name + " saw no client";
      server.EndWaitForConnection(coming);
      byte[] sent = new byte[4096];
      int got = 0;
      try {
        IAsyncResult reading = server.BeginRead(sent, 0, sent.Length, null, null);
        if (reading.AsyncWaitHandle.WaitOne(5000)) got = server.EndRead(reading);
      } catch (IOException) {
        // The client left without a word.
      }
      return me.Name + " was sent " + got + " bytes: " + Encoding.ASCII.GetString(sent, 0, got).Trim();
    }
  }

  public static string ServeAs(string user, string password, string pipe) {
    SafeAccessTokenHandle token;
    // An interactive logon (2): that person signed in at this computer.
    if (!LogonUser(user, ".", password, 2, 0, out token)) return "logon failed: Windows error " + Marshal.GetLastWin32Error();
    string result = "nothing ran";
    WindowsIdentity.RunImpersonated(token, () => { result = Serve(pipe, false); });
    return result;
  }
}
'@

if ($Self -or $Closed) { [Console]::Out.WriteLine([PipeSquatter]::Serve($Pipe, $Closed.IsPresent)) }
else { [Console]::Out.WriteLine([PipeSquatter]::ServeAs($env:KORVIN_SECOND_ACCOUNT, $env:KORVIN_SECOND_ACCOUNT_PASSWORD, $Pipe)) }
