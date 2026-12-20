@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0" || goto fail
set "PYTHONNOUSERSITE=1"
set "PYTHONHOME="
set "PYTHONPATH="
if not exist "runtime\python.exe" goto fail
if not exist "runtime\python312._pth" goto fail
if not exist "runtime\python312.dll" goto fail
if not exist "runtime\vcruntime140.dll" goto fail
if not exist "runtime\vcruntime140_1.dll" goto fail
if /i "%~1"=="--check" goto check
"runtime\python.exe" -I -B -X utf8 -m app.practice_launch %*
if errorlevel 1 goto fail
exit /b 0
:check
"runtime\python.exe" -I -B -X utf8 -m app.portable_check
if errorlevel 1 goto fail
exit /b 0
:fail
echo 请在 Windows 10/11 x64 电脑上完整解压到短路径，再运行环境自检。
if /i not "%~1"=="--check" pause
exit /b 1
