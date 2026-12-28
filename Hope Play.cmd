@echo off
cd /d "%~dp0"
if not exist node_modules\electron\dist\electron.exe call npm install
set ELECTRON_RUN_AS_NODE=
start "" node_modules\electron\dist\electron.exe .
