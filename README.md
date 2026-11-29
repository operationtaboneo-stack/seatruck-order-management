# Seatruck Order Management

Aplikasi web (Google Apps Script + Google Sheet) untuk mengatur order seatruck dengan 4 role:

| Role | Fitur |
|---|---|
| **Semua role** | **Dashboard** ringkasan (KPI, grafik 7 hari, gauge, hitung mundur keberangkatan/war), pencarian menu cepat (Ctrl K) |
| **Admin** | Kelola user (tambah, edit, reset password, aktif/nonaktif, hapus), jenis order + field dinamis per jenis, rute & site |
| **Operation** | Jadwal rutin (template), generate perjalanan, edit perjalanan (waktu buka/expire/war, slot, catatan), tambah slot, tambah penumpang (walk-in), keluarkan order, **cetak manifest perjalanan (PDF/PNG)**, batalkan perjalanan, rute & site, **pengantaran di site** (sesi, sesi rutin, persetujuan mendadak, terbitkan & cetak daftar) |
| **Customer (Fleet)** | Lihat jadwal, buat order, **unduh tiket (PDF/PNG)**, batalkan order sendiri (sampai jam berangkat), ajukan pengantaran ke fleet lain (terencana / mendadak), lacak kiriman & barang masuk, notifikasi |
| **Seatruck (Kru)** | Daftar tugas antar barang/orang per hari, tandai Diambil / Diantar / Gagal, cetak daftar, notifikasi |

Semua waktu memakai **WITA (Asia/Makassar)**.

**Alamat web:** https://operationtaboneo-stack.github.io/seatruck-order-management/
(tampilan di GitHub Pages, server di Google Apps Script). Link Apps Script `/exec` lama tetap bisa dipakai.

## Struktur folder

```
login.bat / push.bat / pull.bat / logout.bat   perintah clasp (Apps Script)
simpan.bat                                     simpan perubahan ke GitHub (commit + push)
deploy-ulang.bat                               picu ulang publikasi GitHub Pages tanpa perubahan kode
.clasp.json                                    Script ID + rootDir "src"
.gitignore / .gitattributes                    pengaturan Git
assets/                                        ikon aplikasi (favicon) & manifest
pages.config.json                              URL API Apps Script (/exec) untuk tampilan GitHub Pages
tools/build-pages.js                           membangun _site/index.html dari src/ untuk GitHub Pages
.github/workflows/pages.yml                    GitHub Actions: build + publikasi GitHub Pages setiap push ke main
src/
  Bootstrap.js      bundle data per role untuk client
  appsscript.json   manifest (timezone, web app)
  Config.js         konstanta, admin awal, struktur sheet
  Db.js             akses sheet & utilitas tanggal
  Auth.js           login, sesi, hash password
  Setup.js          setup(), trigger harian, menu spreadsheet
  Admin.js          user, jenis order, field dinamis
  Master.js         rute & site
  Schedule.js       template, generate perjalanan, edit/batal perjalanan
  Orders.js         aturan order customer, walk-in, pembatalan
  Notifications.js  notifikasi in-app
  Dashboard.js      data ringkasan dashboard per role
  Delivery.js       pengantaran barang antar fleet di site
  Code.js           doGet() + doPost() (API JSON untuk GitHub Pages) + router API
  Index.html / Css.html / Script.html   tampilan web app
```

## Langkah pemasangan

1. **Aktifkan Apps Script API** (sekali saja): buka https://script.google.com/home/usersettings lalu aktifkan *Google Apps Script API*.
2. Jalankan **`login.bat`**: browser terbuka, login dengan akun Google pemilik spreadsheet.
3. Jalankan **`push.bat`** untuk mengunggah isi folder `src` ke Apps Script.
   > `push` menimpa semua file di project Apps Script dengan isi folder `src`.
4. Buka spreadsheet → **Extensions → Apps Script**, pilih fungsi **`setup`** lalu klik **Run** dan izinkan akses.
   Setup akan:
   - membuat sheet `Users, OrderTypes, OrderTypeFields, Routes, Templates, Trips, Orders, Notifications`
   - membuat admin awal **`admin`** (hanya jika belum ada). Password diambil dari *Script Property* `INITIAL_ADMIN_PASSWORD` (Project Settings → Script Properties) atau dibuat acak dan **ditampilkan di log eksekusi** setup. Password wajib diganti saat login pertama.
   - membuat jenis order awal: Orang, Material, 3rd Party
   - memasang trigger harian (±00:30 WITA) untuk generate perjalanan dari template
5. **Deploy web app**: di editor Apps Script → **Deploy → New deployment → Web app**
   - *Execute as*: **Me**
   - *Who has access*: **Anyone**
   - Salin URL `/exec` dan bagikan ke user.
6. Setelah ada perubahan kode: `push.bat`, lalu **Deploy → Manage deployments → Edit (ikon pensil) → Version: New version → Deploy**. URL tetap sama.

`pull.bat` mengambil kode dari Apps Script ke folder `src` (jika ada perubahan langsung di editor online). `logout.bat` menghapus login clasp dari komputer ini.

## GitHub (riwayat & cadangan kode)

| Bagian | Peran |
|---|---|
| **GitHub** (repo *publik*) | Menyimpan kode sumber + riwayat setiap perubahan, cadangan, kolaborasi. |
| **GitHub Pages** | Menyajikan **tampilan** web (HTML/CSS/JS) di alamat `operationtaboneo-stack.github.io/seatruck-order-management`. Dibangun otomatis oleh GitHub Actions setiap push ke `main`. |
| **Google Apps Script** | **Server/API**: semua logika, login, kunci data, trigger harian. Tampilan memanggilnya lewat `doPost` di URL `/exec`. |
| **Google Sheets** | Database (user, order, perjalanan, pengantaran). Tidak disimpan di GitHub. |
| **clasp** | Jembatan folder lokal ↔ Apps Script (`push.bat` / `pull.bat`). |

**Alur kerja setiap ada perubahan:**
1. Edit kode di folder `src`.
2. Jalankan **`simpan.bat`** → tulis keterangan perubahan → kode tersimpan di GitHub, dan **tampilan di GitHub Pages ter-update otomatis** (±1–2 menit, lihat tab *Actions*).
3. Jika ada perubahan file server (`*.js`), jalankan juga **`push.bat`** → di Apps Script: **Deploy → Manage deployments → Edit → New version → Deploy**. Jika ragu, lakukan saja: tidak ada ruginya.

> Perubahan tampilan (`Index.html`, `Css.html`, `Script.html`) cukup lewat `simpan.bat`. Tetapi jika tampilan memakai *action* server yang baru, server juga harus di-deploy, kalau tidak tombolnya akan error "Aksi tidak dikenal".

**Aturan penting**
- Jika kode diedit langsung di editor Apps Script online, jalankan **`pull.bat`** lalu **`simpan.bat`** supaya GitHub tidak tertinggal.
- Untuk kembali ke versi lama: lihat riwayat di tab *Commits* di GitHub, atau `git log` / `git checkout <commit> -- src` di komputer, lalu `push.bat`.

**Memakai di komputer lain**
1. Pasang Git dan clasp (`npm install -g @google/clasp`).
2. `git clone <URL repo>` → masuk ke foldernya.
3. Jalankan `login.bat` (akun Google pemilik script), lalu kerjakan alur di atas seperti biasa.

**Keamanan (repo publik)**
- Kode bisa dibaca siapa saja, tetapi **data di Google Sheets tidak ikut** dan hanya bisa diakses lewat API yang memeriksa login & role.
- Yang terlihat publik: Script ID (`.clasp.json`) dan URL `/exec`. Keduanya tidak memberi akses mengubah script.
- Password admin awal tidak lagi ada di kode. Commit awal masih memuat password bawaan lama (`admin123`). Pastikan akun admin sudah memakai password baru (sistem memaksa ganti saat login pertama).
- File login clasp (`.clasprc.json`, ada di folder user Windows) tidak pernah masuk repo; sudah dikecualikan di `.gitignore`.

### GitHub Pages (alamat web)
- Pengaturan sekali saja di github.com:
  1. **Settings → General → Danger Zone → Change visibility → Public** (GitHub Pages gratis hanya untuk repo publik).
  2. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
  3. Tab **Actions → Deploy GitHub Pages → Run workflow** (berikutnya otomatis setiap push).
- Tampilan memanggil server di URL yang tertulis di **`pages.config.json`**. Jika suatu saat membuat **New deployment** di Apps Script (URL `/exec` berganti), ganti `apiUrl` di file itu lalu `simpan.bat`.
- Coba build di komputer: `node tools/build-pages.js` → hasil di `_site/index.html` (tidak di-commit).
- User perlu login sekali lagi saat pertama membuka alamat GitHub Pages (login tersimpan per alamat).

### Jika publikasi GitHub Pages gagal (Actions merah)
- Kegagalan di langkah *Deploy to GitHub Pages* biasanya sesaat. Klik **Re-run jobs** di halaman run tersebut, atau jalankan **`deploy-ulang.bat`** (commit kosong + push) untuk memicu ulang.
- Jika tetap merah, buka run itu → langkah yang gagal → salin pesan error-nya.

### Logo / ikon tab browser
- Ikon ada di folder `assets/` (`favicon.svg`, `favicon.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `manifest.webmanifest`) dan ikut dipublikasikan ke GitHub Pages. Link Apps Script `/exec` memakai `favicon.png` dari alamat GitHub Pages (`setFaviconUrl` di `Code.js`).
- Untuk mengganti logo: ubah `tools/make-icons.js` (atau timpa file di `assets/`), jalankan `node tools/make-icons.js`, lalu `simpan.bat`. Browser menyimpan favicon di cache, jadi lihat hasilnya dengan Ctrl+F5.

## Aturan bisnis

### Jadwal rutin & perjalanan
- Template berisi: jenis order, rute, hari (Sen–Min), jam berangkat, slot, **buka H-n jam**, **expire H-n jam**, mode batas order, **war H-n jam**, dan jumlah hari yang di-generate ke depan.
- Trigger harian membuat perjalanan untuk hari ini s/d N hari ke depan. Perjalanan yang sudah ada (termasuk yang dibatalkan) tidak dibuat ulang. Tombol **Generate Perjalanan Sekarang** menjalankannya langsung.
- Waktu buka/expire/war dihitung menjadi tanggal-jam absolut di setiap perjalanan dan bisa diedit per perjalanan.
- Operation juga bisa membuat **perjalanan manual** (di luar template).
- Satu perjalanan = satu jenis order.

### Order customer (1 order = 1 slot)
Order diterima (langsung *confirmed*) jika:
- perjalanan aktif dan belum berangkat
- waktu sekarang di antara **waktu buka** dan **waktu expire**
- slot masih ada
- batas per customer terpenuhi:

| Mode | Aturan |
|---|---|
| Max 1 / customer | Max 1 order aktif per customer per perjalanan |
| Max 1, lalu war | Max 1 sampai waktu war; setelah itu bebas order berkali-kali selama slot ada |
| War sejak awal | Bebas order berkali-kali selama slot ada |

Hanya order aktif (*confirmed*) yang dihitung, jadi setelah cancel customer boleh order lagi.
Isian order: **nama penumpang/barang** + field dinamis sesuai jenis (teks/angka/dropdown/tanggal) yang diatur admin.

### Pembatalan & notifikasi
- Customer bisa membatalkan ordernya sendiri sampai jam keberangkatan.
- Operation bisa **mengeluarkan order** (alasan opsional). Customer terkait mendapat notifikasi in-app.
- Operation bisa **membatalkan perjalanan**: semua order aktif dibatalkan dan setiap customer terkait mendapat notifikasi.
- Notifikasi muncul di ikon 🔔 customer (dicek otomatis setiap 60 detik).

### Slot
- Operation bisa menambah slot tanpa batas, dan mengurangi slot selama tidak di bawah jumlah order aktif.
- Tambah penumpang manual (walk-in, nama bebas) tidak terikat masa buka/batas customer, tetapi **ditolak jika slot penuh**: tambah slot atau batalkan order dulu.

### Pengantaran di site (antar fleet)
- Pengantaran bisa berjenis **Barang** atau **Orang** (penumpang/kru). Untuk orang: isiannya nama penumpang + jumlah orang, lokasi jemput dan tujuan, fleet tujuan boleh fleet sendiri, dan seatruck menandai **Dijemput** lalu **Diantar**.
- **Site** (mis. Taboneo) diatur di menu *Rute & Site*. Akun kru seatruck dibuat admin dengan role **Seatruck (Kru)**.
- Operation membuka **sesi pengantaran** per site + tanggal dengan **batas pengajuan**, manual atau lewat **sesi rutin** (dibuat otomatis oleh trigger harian, mis. H-1 jam 17:00). Hanya ada satu sesi aktif per site per tanggal.
- Fleet mengajukan pengantaran selama sesi dibuka: penerima dipilih dari akun fleet (atau *Lainnya*), lokasi ambil/antar, barang, jumlah, catatan. Status awal *Diajukan*.
- Operation meninjau lalu **Terbitkan ke Seatruck**: semua yang *Diajukan* menjadi *Ditugaskan* ke seatruck per item atau seatruck default sesi. Daftar bisa **dicetak** per seatruck (dengan kolom paraf).
- **Mendadak**: fleet bisa mengajukan kapan saja untuk hari ini (*Menunggu persetujuan*). Operation menyetujui sambil memilih seatruck, lalu tugas langsung muncul di akun seatruck. Jika belum ada sesi hari itu, sesi dibuat otomatis.
- Seatruck menandai **Diambil → Diantar** (nama penerima opsional) atau **Gagal** (wajib alasan). Pengirim & penerima mendapat notifikasi setiap perubahan; operation diberi tahu saat ada pengajuan mendadak atau tugas gagal.
- Fleet bisa membatalkan kirimannya sebelum barang diambil. Operation bisa menolak, mengganti seatruck, atau menjadwalkan ulang ke sesi lain (mis. setelah gagal).
- Sheet baru (`Sites`, `DeliverySchedules`, `DeliverySessions`, `Deliveries`) dibuat otomatis saat pertama dipakai; menjalankan `setup()` ulang tetap aman.

### Hapus user, rute & site (hapus aman)
- Admin bisa menghapus user; admin & operation bisa menghapus rute dan site.
- Belum pernah dipakai -> **dihapus permanen** dari sheet.
- Sudah punya riwayat (order, perjalanan, pengantaran) -> **diarsipkan**: kolom `deleted_at` terisi, hilang dari daftar & pilihan, user tidak bisa login dan username-nya bisa dipakai lagi, tetapi nama di riwayat tetap tampil.
- Ditolak bila: menghapus akun sendiri, admin aktif terakhir, seatruck yang masih punya tugas berjalan, rute yang masih dipakai template / perjalanan mendatang, site yang masih dipakai sesi rutin / sesi mendatang.

### Tiket order
- Customer bisa membuka **Tiket** untuk setiap order *confirmed* (menu Order Saya, klik order di dashboard, atau otomatis setelah order berhasil) dan mengunduhnya sebagai **PDF** atau **PNG**.
- **QR tiket membuka halaman verifikasi** (`?tiket=ID.TOKEN` di alamat GitHub Pages, tanpa login): petugas yang memindai langsung melihat **TIKET VALID / DIBATALKAN / SUDAH BERANGKAT / TIDAK VALID** beserta rute, jadwal, nama, dan fleet. Token 10 karakter (SHA-256 dengan rahasia di Script Property `TICKET_SECRET`, dibuat otomatis) mencegah orang menebak tiket orang lain. Ini membutuhkan **deploy server** (`push.bat` + New version). Tiket yang diunduh sebelum fitur ini masih berisi QR teks lama: unduh ulang.
- Tiket berisi rute, tanggal & jam berangkat, jenis, nama penumpang/barang, field tambahan, fleet, kode tiket (= ID order) dan QR. QR memakai pustaka `qrcode-generator` dari cdnjs; bila gagal dimuat, tiket tetap dibuat tanpa QR.

## Catatan
- Jangan mengubah baris header di sheet. Data boleh dilihat di sheet, tetapi sebaiknya diubah lewat aplikasi.
- Password disimpan sebagai hash SHA-256 + salt. Sesi login berlaku 6 jam sejak aktivitas terakhir.
- Order serentak (saat war) diproses berurutan dengan `LockService` agar slot tidak melebihi kapasitas.
- Menu **Seatruck** di spreadsheet menyediakan *Setup* dan *Generate perjalanan sekarang* untuk pemilik file.
