# Builds KotoneStage.exe (the glass box) with the C# compiler that ships with Windows. No SDK needed.
param([string]$Out = "$PSScriptRoot\KotoneStage.exe")
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$wpf = Join-Path (Split-Path $csc) 'WPF'
& $csc /nologo /nowarn:0108 /target:winexe /out:"$Out" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:System.Management.dll /r:"$wpf\UIAutomationClient.dll" /r:"$wpf\UIAutomationTypes.dll" /r:"$wpf\WindowsBase.dll" "$PSScriptRoot\KotoneStage.cs"
if ($LASTEXITCODE) { 'BUILD FAILED'; exit 1 }
"BUILD OK $Out"
