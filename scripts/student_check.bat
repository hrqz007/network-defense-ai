@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
call "启动网络问辩.bat" --check
set "result=%errorlevel%"
if /i not "%~1"=="--quiet" pause
exit /b %result%
