# Kontribusi

Baca [README](README.md) untuk perilaku produk dan [panduan pengembangan](docs/development.md) untuk arsitektur, pengujian, serta pembuatan paket.

## Menyiapkan proyek

Gunakan Node.js 22+, npm 10+, dan Python 3. Browser Brave atau Chromium diperlukan hanya untuk uji browser.

```sh
npm ci
npm run validate
```

`validate` menjalankan pemeriksaan format, tes otomatis, build, pemeriksaan paket, dan lint Firefox. Jalankan `npm run format` setelah mengubah berkas yang didukung formatter. Berkas di `dist/` dan `artifacts/` merupakan keluaran lokal; ubah sumber di `extension/`, bukan hasil build.

## Melaporkan bug

Buka issue dengan versi ekstensi, versi browser, sistem operasi, bahasa WhatsApp Web, dan langkah reproduksi. Sebutkan hasil yang diharapkan serta hasil yang terjadi, termasuk apakah masalah muncul saat membuka daftar lengkap, menggulir, membaca Info kontak, atau mengekspor.

Diagnosis dari menu alat dapat membantu menjelaskan struktur panel tanpa menyertakan identitas anggota. Tinjau lampiran sebelum mengirimnya. Hapus nama grup, nama kontak, nomor telepon, foto profil, isi chat, dan informasi akun dari screenshot atau log. Jangan mengunggah ekspor kontak nyata, token, cookie, atau profil browser. Untuk masalah keamanan, ikuti [SECURITY.md](SECURITY.md).

Jika memungkinkan, sertakan contoh HTML minimal dengan nama dan nomor sintetis. Pertahankan struktur, atribut, dan perilaku gulir yang menimbulkan masalah; data anggota asli tidak diperlukan.

## Mengirim pull request

1. Buat perubahan dengan satu tujuan yang jelas dan jelaskan perilaku sebelum serta sesudahnya.
2. Gunakan fixture sintetis untuk regresi ekstraksi, perubahan panel, atau pemindaian. Tambahkan tes jika perubahan memengaruhi perilaku yang bisa rusak kembali; perubahan teks atau gaya sederhana cukup diverifikasi sesuai dampaknya.
3. Jalankan `npm run validate`. Untuk perubahan pemindaian atau popup, jalankan skenario browser yang relevan dari [panduan pengembangan](docs/development.md).
4. Cantumkan pemeriksaan yang benar-benar dijalankan dan keterbatasannya. Uji DOM sintetis atau simulasi browser tidak membuktikan kompatibilitas dengan semua akun WhatsApp nyata.
5. Perbarui dokumentasi bila alur penggunaan, izin, hasil ekspor, atau perintah pengembangan berubah.

Jaga izin ekstensi tetap terbatas, hindari dependensi runtime yang tidak diperlukan, dan pertahankan pemrosesan lokal. Jangan menambahkan pemindaian isi chat sebagai pengganti daftar anggota yang tidak dikenali.

## Status lisensi

Lisensi proyek belum ditentukan. `UNLICENSED` pada metadata paket menandakan belum ada pemberian hak penggunaan atau distribusi secara umum. Jangan menambahkan lisensi atau identitas pemegang hak tanpa persetujuan pemilik proyek.
