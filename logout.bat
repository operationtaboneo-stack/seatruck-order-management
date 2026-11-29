@echo off
REM Logout akun Google (clasp)
cd /d "%~dp0"
echo === Logout akun Google (clasp) ===
call clasp logout
if errorlevel 1 (
  echo.
  echo GAGAL: perintah "clasp logout" error. Periksa pesan di atas.
) else (
  echo.
  echo SELESAI.
)
pause
