@echo off
REM Double-click to start Jarvis. Put a shortcut to this file in shell:startup to start it with Windows.
cd /d "%~dp0"
call .venv\Scripts\activate.bat
python -m jarvis
pause
