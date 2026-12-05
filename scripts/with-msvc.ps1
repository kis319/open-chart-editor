<#
  Visual Studio の C++ ビルド環境（link.exe・Windows SDK の場所）を読み込んでから、渡したコマンドを実行する。
  Rust が Visual Studio 2026 を自動で見つけられない環境のための補助。
  例: powershell -File scripts/with-msvc.ps1 npm run tauri dev
#>
$ErrorActionPreference = "Stop"
$vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) { throw "Visual Studio が見つかりません（vswhere.exe がありません）。C++ によるデスクトップ開発を入れてください。" }
$env:Path = (Split-Path $vswhere) + ";" + $env:Path
$vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vsPath) { throw "C++ のビルドツールが入った Visual Studio が見つかりません。" }
Import-Module (Join-Path $vsPath "Common7\Tools\Microsoft.VisualStudio.DevShell.dll")
Enter-VsDevShell -VsInstallPath $vsPath -SkipAutomaticLocation -DevCmdArguments "-arch=x64 -host_arch=x64" | Out-Null
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
if (Test-Path $cargoBin) { $env:Path = "$cargoBin;$env:Path" }
if ($args.Count -eq 0) { return }
$command = $args[0]
$rest = @($args | Select-Object -Skip 1)
& $command @rest
exit $LASTEXITCODE
