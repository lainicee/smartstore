# SmartStore — Fullstack Prototype

Prototype frontend untuk sistem manajemen toko kecil. Dibuat menggunakan HTML, CSS, dan JavaScript vanilla.

## Fitur yang sudah tersedia

- Dashboard ringkasan produk, stok, transaksi hari ini, dan estimasi laba.
- Grafik pendapatan 7 hari terakhir dengan perbandingan terhadap 7 hari sebelumnya.
- CRUD produk (tambah, edit, hapus).
- Pencatatan barang masuk dan keluar.
- Halaman peringatan khusus dengan jumlah badge untuk stok menipis/habis dan produk yang segera atau sudah kedaluwarsa.
- Kasir/POS, keranjang, hitung total dan kembalian.
- Checkout mengurangi stok otomatis dan mencatat transaksi.
- Pembayaran sebagian dapat dicatat, lalu dilunasi bertahap dari riwayat transaksi; riwayat pembayaran tampil di struk dan sisa tagihan tampil di laporan.
- Cetak nota melalui dialog print browser (bisa Save as PDF).
- Riwayat transaksi dan cetak ulang nota.
- Laporan pendapatan, modal, laba kotor, dan kerugian.
- Katalog publik untuk pelanggan dengan status ketersediaan stok.
- Login admin dengan email dan kata sandi melalui Supabase Auth.
- Produk, transaksi, inventaris, dan kerugian disimpan ke Supabase per akun.
- Halaman profil untuk mengubah nama, nomor telepon, nama toko, dan kata sandi akun.
- Foto profil privat yang disimpan di Supabase Storage.
- Responsive untuk layar desktop dan ponsel.

## Catatan penting

Login admin menggunakan Supabase Auth. Informasi profil disimpan pada metadata pengguna Supabase, sedangkan email hanya ditampilkan sebagai informasi akun. Perubahan kata sandi menggunakan Supabase Auth. Halaman profil hanya menampilkan role dari `app_metadata` jika telah diatur; halaman ini tidak memberikan atau memvalidasi hak administrator. Aplikasi tidak menyediakan form pendaftaran; buat akun admin di Supabase Dashboard pada Authentication > Users dan nonaktifkan pendaftaran publik di pengaturan Auth jika hanya admin yang boleh memiliki akun. Katalog tetap dapat dibuka tanpa login.

Jalankan SQL berikut di Supabase SQL Editor untuk membuat penyimpanan data toko. Data disimpan sebagai satu snapshot per akun Supabase dan dilindungi RLS serta kontrol revisi saat beberapa sesi menyimpan bersamaan. Saat akun belum memiliki data cloud, data lama `localStorage` browser diimpor otomatis; jika cloud sudah berisi data, data cloud menjadi sumber utama dan salinan lokal lama dicadangkan di browser, bukan digabung atau ditimpa.

Login ini membatasi tampilan aplikasi, tetapi bukan pengganti validasi role administrator dan kebijakan RLS yang sesuai untuk aplikasi produksi. Tabel penyimpanan membatasi data ke akun Supabase yang membuatnya; akun yang berbeda memiliki data toko terpisah.

Tombol "Lihat Toko" menyimulasikan tampilan pelanggan. Untuk demo, admin dapat menambahkan produk atau melakukan transaksi, lalu membuka katalog untuk melihat perubahan status stok.

## Struktur folder

```text
smartstore-prototype/
├── index.html
├── README.md
├── css/
│   └── style.css
└── js/
    ├── app.js
    ├── store-data.js
    └── supabase.js
```
