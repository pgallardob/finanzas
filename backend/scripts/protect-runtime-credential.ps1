param([Parameter(Mandatory = $true)][string]$Path, [switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'Credential file is missing.' }
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
$system = New-Object Security.Principal.SecurityIdentifier 'S-1-5-18'
if (-not $VerifyOnly) {
    if ((Get-Item -LiteralPath $Path).Length -ne 0) { throw 'Only a newly reserved empty credential file may be protected.' }
    $security = New-Object Security.AccessControl.FileSecurity
    $security.SetAccessRuleProtection($true, $false)
    $security.SetOwner($identity)
    foreach ($principal in @($identity, $system)) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule $principal, 'FullControl', 'Allow'
        $security.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $Path -AclObject $security
}
$actual = Get-Acl -LiteralPath $Path
$rules = $actual.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
if (-not $actual.AreAccessRulesProtected -or @($rules | Where-Object {
    $_.IsInherited -or $_.IdentityReference.Value -notin @($identity.Value, $system.Value)
}).Count -ne 0) { throw 'Private credential ACL verification failed.' }
