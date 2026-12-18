@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$port=8767; try { $h=Invoke-RestMethod -Uri ('http://127.0.0.1:'+$port+'/health') -TimeoutSec 2 -ErrorAction Stop; if ($h.service -eq 'btc-frozen-parity/1') {exit 0}; exit 1 } catch {}; if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {exit 1}; Start-Process -FilePath python -ArgumentList '-B','btc_frozen_parity.py' -WindowStyle Hidden -ErrorAction Stop"

