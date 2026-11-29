@echo off
REM Simpan perubahan kode ke GitHub (git add + commit + push)
cd /d "%~dp0"
echo === Simpan perubahan ke GitHub ===
echo.
git status --short
echo.
set "PESAN="
set /p PESAN=Tulis keterangan perubahan (contoh: tambah fitur tiket):
if "%PESAN%"=="" (
  echo.
  echo DIBATALKAN: keterangan perubahan wajib diisi.
  pause
  exit /b 1
)
git add -A
git commit -m "%PESAN%"
if errorlevel 1 (
  echo.
  echo Tidak ada perubahan baru untuk disimpan, atau commit gagal. Periksa pesan di atas.
  pause
  exit /b 1
)
git push
if errorlevel 1 (
  echo.
  echo GAGAL: perintah "git push" error. Periksa koneksi internet / login GitHub di atas.
) else (
  echo.
  echo SELESAI. Perubahan sudah tersimpan di GitHub.
  echo Jangan lupa jalankan push.bat lalu Deploy - New version di Apps Script agar web ikut berubah.
)
pause
