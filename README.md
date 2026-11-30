# Excavator

**Ekspor anggota grup WhatsApp Web ke CSV atau TXT, tanpa ekspor chat.**

Excavator adalah ekstensi desktop untuk Chrome, Brave, dan Firefox. Ekstensi membaca daftar anggota yang tersedia di WhatsApp Web, mengumpulkan nomor yang ditampilkan, dan mencatat nama grup, nama kontak, serta peran Admin atau Member. Seluruh pemrosesan berlangsung di browser Anda.

![Popup Excavator dengan data simulasi](docs/images/popup.png)

_Pratinjau menggunakan data simulasi._

## Fitur

- **Pemindaian otomatis:** membuka daftar lengkap yang dikenali, menggulir daftar, dan mencoba membaca Info kontak untuk anggota yang hanya menampilkan nama.
- **Daftar virtual:** mengumpulkan hasil saat baris dimuat atau didaur ulang, dengan langkah gulir yang menyesuaikan ukuran panel.
- **Pemantauan langsung:** nama grup, jumlah nomor terbaca, Admin, Member, progres, log, dan tombol STOP.
- **Ekspor lengkap:** CSV, TXT dengan pemisah tab, atau salin semua nomor. Pencarian hanya menyaring pratinjau.
- **Hasil sebagian tetap tersedia:** anggota tanpa nomor diberi status `Belum terbaca` dan tetap masuk ekspor.
- **Pemrosesan lokal:** tanpa akun tambahan, analitik, skrip jarak jauh, atau layanan backend.

Tidak ada batas jumlah anggota yang ditetapkan ekstensi. Kelengkapan hasil tetap bergantung pada data yang ditampilkan WhatsApp dan keberhasilan pembacaan antarmukanya.

## Mulai cepat

Prasyarat: **Node.js 22+**, **npm 10+**, dan **Python 3** untuk membuat ZIP. Berkas `.nvmrc` menggunakan Node.js 24.

```sh
npm ci
npm run build
```

Hasil build tersedia di `dist/`:

| Browser        | Folder yang dimuat   | Paket ZIP                       |
| -------------- | -------------------- | ------------------------------- |
| Chrome / Brave | `dist/chrome-brave/` | `dist/anggota-chrome-brave.zip` |
| Firefox        | `dist/firefox/`      | `dist/anggota-firefox.zip`      |

Build juga menghasilkan ZIP dengan nomor versi. Berkas hasil build tidak disimpan sebagai sumber proyek.

### Chrome dan Brave

1. Buka `chrome://extensions` atau `brave://extensions`.
2. Aktifkan **Developer mode / Mode developer**.
3. Klik **Load unpacked / Muat yang belum dipaketkan**, lalu pilih `dist/chrome-brave/`.
4. Sematkan Excavator melalui menu ekstensi browser.

### Firefox

Gunakan **Firefox 142+**. Buka `about:debugging#/runtime/this-firefox`, klik **Load Temporary Add-on / Muat Pengaya Sementara**, lalu pilih `dist/firefox/manifest.json`.

Pengaya sementara perlu dimuat ulang setelah Firefox ditutup. Paket proyek belum ditandatangani; pemasangan permanen pada Firefox standar memerlukan [penandatanganan Mozilla](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).

## Pemakaian

1. Masuk ke [WhatsApp Web](https://web.whatsapp.com/) dan buka grup.
2. Klik nama grup untuk membuka **Info grup**. Buka daftar anggota lengkap jika tersedia.
3. Klik ikon Excavator, lalu **START**. Gulir otomatis dan pembacaan Info kontak selalu aktif.
4. Tunggu proses selesai, lalu pilih **UNDUH** untuk CSV atau **TXT** untuk teks dengan pemisah tab.

Pertahankan tab WhatsApp dan hindari mengganti grup atau mengoperasikan panel selama pemindaian. Popup boleh ditutup dan dibuka kembali. Hasil disimpan dalam memori tab; unduh sebelum memindai ulang, memuat ulang, atau menutup tab.

Kartu **Nomor** menghitung nomor yang berhasil dibaca. **Admin** dan **Member** menghitung baris hasil menurut perannya; Member berarti anggota biasa. Progres menunjukkan anggota yang dipindai terhadap total yang diketahui, bukan persentase nomor yang berhasil dibaca.

Lihat [panduan pemakaian](docs/usage.md) untuk pembaruan ekstensi, arti status, ekspor, dan pemecahan masalah.

## Format ekspor

CSV dan TXT menyertakan kolom yang sama:

| Kolom          | Isi                                                 |
| -------------- | --------------------------------------------------- |
| `nama_grup`    | Nama grup asal pemindaian                           |
| `nama_kontak`  | Nama yang tersedia pada identitas anggota           |
| `nomor_wa`     | Nomor internasional, atau kosong jika belum terbaca |
| `peran`        | `Admin` atau `Member`                               |
| `admin`        | `Ya` untuk Admin, selainnya `Tidak`                 |
| `member`       | `Ya` untuk anggota biasa, selainnya `Tidak`         |
| `status_nomor` | `Dari daftar`, `Info kontak`, atau `Belum terbaca`  |

Nomor yang terbaca dideduplikasi dalam satu grup. Nama yang sama tidak dijadikan alasan menggabungkan anggota. Nilai yang dapat dibaca sebagai formula spreadsheet diberi awalan apostrof; gunakan **Salin semua nomor** jika memerlukan daftar nomor tanpa metadata.

## Privasi dan izin

Excavator hanya meminta `activeTab` dan `scripting`. Setelah Anda membuka ekstensi, alamat tab diperiksa sebelum script dijalankan pada `https://web.whatsapp.com/`. Ekstensi tidak mengirim data ke server dan tidak menggunakan penyimpanan browser permanen.

Menggulir daftar atau membuka Info kontak dapat membuat WhatsApp Web memuat data melalui layanannya sendiri. Berkas yang diunduh dan isi clipboard berada di bawah kendali pengguna. Baca [kebijakan privasi](PRIVACY.md) dan [kebijakan keamanan](SECURITY.md).

## Batasan

- Hanya data yang ditampilkan WhatsApp yang dapat dibaca. Nomor yang tidak diperoleh dibiarkan kosong; status `Belum terbaca` tidak menyimpulkan bahwa nomor disembunyikan.
- Pengenalan panel mendukung label bahasa Indonesia dan Inggris. Perubahan struktur WhatsApp dapat memerlukan pembaruan ekstensi.
- Pembacaan Info kontak memerlukan waktu tambahan. Panel yang ambigu, perubahan grup, jaringan lambat, atau area gulir yang macet dapat menghasilkan data sebagian.
- Ekstensi tidak memakai API internal WhatsApp, membaca basis data akun, mengirim pesan, atau menambahkan kontak secara otomatis.
- Pengujian otomatis memakai DOM dan halaman WhatsApp simulasi; hasilnya bukan jaminan seluruh tata letak akun nyata didukung.

Gunakan data sesuai izin anggota dan tujuan grup. Excavator adalah proyek independen dan tidak berafiliasi dengan WhatsApp, Meta, Google, Brave, atau Mozilla.

## Pengembangan dan kontribusi

```sh
npm ci
npm run validate
```

Sumber ekstensi ada di `extension/`, pengujian di `tests/`, dan utilitas build di `scripts/`. Ikuti [panduan pengembangan](docs/development.md) untuk uji browser dan pengemasan, serta [panduan kontribusi](CONTRIBUTING.md) sebelum mengirim perubahan. Perubahan produk dicatat dalam [changelog](CHANGELOG.md).

## Lisensi

Proyek saat ini **UNLICENSED**. Lisensi distribusi belum ditetapkan; publikasi kode tidak dengan sendirinya memberikan izin penggunaan, modifikasi, atau distribusi ulang.
