# SIM-SKHPN — Klinik Pratama BNNK Ciamis

Aplikasi web berbasis **Node.js + Express + SQLite** untuk pengelolaan database, penginputan, pelaporan (Excel & PDF), arsip dokumen, serta pencetakan surat resmi di **Klinik Pratama BNN Kabupaten Ciamis**.

## Fitur Utama

- **3 Pilihan Tema Modern**: Executive (Navy & Emerald), Fresh (Teal & Mint), dan Dark (Midnight Slate).
- **Database SKHPN (`Regular` & `0 Rupiah`)**: Tab pemisahan 1-klik, pencarian instan, auto-numbering, cetak **Formulir Registrasi SKHPN** & **Lembar Hasil SKHPN**, serta penyimpanan **Arsip Dokumen Pendukung** (KTP, Billing, Bukti Transfer, Teskit, Pemeriksaan).
- **Layanan Surat Klinik Terpisah**:
  - **Surat Keterangan Sehat** (tanda vital lengkap + cetak A4)
  - **Surat Keterangan Buta Warna** (database & penomoran terpisah + cetak A4)
  - **Surat Keterangan Sakit** (hitung lama hari & terbilang otomatis + cetak A4)
- **Stok Alat Tes Urine (`Regular` & `0 Rupiah`)**: Pemisahan saldo stok otomatis dan potong stok saat input SKHPN.
- **Pemeriksaan Lab**: Catatan GDS, Kolesterol, dan Asam Urat.
- **Laporan Excel (`.xlsx`) & PDF (`.pdf`)**: Export per **Triwulan 1–4**, **Tahunan**, dan **Bulanan** (terpisah `Regular`, `0 Rupiah`, atau gabungan) dengan kolom ramping (`NO`, `TANGGAL`, `NO. SKHPN`, `NAMA`, `KATEGORI KEPERLUAN`).
- **Extension Chrome / Edge (`extension/`)**: Sinkronisasi 1-klik dari halaman *Detail Permohonan SKHPN* di `boss.bnn.go.id` sekaligus arsip otomatis dokumen pendukung.

## Cara Menjalankan di Komputer Lokal (Windows)

1. Pastikan **Node.js** (v18 atau lebih baru) sudah terpasang.
2. **Mode Tersembunyi (Tanpa Jendela CMD Hitam — Rekomendasi)**:
   - Klik ganda **`Jalankan_SIM-SKHPN.vbs`** (otomatis menjalankan server di latar belakang & langsung membuka `http://localhost:3000` di browser).
   - Untuk mematikan server latar belakang, klik ganda **`Hentikan_SIM-SKHPN.bat`**.
3. **Mode CMD Biasa (untuk melihat log)**:
   - Klik ganda **`run.bat`** (otomatis `npm install` jika belum ada, menjalankan server, lalu membuka browser).
4. Atau lewat terminal manual:
   ```bash
   npm install
   npm start
   ```
5. Untuk mengimpor database Excel lama (`DATA_BASE3.xlsm`):
   - Lewat web: buka menu **Laporan & Excel** → **Import Database Excel**, atau
   - Lewat terminal:
     ```bash
     node src/import-cli.js path/ke/DATA_BASE3.xlsm --replace
     ```

## Cara Pasang Extension BOSS BNN (Edge / Chrome)

Lihat panduan lengkap di [`extension/README.md`](extension/README.md):
1. Buka `edge://extensions` (Microsoft Edge) atau `chrome://extensions` (Google Chrome).
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked** → pilih folder `extension/` dari repositori ini.

## Privasi Data

File database lokal (`data/*.db`), folder arsip (`data/arsip/`), folder `uploads/`, dan seluruh file Excel (`*.xlsm`, `*.xlsx`, `*.xls`) dikecualikan melalui `.gitignore` sehingga **tidak pernah ikut terunggah ke GitHub**.
