@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONNOUSERSITE=1
set PYTHONHOME=
set PYTHONPATH=
if not exist "runtime\python.exe" goto fail
"runtime\python.exe" -B -X utf8 -m app.practice_launch %*
if errorlevel 1 goto fail
exit /b 0
:fail
echo 请先将学生版完整解压到本机文件夹。若缺少组件，请查看上方信息。
if /i not "%~1"=="--check" pause
exit /b 1
