@echo off
REM Login ke akun Google (clasp)
cd /d "%~dp0"
echo === Login ke akun Google (clasp) ===
call clasp login
if errorlevel 1 (
  echo.
  echo GAGAL: perintah "clasp login" error. Periksa pesan di atas.
) else (
  echo.
  echo SELESAI.
)
pause
