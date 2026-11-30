# Privasi Excavator

Versi 1.8.0 · Diperbarui 1 Desember 2026

## Data yang dibaca

Saat popup dibuka pada WhatsApp Web, ekstensi dapat membaca nama grup dan jumlah anggota dari panel yang dikenali untuk menampilkan konteks sebelum pemindaian. Pembacaan ini tidak memulai pemindaian anggota.

Setelah pengguna menekan **START**, ekstensi membaca identitas anggota, nomor WhatsApp yang ditampilkan, dan penanda Admin/Member dari daftar anggota. Gulir otomatis dan pembacaan Info kontak aktif secara bawaan. Untuk baris bernama yang nomornya belum terbaca, ekstensi mencoba membuka Info kontak dari baris tersebut, memverifikasi konteks, membaca nomor yang tersedia, lalu kembali ke daftar.

Nomor tidak ditebak dari nama atau teks About/status. Baris tanpa nomor yang berhasil diverifikasi tetap dapat diekspor dengan nomor kosong dan status `Belum terbaca`. Ekstensi tidak membaca riwayat pesan, token, cookie, atau basis data internal akun; tidak mengirim pesan atau menambahkan kontak.

## Pemrosesan dan pengiriman

Kode runtime ekstensi tidak membuat permintaan jaringan, mengirim data ke pengembang, atau memakai layanan analitik dan skrip jarak jauh. Pemrosesan dilakukan secara lokal di browser. WhatsApp Web tetap berkomunikasi dengan layanannya seperti biasa; menggulir daftar atau membuka Info kontak dapat membuat WhatsApp memuat data tambahan.

Izin `activeTab` memberikan akses sementara ke tab setelah interaksi pengguna dengan ekstensi. Izin `scripting` dipakai untuk menjalankan script setelah alamat tab diverifikasi sebagai `https://web.whatsapp.com/`. Tidak ada izin akses ke seluruh situs atau penyimpanan browser permanen.

## Penyimpanan dan penghapusan

Hasil pemindaian disimpan dalam memori script pada tab WhatsApp dan ditampilkan di popup. Menutup popup tidak menghentikan pemindaian atau menghapus hasil di tab. Memuat ulang atau menutup tab WhatsApp menghapus hasil tersebut. Pemindaian baru mengganti hasil sebelumnya; **Hapus hasil** mengosongkan hasil dari ekstensi.

CSV/TXT yang diunduh, nomor yang disalin ke clipboard, screenshot, dan salinan lain dikelola oleh pengguna, sistem operasi, serta aplikasi tujuan. Menghapus hasil di ekstensi tidak menghapus berkas atau clipboard tersebut.

## Diagnosis

**Salin diagnosis** menghasilkan ringkasan struktur panel, tipe elemen, geometri area gulir, dan jumlah/status deteksi. Ringkasan dirancang tanpa nama grup, nama anggota, atau nomor asli. Diagnosis hanya disalin ke clipboard atau diunduh sebagai JSON setelah pengguna menekan tombol; ekstensi tidak mengirimkannya keluar. Tinjau berkas dan screenshot sebelum membagikannya dalam laporan bug.

## Tanggung jawab penggunaan

Gunakan dan bagikan hasil sesuai izin serta tujuan grup. Excavator merupakan proyek independen yang tidak berafiliasi dengan WhatsApp, Meta, Google, Brave, atau Mozilla. Panduan pelaporan keamanan tersedia dalam berkas `SECURITY.md` pada repositori sumber proyek.
