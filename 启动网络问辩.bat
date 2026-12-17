@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONNOUSERSITE=1
set PYTHONUTF8=1
if not exist "frontend\dist-student\practice.html" goto build
goto python
:build
pushd frontend
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto fail
call npm.cmd run build:student
if errorlevel 1 goto fail
popd
:python
if exist ".venv\Scripts\python.exe" (
 ".venv\Scripts\python.exe" -c "import fastapi,uvicorn,pypdfium2,docx,httpx,openpyxl" >nul 2>&1
 if not errorlevel 1 goto launch
)
where uv >nul 2>&1
if errorlevel 1 goto pip
uv venv --python 3.12 .venv
if errorlevel 1 goto fail
uv pip install --python ".venv\Scripts\python.exe" -r requirements.txt
if errorlevel 1 goto fail
goto launch
:pip
where python >nul 2>&1
if errorlevel 1 goto fail
python -m venv .venv
if errorlevel 1 goto fail
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto fail
:launch
".venv\Scripts\python.exe" -m app.practice_launch %*
if errorlevel 1 goto fail
exit /b 0
:fail
echo 启动失败。请查看上方信息，并核对 Python 3.12 或 uv 与依赖安装状态。
if /i not "%~1"=="--check" pause
exit /b 1
