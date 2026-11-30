# Pengembangan Excavator

## Prasyarat dan alur lokal

Gunakan Node.js 22+, npm 10+, dan Python 3. Python diperlukan oleh build untuk membuat ZIP; tidak dibutuhkan saat ekstensi berjalan. Dependensi npm hanya digunakan untuk pengembangan dan pengujian. `.nvmrc` menyediakan versi Node.js untuk pengembangan dengan nvm.

```sh
npm ci
npm run validate
```

`validate` menjalankan pemeriksaan format, tes otomatis, build, pemeriksaan paket, dan lint Firefox. Untuk menjalankan tahap tertentu:

| Perintah               | Tujuan                                                    |
| ---------------------- | --------------------------------------------------------- |
| `npm run format`       | Merapikan format sumber dan dokumentasi                   |
| `npm run format:check` | Memeriksa format tanpa mengubah berkas                    |
| `npm test`             | Menjalankan tes Node.js dan DOM sintetis                  |
| `npm run build`        | Membuat folder paket dan ZIP Chrome/Brave serta Firefox   |
| `npm run check`        | Memeriksa sintaks, manifest, dan kelengkapan berkas paket |
| `npm run lint:firefox` | Memvalidasi `dist/firefox` dengan `web-ext`               |

Jalankan build sebelum pemeriksaan yang menggunakan `dist/`. Build membuat ulang direktori tersebut; jangan menyimpan sumber atau data pribadi di dalamnya.

## Struktur dan tanggung jawab

| Lokasi                          | Tanggung jawab                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| `extension/manifest.json`       | Identitas, versi, izin, ikon, dan konfigurasi popup Manifest V3                        |
| `extension/popup/`              | Tampilan, komunikasi dengan tab, progres, pencarian hasil, clipboard, dan unduhan      |
| `extension/content.js`          | Status per tab, siklus pemindaian, deduplikasi, pembatalan, dan pemulihan posisi gulir |
| `extension/lib/phone.js`        | Normalisasi nomor dan serialisasi CSV/TXT                                              |
| `extension/lib/participants.js` | Verifikasi konteks grup/panel, ekstraksi baris, ekspansi, dan pemilihan area gulir     |
| `extension/lib/contact-info.js` | Pembacaan nomor melalui Info kontak dan pemulihan daftar                               |
| `extension/lib/dom.js`          | Langkah gulir adaptif dan penantian perubahan DOM/ukuran                               |
| `tests/`                        | Tes unit, DOM sintetis, dan fixture halaman untuk regresi                              |
| `scripts/`                      | Build, validasi, serta uji integrasi browser                                           |
| `dist/`                         | Keluaran build lokal; tidak disunting langsung                                         |
| `artifacts/`                    | Screenshot dan keluaran pengujian lokal                                                |

Ekstensi memakai JavaScript, HTML, dan CSS tanpa bundler atau dependensi runtime. Modul script berbagi fungsi melalui namespace `WAGroupTools` dalam konteks script ekstensi pada tab.

## Alur runtime

1. Popup memastikan tab aktif berasal dari `https://web.whatsapp.com/`, lalu mengirim pesan ke content script. Jika penerima belum tersedia, popup menginjeksi `phone.js`, `participants.js`, `contact-info.js`, `dom.js`, dan `content.js` secara berurutan.
2. Status awal dapat membaca nama grup dan jumlah anggota dari DOM untuk ditampilkan sebelum START. Pesan runtime hanya diterima dari ekstensi yang sama.
3. START membuat siklus pemindaian baru. Dari popup, gulir otomatis dan pembacaan Info kontak selalu aktif. Hasil sebelumnya diganti, dan konteks panel diperiksa kembali.
4. Script menyimpan baris pratinjau sebelum mencoba membuka daftar lengkap. Kandidat panel dan area gulir harus terkait dengan anggota pada grup yang sama; isi chat dan sidebar tidak dijadikan sumber pengganti.
5. Baris daftar virtual dibaca berulang saat menggulir. Nomor dideduplikasi; baris tanpa nomor tetap disimpan dengan identitas baris. Info kontak dibuka hanya untuk baris yang relevan, kemudian daftar dipulihkan.
6. Perubahan DOM, ukuran, loading, kontainer, serta identitas grup diperiksa selama proses. Hasil yang kurang lengkap dapat diperiksa ulang. Daftar yang ambigu, panel berubah, atau ekspansi gagal mempertahankan hasil yang sudah terbaca sebagai hasil sebagian.
7. Popup mengambil snapshot status, menampilkan progres dan hasil, serta membuat unduhan lokal. Pencarian menyaring tampilan; ekspor tetap menggunakan seluruh hasil.

Pemindaian tidak memiliki batas tetap untuk jumlah anggota, putaran, atau durasi. Kondisi berhenti tetap ada untuk akhir daftar yang stabil, pembatalan pengguna, gulir macet, atau konteks yang berubah. Total anggota merupakan acuan kelengkapan, bukan batas pengumpulan. Berhasil menelusuri UI tidak menjamin setiap anggota menampilkan nomor yang dapat dibaca.

Data hasil berada di memori tab; penutupan popup tidak menghapusnya. Pemindaian baru, Hapus hasil, atau pemuatan ulang/penutupan tab menghapus hasil sebelumnya. Ekspor dan clipboard berada di luar siklus memori tersebut. Lihat [kebijakan privasi](../PRIVACY.md).

## Strategi pengujian

GitHub Actions menjalankan validasi pada Node.js 22 dan 24 untuk push dan pull request. Workflow memeriksa format, tes, build, isi paket, dan lint Firefox, lalu menyimpan ZIP sebagai artefak dari job Node.js 24. Uji browser dijalankan secara lokal dan tidak termasuk workflow ini. CI tidak menerbitkan ekstensi atau rilis secara otomatis.

`npm test` menggunakan test runner bawaan Node.js dan jsdom. Cakupannya meliputi normalisasi nomor, keamanan CSV/TXT, batas panel, nomor sekunder dan badge Admin, daftar virtual, transisi panel, Info kontak, pembatalan, pemulihan gulir, observer, serta alur popup dengan API browser tiruan.

Uji browser memuat paket `dist/chrome-brave` dalam profil sementara dan menyajikan fixture sintetis pada URL WhatsApp Web melalui intersepsi Playwright. Uji ini memeriksa popup ekstensi yang sebenarnya tanpa membuka sesi WhatsApp pribadi. Secara bawaan script menggunakan `/usr/bin/brave-browser`; gunakan `BROWSER_PATH` untuk browser Chromium lain yang mendukung API CDP Extensions yang dipakai pengujian.

```sh
npm run build
npm run test:browser
BROWSER_PATH=/path/to/brave-browser npm run test:browser:adaptive
```

| Skenario                                                         | Perintah                              |
| ---------------------------------------------------------------- | ------------------------------------- |
| Popup, Info kontak, ekspor, dan nama ganda                       | `npm run test:browser`                |
| Daftar virtual 75 anggota                                        | `npm run test:browser:75`             |
| Pratinjau menuju 240 anggota                                     | `npm run test:browser:large`          |
| Nomor sekunder dan penanda Admin                                 | `npm run test:browser:diagnosis`      |
| Panel lengkap tanpa label yang dikenali                          | `npm run test:browser:transition`     |
| Ekspansi gagal dengan hasil sebagian tetap tersedia              | `npm run test:browser:partial`        |
| Pergantian grup/tata letak dalam tab yang sama, lalu 370 anggota | `npm run test:browser:account-switch` |
| Ukuran panel, render tertunda, dan pergantian kontainer          | `npm run test:browser:adaptive`       |

Untuk perubahan kecil, jalankan tes yang sesuai dampaknya. Perubahan ekstraksi atau kontrol pemindaian memerlukan regresi perilaku yang relevan; perubahan dokumentasi tidak memerlukan pengujian semua skenario browser. Jangan menambahkan akun, kontak, atau ekspor nyata ke fixture.

Tes jsdom tidak memiliki layout browser sesungguhnya. Uji browser tetap memakai simulasi, dan `web-ext lint` hanya memvalidasi paket. Ketiganya tidak menggantikan pemeriksaan manual pada WhatsApp Web yang sebenarnya atau pengujian runtime Firefox. Saat pemeriksaan manual, periksa jumlah hasil, penanda hasil sebagian, peran, nomor kontak bernama, serta CSV/TXT; jangan masukkan data pribadi ke repositori.

## Paket dan rilis

Sumber utama ada di `extension/`. `npm run build` membuat `dist/chrome-brave/`, `dist/firefox/`, ZIP per browser, dan salinan ZIP dengan versi. Paket Firefox menambahkan ID Gecko, minimum versi Firefox, dan deklarasi tidak ada pengumpulan data. Build tidak menandatangani paket atau menerbitkannya ke toko maupun GitHub.

Saat menyiapkan rilis:

1. Sinkronkan versi pada metadata paket/lockfile, manifest, badge popup, runtime, dan diagnosis. Catat perubahan pengguna dalam [CHANGELOG.md](../CHANGELOG.md).
2. Jalankan `npm run validate` dan skenario browser yang sesuai perubahan. Pastikan isi ZIP berasal dari sumber dan memuat versi yang sama.
3. Periksa pemasangan dan alur utama pada browser tujuan. Catat secara terpisah uji simulasi, lint, serta pengujian akun nyata yang benar-benar dilakukan.
4. Gunakan ZIP hasil build sebagai aset rilis. Jangan menambahkan `dist/`, `node_modules/`, profil browser, atau data pribadi ke riwayat sumber.

Pengguna yang memperbarui paket perlu memuat ulang ekstensi dan me-refresh tab WhatsApp Web agar content script lama diganti. Paket Firefox lokal dipasang sementara; distribusi permanen melalui Firefox standar membutuhkan penandatanganan Mozilla.
