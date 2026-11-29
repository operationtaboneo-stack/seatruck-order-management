@echo off
REM Push kode lokal (src) ke Apps Script
cd /d "%~dp0"
echo === Push kode lokal (src) ke Apps Script ===
call clasp push -f
if errorlevel 1 (
  echo.
  echo GAGAL: perintah "clasp push -f" error. Periksa pesan di atas.
) else (
  echo.
  echo SELESAI.
)
pause
