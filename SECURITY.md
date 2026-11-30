# Keamanan

Versi terbaru menjadi dasar pemeliharaan keamanan. Belum ada komitmen pemeliharaan untuk versi lama; sertakan versi ekstensi dan browser ketika melaporkan masalah.

## Melaporkan kerentanan

Jika tab **Security → Report a vulnerability** tersedia pada repositori GitHub, gunakan kanal privat tersebut. Fitur ini hanya tersedia jika pemilik repositori mengaktifkan private vulnerability reporting.

Jika kanal itu belum tersedia, buka issue singkat untuk meminta kanal pelaporan privat. Jangan menyertakan langkah eksploitasi, data sensitif, atau bukti yang memungkinkan penyalahgunaan di issue publik. Pemilik repositori perlu menyediakan kanal yang sesuai sebelum rincian kerentanan dibagikan. Tidak ada alamat pelaporan atau target waktu respons yang ditetapkan dalam proyek ini.

Laporan privat sebaiknya menjelaskan versi terdampak, langkah reproduksi dengan data sintetis, dampak, serta perbaikan yang diusulkan jika ada. Jangan melampirkan nomor anggota asli, token, cookie, ekspor akun, atau profil browser.

## Batas keamanan proyek

Excavator berjalan sebagai ekstensi Manifest V3 dengan izin `activeTab` dan `scripting`. Popup memverifikasi origin `https://web.whatsapp.com/` sebelum injeksi. Pemindaian dibatasi pada panel anggota dan Info kontak yang dapat diverifikasi; hasil disimpan sementara dalam memori tab. Detail pemrosesan tersedia di [PRIVACY.md](PRIVACY.md).

Area yang relevan untuk ditinjau meliputi injeksi script pada origin yang keliru, penerimaan pesan dari pengirim lain, pembacaan data di luar panel yang dipilih, eksekusi markup dari nama kontak, serta formula berbahaya dalam ekspor spreadsheet. Gunakan contoh sintetis untuk menguji dan melaporkannya.

Bug tata letak, jumlah anggota yang kurang, atau kegagalan menemukan tombol dapat dilaporkan melalui issue publik setelah data pribadi dihapus. Ikuti [panduan kontribusi](CONTRIBUTING.md) agar laporan dapat direproduksi.
