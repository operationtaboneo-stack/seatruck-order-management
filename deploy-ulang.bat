@echo off
REM Picu ulang publikasi GitHub Pages (mis. saat Actions merah tanpa ada perubahan kode)
cd /d "%~dp0"
echo === Picu ulang publikasi GitHub Pages ===
echo.
git commit --allow-empty -m "Picu ulang publikasi GitHub Pages"
if errorlevel 1 (
  echo.
  echo GAGAL: commit error. Periksa pesan di atas.
  pause
  exit /b 1
)
git push
if errorlevel 1 (
  echo.
  echo GAGAL: perintah "git push" error. Periksa koneksi internet / login GitHub di atas.
) else (
  echo.
  echo SELESAI. Publikasi dipicu ulang. Lihat hasilnya di tab Actions di GitHub (tunggu 1-2 menit).
)
pause
