# Changelog

Perubahan penting Excavator dicatat di sini. Entri lama diringkas dari catatan pengembangan; tanggal rilis yang tidak tercatat tidak dicantumkan.

## [Unreleased]

### Ditambahkan

- Panduan penggunaan, pengembangan, dan kontribusi; kebijakan pelaporan keamanan; serta catatan rilis terpisah.
- CI GitHub Actions untuk Node.js 22/24, template issue/PR, dan konfigurasi formatter.
- Pemeriksaan kesesuaian versi, sumber, isi folder build, dan arsip ZIP; validasi Firefox menggunakan dependensi yang dikunci.

### Diubah

- Dokumentasi privasi diperbarui sesuai alur Excavator 1.8.0, termasuk konteks grup sebelum START dan fitur otomatis bawaan.
- Metadata paket diselaraskan dengan nama Excavator; lisensi tetap belum ditentukan (`UNLICENSED`). Panduan yang dibundel dipisahkan dari README repositori.

## [1.8.0] — 2026-12-01

### Diubah

- Identitas dan popup menjadi **Excavator**, dengan tema gelap, aksen mint, nama grup, serta kartu jumlah nomor, Admin, dan Member.
- Kontrol utama memakai START/STOP, indikator progres, LOG, dan unduhan CSV/TXT. Area hasil menggulir di dalam popup agar kontrol dan unduhan tetap terjangkau.
- Gulir otomatis dan pembacaan Info kontak selalu aktif dari popup; pengaturan kode negara, salin nomor, diagnosis, dan hapus hasil dipindahkan ke menu alat.
- Nama grup dapat ditampilkan sebelum START ketika panel dikenali. Progres tanpa total menggunakan indikator tak tentu, dan hasil sebagian tidak ditampilkan sebagai 100%.
- Navigasi keyboard, label kontrol, pengurangan animasi, dan pengujian popup diperbarui.

## [1.7.0]

### Ditambahkan

- Penilaian kandidat area gulir berdasarkan cakupan baris anggota, struktur panel, dan kemampuan gulir.
- Penantian render dengan `MutationObserver` dan `ResizeObserver`, pemulihan kontainer yang diganti, serta pemeriksaan ulang hasil yang kurang lengkap.
- Diagnosis kandidat area gulir, pemulihan konteks, dan penantian render; regresi browser untuk panel kecil/besar, render tertunda, dan pergantian kontainer.

### Diperbaiki

- Langkah gulir menyesuaikan viewport dan tinggi baris tanpa minimum tetap 80 px.
- Daftar kosong tidak lagi ditandai sebagai pemindaian selesai.

## [1.6.0]

### Diperbaiki

- Area gulir Info Grup di luar bagian anggota tidak lagi dianggap sebagai daftar lengkap hanya karena dapat digulir.
- Pencarian kontrol anggota diulang saat Info Grup digulir, termasuk kontrol yang baru dimuat dan label yang terpisah pada beberapa elemen.
- Konteks dan status transisi disegarkan pada pemindaian baru agar daftar yang sudah berubah tidak menggunakan konteks lama.

### Ditambahkan

- Regresi perpindahan grup dan tata letak dalam tab yang sama, dari 12 anggota ke daftar virtual 370 anggota.

## [1.5.0]

### Ditambahkan

- Pengenalan panel anggota tanpa judul atau role dialog setelah transisi yang diverifikasi.
- Pemakaian daftar lengkap yang sudah terbuka bila dapat dicocokkan dengan pratinjau dalam grup yang sama.
- Diagnosis transisi panel dan regresi ekspansi gagal.

### Diperbaiki

- Nomor yang terbaca pada pratinjau dipertahankan dan dapat diekspor sebagai hasil sebagian jika panel lengkap belum dikenali.

## [1.4.0]

### Diperbaiki

- Nomor pada `cell-frame-secondary` dengan `role="gridcell"` dapat dibaca tanpa atribut `title` atau `dir`.
- Penanda `group-admin-marker` dibaca dari baris anggota yang sama, terpisah dari nama dan About/status.
- Nomor ambigu, teks kalimat, dan elemen tersembunyi tetap dikecualikan dari ekstraksi.

### Ditambahkan

- Status pemindaian, ekspansi, putaran, serta jumlah hasil dalam diagnosis.

## [1.3.0]

### Ditambahkan

- Penanganan pratinjau Info Grup, pembukaan kontrol anggota yang dikenali, dan pemilihan ulang panel setelah ekspansi.
- Diagnosis struktur UI tanpa identitas anggota serta regresi daftar virtual besar.

### Diperbaiki

- Jumlah anggota yang ditampilkan WhatsApp menjadi acuan pemeriksaan kelengkapan, tanpa membatasi pengumpulan pada 75 anggota.
- Pratinjau pendek tidak dianggap sebagai hasil pemindaian lengkap.
