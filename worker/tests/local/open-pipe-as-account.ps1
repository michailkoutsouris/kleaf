# Opens the local connector's named pipe the way the bridge opens it and prints, on one
# line, who tried and what happened. With KORVIN_SECOND_ACCOUNT and its password set it
# tries as that local account, signed in as if at this computer; with -Self, as the account
# running this script. For tests/local/mcp-windows-pipe.test.ts.
param([Parameter(Mandatory = $true)][string]$Pipe, [switch]$Self)
$ErrorActionPreference = "Stop"

Add-Type -ReferencedAssemblies System.Core -TypeDefinition @'
using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class PipeClient {
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool LogonUser(string user, string domain, string password, int type, int provider, out SafeAccessTokenHandle token);

  // The bridge's hello with no token, then the app's first line.
  public static string Open(string pipe) {
    string who = WindowsIdentity.GetCurrent().Name;
    try {
      using (NamedPipeClientStream client = new NamedPipeClientStream(".", pipe, PipeDirection.InOut, PipeOptions.None, TokenImpersonationLevel.Identification)) {
        client.Connect(5000);
        try {
          byte[] hello = Encoding.ASCII.GetBytes("{\"token\":\"\"}\n");
          client.Write(hello, 0, hello.Length);
        } catch (IOException) {
          // Closed already: what the pipe's owner said first is still there to read.
        }
        return who + " connected: " + new StreamReader(client).ReadLine();
      }
    } catch (UnauthorizedAccessException) {
      return who + " was denied";
    } catch (Exception error) {
      return who + " failed: " + error.GetType().Name + ": " + error.Message;
    }
  }

  public static string OpenAs(string user, string password, string pipe) {
    SafeAccessTokenHandle token;
    // An interactive logon (2): that person signed in at this computer.
    if (!LogonUser(user, ".", password, 2, 0, out token)) return "logon failed: Windows error " + Marshal.GetLastWin32Error();
    string result = "nothing ran";
    WindowsIdentity.RunImpersonated(token, () => { result = Open(pipe); });
    return result;
  }
}
'@

if ($Self) { [Console]::Out.WriteLine([PipeClient]::Open($Pipe)) }
else { [Console]::Out.WriteLine([PipeClient]::OpenAs($env:KORVIN_SECOND_ACCOUNT, $env:KORVIN_SECOND_ACCOUNT_PASSWORD, $Pipe)) }
