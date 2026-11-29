param(
    [string]$Executable = (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Condominio.exe')
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) { throw 'Build the launcher before running this test.' }
$check = New-Object Diagnostics.Process
$check.StartInfo = New-Object Diagnostics.ProcessStartInfo
$check.StartInfo.FileName = $Executable
$check.StartInfo.Arguments = '--self-test'
$check.StartInfo.UseShellExecute = $false
$check.StartInfo.RedirectStandardOutput = $true
$check.StartInfo.RedirectStandardError = $true
try {
    $check.Start() | Out-Null
    if (-not $check.WaitForExit(15000)) { $check.Kill(); throw 'Launcher self-test timed out.' }
    $verification = $check.StandardOutput.ReadToEnd().Trim()
    if ($check.ExitCode -ne 0) { throw 'Launcher self-test failed.' }
} finally { $check.Dispose() }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Threading;
using System.Windows.Automation;
public static class CondominioWindowProbe {
    public static AutomationElement WaitForWindow(int processId, int timeout) {
        using (AutoResetEvent opened = new AutoResetEvent(false)) {
            AutomationElement found = null;
            AutomationEventHandler handler = delegate(object sender, AutomationEventArgs args) {
                try {
                    AutomationElement candidate = sender as AutomationElement;
                    if (candidate != null && candidate.Current.ProcessId == processId) {
                        found = candidate;
                        opened.Set();
                    }
                } catch (ElementNotAvailableException) { }
                  catch (ObjectDisposedException) { }
            };
            Automation.AddAutomationEventHandler(WindowPattern.WindowOpenedEvent, AutomationElement.RootElement, TreeScope.Children, handler);
            try {
                AutomationElement existing = AutomationElement.RootElement.FindFirst(TreeScope.Children,
                    new PropertyCondition(AutomationElement.ProcessIdProperty, processId));
                if (existing != null) found = existing;
                if (found == null && !opened.WaitOne(timeout)) throw new TimeoutException("Configuration window did not appear.");
                return found;
            } finally {
                Automation.RemoveAutomationEventHandler(WindowPattern.WindowOpenedEvent, AutomationElement.RootElement, handler);
            }
        }
    }
}
'@ -ReferencedAssemblies ([Windows.Automation.AutomationElement].Assembly.Location), ([Windows.Automation.AutomationEvent].Assembly.Location)
$window = New-Object Diagnostics.Process
$window.StartInfo = New-Object Diagnostics.ProcessStartInfo
$window.StartInfo.FileName = $Executable
$window.StartInfo.Arguments = '--configure'
$window.StartInfo.UseShellExecute = $false
try {
    $window.Start() | Out-Null
    $nativeWindow = [CondominioWindowProbe]::WaitForWindow($window.Id, 15000)
    if ($nativeWindow.Current.IsOffscreen -or $nativeWindow.Current.Name -ne 'Administrador Condominio') {
        throw 'Expected configuration window was not found.'
    }
    $editor = $nativeWindow.FindFirst([Windows.Automation.TreeScope]::Descendants,
        (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty), ([Windows.Automation.ControlType]::Edit)))
    if ($null -eq $editor) { throw 'Configuration URL input was not found.' }
    $save = $nativeWindow.FindFirst([Windows.Automation.TreeScope]::Descendants,
        (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), 'Guardar y abrir'))
    $cancel = $nativeWindow.FindFirst([Windows.Automation.TreeScope]::Descendants,
        (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), 'Salir'))
    foreach ($control in @($editor, $save, $cancel)) {
        if ($null -eq $control -or $control.Current.IsOffscreen -or -not $nativeWindow.Current.BoundingRectangle.Contains($control.Current.BoundingRectangle)) {
            throw 'A configuration control is missing or outside the visible window.'
        }
    }
    $title = $nativeWindow.Current.Name
    $window.Refresh()
    if (-not $window.CloseMainWindow() -or -not $window.WaitForExit(10000)) { throw 'Configuration window did not close cleanly.' }
    if ($window.ExitCode -ne 0) { throw 'Configuration window exited unsuccessfully.' }
    [pscustomobject]@{ SelfTest = $verification; ConfigurationWindow = $title; ConfigurationSmokeTest = 'passed'; VisibleControls = 3;
        BrowserStarted = $false; BackendStarted = $false; SettingsWritten = $false } | ConvertTo-Json
} finally {
    if (-not $window.HasExited) { $window.Kill(); $window.WaitForExit() }
    $window.Dispose()
}
