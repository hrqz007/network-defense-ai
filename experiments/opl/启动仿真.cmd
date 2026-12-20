@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "NODE_OPTIONS="
set "NODE_PATH="
set "OPL_FILE=%~f1"
set "OPL_HOME=%~dp0"
echo 网络问辩   /   本地独立仿真
echo 仅在本机运行，不使用 API。请等待三组试验完成。
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $file=$env:OPL_FILE; if(-not $file){Add-Type -AssemblyName System.Windows.Forms; $box=New-Object Windows.Forms.OpenFileDialog; $box.Filter='Packet Tracer (*.pkt)|*.pkt'; if($box.ShowDialog() -ne 'OK'){exit 0}; $file=$box.FileName}; $report= & (Join-Path $env:OPL_HOME 'runtime\node.exe') (Join-Path $env:OPL_HOME 'workflow.cjs') $file; if($LASTEXITCODE -ne 0){exit 2}; Invoke-Item -LiteralPath $report"
if errorlevel 1 pause
endlocal