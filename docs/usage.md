# Panduan Excavator

Excavator membaca identitas anggota dan nomor yang ditampilkan pada grup WhatsApp Web. Gunakan data sesuai izin anggota dan tujuan grup. Proyek ini independen dan tidak berafiliasi dengan WhatsApp atau vendor browser.

## Pemasangan

Jika menggunakan kode sumber, jalankan `npm ci` lalu `npm run build` dari folder proyek. Paket berada di `dist/`. Jika menerima ZIP, ekstrak ke folder tetap yang dapat diakses browser.

### Chrome dan Brave

1. Buka `chrome://extensions` di Chrome atau `brave://extensions` di Brave.
2. Aktifkan **Developer mode / Mode developer**.
3. Klik **Load unpacked / Muat yang belum dipaketkan**.
4. Pilih folder `dist/chrome-brave/`, atau folder hasil ekstraksi ZIP Chrome/Brave yang berisi `manifest.json`.
5. Sematkan ikon Excavator melalui menu ekstensi browser.

### Firefox

1. Gunakan Firefox **142 atau lebih baru**.
2. Buka `about:debugging#/runtime/this-firefox`.
3. Klik **Load Temporary Add-on / Muat Pengaya Sementara**.
4. Pilih `manifest.json` dalam `dist/firefox/` atau folder hasil ekstraksi ZIP Firefox.

Pengaya ini dimuat sementara dan perlu dipasang ulang setelah Firefox ditutup. Paket belum ditandatangani; pemasangan permanen pada Firefox standar memerlukan paket yang ditandatangani Mozilla.

### Memperbarui ekstensi

1. Ganti isi folder ekstensi dengan paket baru, atau jalankan build baru dari kode sumber.
2. Klik **Reload / Muat ulang** pada halaman pengelolaan ekstensi browser.
3. **Refresh tab WhatsApp Web** agar script lama diganti.
4. Periksa nomor versi pada popup sebelum memindai kembali.

Unduh hasil sebelumnya sebelum memperbarui. Memuat ulang tab menghapus hasil yang ada dalam memori.

## Memindai grup

1. Buka `https://web.whatsapp.com/` dan masuk ke akun Anda.
2. Buka grup yang ingin dipindai.
3. Klik nama grup di bagian atas untuk membuka **Info grup / Group info**.
4. Buka **Lihat semua / View all** pada bagian **Anggota / Peserta / Members / Participants** jika tersedia. Jika masih berupa pratinjau, ekstensi mencoba membuka daftar lengkap melalui kontrol anggota yang dikenali.
5. Klik ikon Excavator, lalu **START**.
6. Tunggu pemindaian selesai. Gulir otomatis dan pembacaan Info kontak selalu aktif; tidak ada checkbox yang perlu diatur.
7. Pilih **UNDUH** untuk CSV, **TXT** untuk teks dengan pemisah tab, atau buka **Opsi dan alat → Salin semua nomor**.

Popup boleh ditutup; pemindaian tetap berjalan pada tab WhatsApp. Buka popup kembali untuk memantau atau menekan **STOP**. Tab yang berada di latar belakang dapat berjalan lebih lambat.

Hindari mengganti grup, menutup daftar anggota, atau mengoperasikan panel WhatsApp selama pemindaian. Untuk anggota yang hanya menampilkan nama, ekstensi mencoba membuka Info kontak dari baris tersebut, membaca nomor yang tersedia, lalu kembali ke daftar. Tombol STOP menunggu pemulihan daftar jika Info kontak sedang terbuka.

Pemindaian baru mengganti hasil sebelumnya. Hasil juga hilang ketika tab WhatsApp dimuat ulang atau ditutup. Unduh sebelum memulai grup lain.

## Membaca tampilan

| Elemen    | Arti                                               |
| --------- | -------------------------------------------------- |
| Nama grup | Grup yang terdeteksi atau sedang dipindai          |
| Nomor     | Jumlah nomor yang berhasil dibaca                  |
| Admin     | Jumlah baris hasil dengan badge Admin              |
| Member    | Jumlah baris hasil untuk anggota biasa             |
| Progres   | Anggota yang dibaca dibanding total yang diketahui |
| LOG       | Perubahan status dan kemajuan pemindaian           |

Jika total belum diketahui, indikator progres bergerak tanpa persentase. Progres bukan ukuran keberhasilan membaca nomor: satu anggota dapat tercatat dengan nomor kosong.

Status **Belum lengkap** menunjukkan hasil perlu diperiksa atau grup perlu dipindai ulang. Nomor yang sudah diperoleh tetap dapat diekspor. Mencapai bagian bawah daftar tidak menjamin seluruh nomor anggota berhasil dibaca.

## Opsi dan alat

- **Kode negara:** dipakai untuk nomor lokal berawalan `0`, misalnya `08…`. Nilai bawaan `62` untuk Indonesia. Sesuaikan sebelum START bila diperlukan.
- **Salin semua nomor:** menyalin nomor yang berhasil dibaca, satu nomor per baris, tanpa kolom tambahan.
- **Salin diagnosis:** menghasilkan ringkasan struktur UI, ukuran area gulir, dan status pemindaian tanpa nama grup, nama anggota, atau nomor asli. Jika clipboard tidak tersedia, berkas JSON diunduh. Diagnosis tidak dikirim otomatis.
- **Hapus hasil:** mengosongkan hasil sementara pada tab.

## CSV dan TXT

Kedua format menyertakan seluruh hasil, termasuk anggota tanpa nomor. Pencarian di popup hanya menyaring pratinjau dan tidak mengubah isi ekspor.

| Kolom          | Nilai                                              |
| -------------- | -------------------------------------------------- |
| `nama_grup`    | Nama grup asal                                     |
| `nama_kontak`  | Nama pada identitas anggota, jika tersedia         |
| `nomor_wa`     | Nomor internasional dengan awalan `+`, atau kosong |
| `peran`        | `Admin` atau `Member`                              |
| `admin`        | `Ya` atau `Tidak`                                  |
| `member`       | `Ya` untuk anggota biasa, selainnya `Tidak`        |
| `status_nomor` | `Dari daftar`, `Info kontak`, atau `Belum terbaca` |

Admin juga merupakan anggota grup; kategori Member di ekspor dipakai untuk anggota biasa. Nama kontak “Admin” tidak otomatis dianggap sebagai peran Admin.

Nomor yang sama dideduplikasi dalam satu grup. Anggota bernama sama tidak digabung hanya berdasarkan nama. Nomor tidak ditebak dari nama, About, status, atau pesan.

CSV memakai koma; TXT memakai tab. Nilai yang dapat dibaca sebagai formula spreadsheet diberi awalan apostrof. Excel dapat menampilkan apostrof pada nomor saat membuka CSV langsung; impor kolom nomor sebagai teks, atau gunakan **Salin semua nomor** untuk daftar tanpa metadata.

## Pemecahan masalah

### Nama grup terdeteksi, tetapi tidak ada hasil

Pastikan daftar anggota terlihat di WhatsApp Web. Buka daftar lengkap melalui **Lihat semua / View all**, lalu tekan START kembali. Jika tetap gagal, gunakan **Salin diagnosis** dan sertakan versi ekstensi serta browser ketika melaporkan masalah. Jangan sertakan ekspor nomor asli dalam laporan publik.

### Hanya beberapa anggota yang terbaca

Periksa apakah panel masih menampilkan pratinjau Info grup. Buka daftar anggota lengkap dan pindai ulang. Jika proses berhenti karena panel berubah atau gulir macet, hasil sementara tetap dapat diunduh. Tidak ada batas jumlah anggota yang ditetapkan ekstensi.

### Nama terbaca, tetapi nomor kosong

Ekstensi mencoba membaca Info kontak secara otomatis. Jika nomor tidak tersedia, profil tidak dapat diverifikasi, atau struktur panel belum dikenali, nomor tetap kosong dengan status **Belum terbaca**. Status ini tidak menyimpulkan bahwa WhatsApp menyembunyikan nomor.

### Setelah memperbarui, popup meminta refresh

Muat ulang ekstensi melalui halaman ekstensi browser, lalu refresh tab WhatsApp Web. Script dari versi sebelumnya tetap berada dalam tab sampai halaman dimuat ulang.

### Pemindaian lambat atau terhenti

Biarkan tab WhatsApp aktif, tunggu koneksi stabil, dan hindari mengoperasikan panel selama proses. Pembacaan Info kontak membutuhkan waktu tambahan. Tekan STOP jika ingin menghentikan proses; unduh hasil yang sudah tersedia sebelum mencoba kembali.

## Privasi

Pemrosesan berlangsung di browser. Ekstensi tidak mengirim data ke server, memakai analitik, atau menyimpan hasil secara permanen. Hasil berada dalam memori tab sampai dihapus, dimuat ulang, atau ditutup. Berkas yang diunduh dan isi clipboard dikelola oleh Anda, sistem operasi, dan aplikasi tujuan.

Izin `activeTab` memberi akses sementara ketika ekstensi dibuka; `scripting` menjalankan pembacaan hanya setelah tab diverifikasi sebagai WhatsApp Web. WhatsApp Web sendiri tetap berkomunikasi dengan layanannya dan dapat memuat data saat daftar digulir atau Info kontak dibuka.
