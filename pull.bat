@echo off
REM Pull kode dari Apps Script ke lokal (src)
cd /d "%~dp0"
echo === Pull kode dari Apps Script ke lokal (src) ===
call clasp pull
if errorlevel 1 (
  echo.
  echo GAGAL: perintah "clasp pull" error. Periksa pesan di atas.
) else (
  echo.
  echo SELESAI.
)
pause
