# Abre um programa numa área de trabalho Win32 separada e oculta (não aparece na tela do usuário).
# Uso: powershell -File desktop-oculto.ps1 -Exe <caminho> [-Desktop nome]
# Fica rodando até o programa terminar (o processo segura o handle da área de trabalho).
param([Parameter(Mandatory)] [string]$Exe, [string]$Desktop = "estudio-teste")

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class HiddenDesk {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct STARTUPINFO {
        public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateDesktop(string name, IntPtr dev, IntPtr mode, int flags, uint access, IntPtr sa);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool CreateProcess(string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, int flags,
        IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
}
"@

$desk = [HiddenDesk]::CreateDesktop($Desktop, [IntPtr]::Zero, [IntPtr]::Zero, 0, 0x10000000, [IntPtr]::Zero)
if ($desk -eq [IntPtr]::Zero) { throw "CreateDesktop falhou: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }
$si = New-Object HiddenDesk+STARTUPINFO
$si.cb = [Runtime.InteropServices.Marshal]::SizeOf($si)
$si.lpDesktop = "WinSta0\$Desktop"
$pi = New-Object HiddenDesk+PROCESS_INFORMATION
$ok = [HiddenDesk]::CreateProcess($Exe, "`"$Exe`"", [IntPtr]::Zero, [IntPtr]::Zero, $false, 0, [IntPtr]::Zero,
    (Split-Path $Exe), [ref]$si, [ref]$pi)
if (-not $ok) { throw "CreateProcess falhou: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }
Write-Output "PID $($pi.dwProcessId) na area de trabalho oculta '$Desktop'"
[void][HiddenDesk]::WaitForSingleObject($pi.hProcess, [uint32]::MaxValue)
