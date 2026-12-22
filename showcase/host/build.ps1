# Builds AnimaShowcase.exe, the window of the Animus app (C# 5, the csc that ships with Windows).
# Needs the WebView2 SDK dlls in lib\ (install.ps1 fetches them from nuget.org). The exe icon is anima.ico next to this file.
$ErrorActionPreference = 'Stop'
$d = $PSScriptRoot
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$out = "$d\AnimaShowcase.new.exe"
# The csc in .NET Framework is C# 5: no $"..", ?. or => members. Fail early with the line instead of a cryptic csc error.
$bad = Select-String -Path "$d\AnimaShowcase.cs" -Pattern '\$"|\?\.|=>|nameof\(' | Where-Object { $_.Line.TrimStart() -notmatch '^//' }
if ($bad) { $bad | ForEach-Object { "C# 6+ syntax at line $($_.LineNumber): $($_.Line.Trim())" }; throw 'AnimaShowcase.cs must stay C# 5' }
$icon = if (Test-Path "$d\anima.ico") { "/win32icon:$d\anima.ico" } else { $null }
& $csc /nologo /target:winexe /platform:x64 /optimize+ /out:$out $icon `
  /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll `
  /r:"$d\lib\Microsoft.Web.WebView2.Core.dll" /r:"$d\lib\Microsoft.Web.WebView2.WinForms.dll" "$d\AnimaShowcase.cs"
if ($LASTEXITCODE -ne 0) { throw "csc failed" }
Copy-Item "$d\lib\*.dll" $d -Force
Move-Item $out "$d\AnimaShowcase.exe" -Force
"built $d\AnimaShowcase.exe"
