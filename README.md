# SmartStore — Frontend Prototype

Prototype frontend untuk sistem manajemen toko kecil. Dibuat menggunakan HTML, CSS, dan JavaScript vanilla.

## Menjalankan

1. Extract folder `smartstore-prototype`.
2. Buka folder di VS Code.
3. Jalankan `index.html` menggunakan ekstensi Live Server, atau jalankan server lokal:
   - Python: `python -m http.server 5500`
   - Buka `http://localhost:5500`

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

```sql
create table if not exists public.smartstore_store_state (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{"products":[],"transactions":[],"movements":[],"losses":[]}'::jsonb,
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);

alter table public.smartstore_store_state enable row level security;
revoke all on table public.smartstore_store_state from anon, authenticated;
grant select on table public.smartstore_store_state to authenticated;

drop policy if exists "Users read own SmartStore data" on public.smartstore_store_state;
create policy "Users read own SmartStore data"
on public.smartstore_store_state
for select
to authenticated
using (owner_id = auth.uid());

create or replace function public.smartstore_save_state(
  p_expected_revision integer,
  p_data jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  current_revision integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if jsonb_typeof(p_data) is distinct from 'object'
    or jsonb_typeof(p_data->'products') is distinct from 'array'
    or jsonb_typeof(p_data->'transactions') is distinct from 'array'
    or jsonb_typeof(p_data->'movements') is distinct from 'array'
    or jsonb_typeof(p_data->'losses') is distinct from 'array' then
    raise exception 'Invalid SmartStore data';
  end if;

  insert into public.smartstore_store_state (owner_id)
  values (current_user_id)
  on conflict (owner_id) do nothing;

  select revision into current_revision
  from public.smartstore_store_state
  where owner_id = current_user_id
  for update;

  if current_revision is distinct from p_expected_revision then
    raise exception 'Store data changed in another session'
      using errcode = '40001';
  end if;

  update public.smartstore_store_state
  set data = jsonb_build_object(
        'products', p_data->'products',
        'transactions', p_data->'transactions',
        'movements', p_data->'movements',
        'losses', p_data->'losses'
      ),
      revision = current_revision + 1,
      updated_at = now()
  where owner_id = current_user_id;

  return current_revision + 1;
end;
$$;

revoke all on function public.smartstore_save_state(integer, jsonb) from public, anon, authenticated;
grant execute on function public.smartstore_save_state(integer, jsonb) to authenticated;
```

Untuk mengaktifkan foto profil, jalankan SQL berikut di Supabase SQL Editor. Bucket `avatars` bersifat privat; kebijakan Storage membatasi setiap pengguna ke folder dengan ID pengguna mereka sendiri. Foto PNG, JPG, atau WebP hingga 2 MB dapat diunggah.

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

create policy "Users manage their own avatars"
on storage.objects
for all
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);
```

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
