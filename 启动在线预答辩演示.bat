@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set NDA_PREP_HOME=1
call "启动教师管理演示.bat" %*
