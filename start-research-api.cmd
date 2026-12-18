@echo off
cd /d "%~dp0"
python -B btc_research_api.py
if errorlevel 1 pause
