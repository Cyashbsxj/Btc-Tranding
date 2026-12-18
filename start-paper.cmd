@echo off
cd /d "%~dp0"
call "%~dp0start-validation.cmd"
powershell.exe -NoProfile -Command "try { Invoke-RestMethod 'http://127.0.0.1:8766/api/live-paper' -TimeoutSec 3 -ErrorAction Stop | Out-Null; Start-Process 'http://127.0.0.1:8766/' } catch { Start-Process -FilePath python -ArgumentList 'btc_quant_server.py','--open-browser' -WindowStyle Hidden -RedirectStandardError 'paper-worker.err' -ErrorAction Stop }"
if errorlevel 1 pause
