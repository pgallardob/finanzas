param(
    [string]$Destination = (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Condominio.exe')
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $Destination) { throw 'Destination already exists. No existing executable was overwritten.' }
if (-not (Test-Path -LiteralPath (Split-Path -Parent $Destination) -PathType Container)) { throw 'Destination directory must already exist.' }
$compiler = @("$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe", "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe") |
    Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $compiler) { throw 'The Windows .NET Framework C# compiler is unavailable.' }
$temporaryRoot = Join-Path ([IO.Path]::GetTempPath()) 'CondominioLauncher'
[IO.Directory]::CreateDirectory($temporaryRoot) | Out-Null
$buildDirectory = Join-Path $temporaryRoot ('condominio-launcher-build-' + [Guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($buildDirectory) | Out-Null
$iconPath = Join-Path $buildDirectory 'Condominio.ico'
$executable = Join-Path $buildDirectory 'Condominio.exe'
try {
    Add-Type -AssemblyName System.Drawing
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CondominioNativeIcon {
    [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr handle);
}
'@
    $bitmap = New-Object Drawing.Bitmap 64, 64
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $background = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(30, 58, 95))
    $building = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(248, 250, 252))
    $window = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(59, 130, 246))
    $accent = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(245, 158, 11))
    $handle = [IntPtr]::Zero
    try {
        $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $graphics.Clear([Drawing.Color]::Transparent)
        $graphics.FillEllipse($background, 0, 0, 64, 64)
        $graphics.FillRectangle($building, 12, 25, 16, 28)
        $graphics.FillRectangle($building, 31, 12, 21, 41)
        foreach ($x in @(35, 44)) { foreach ($y in @(18, 29, 40)) { $graphics.FillRectangle($window, $x, $y, 5, 6) } }
        foreach ($y in @(31, 42)) { $graphics.FillRectangle($window, 17, $y, 6, 6) }
        $graphics.FillRectangle($accent, 8, 53, 48, 4)
        $handle = $bitmap.GetHicon()
        $icon = [Drawing.Icon]::FromHandle($handle)
        $stream = [IO.File]::Create($iconPath)
        try { $icon.Save($stream) } finally { $stream.Dispose(); $icon.Dispose() }
    } finally {
        if ($handle -ne [IntPtr]::Zero) { [CondominioNativeIcon]::DestroyIcon($handle) | Out-Null }
        $graphics.Dispose(); $bitmap.Dispose(); $background.Dispose(); $building.Dispose(); $window.Dispose(); $accent.Dispose()
    }
    & $compiler /nologo /target:winexe /platform:anycpu /optimize+ /debug- /codepage:65001 `
        "/out:$executable" "/win32icon:$iconPath" "/win32manifest:$(Join-Path $PSScriptRoot 'launcher.manifest')" `
        /reference:System.Windows.Forms.dll /reference:System.Drawing.dll (Join-Path $PSScriptRoot 'CondominioLauncher.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed.' }
    $process = New-Object Diagnostics.Process
    $process.StartInfo = New-Object Diagnostics.ProcessStartInfo
    $process.StartInfo.FileName = $executable
    $process.StartInfo.Arguments = '--self-test'
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    try {
        $process.Start() | Out-Null
        if (-not $process.WaitForExit(15000)) { $process.Kill(); throw 'Launcher self-test timed out.' }
        $verification = $process.StandardOutput.ReadToEnd().Trim()
        if ($process.ExitCode -ne 0) { throw 'Launcher self-test failed; no desktop executable was installed.' }
    } finally { $process.Dispose() }
    [IO.File]::Copy($executable, $Destination, $false)
    [pscustomobject]@{ Destination = $Destination; Bytes = (Get-Item -LiteralPath $Destination).Length;
        Sha256 = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash.ToLowerInvariant(); SelfTest = $verification } | ConvertTo-Json
} finally {
    foreach ($file in @($iconPath, $executable)) { if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) } }
    if ([IO.Directory]::Exists($buildDirectory)) { [IO.Directory]::Delete($buildDirectory) }
}
