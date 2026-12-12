@echo off
cd /d "%~dp0"
start "" http://localhost:8100/
"%ProgramFiles%\nodejs\node.exe" server\server.js
pause
