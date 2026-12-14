# Cara Pasang Extension SIM-SKHPN Sync (Edge & Chrome)

Extension ini mengambil seluruh data **Detail Permohonan SKHPN** + mendownload & mengarsipkan dokumen pendukung (**KTP, Billing, Bukti Transfer, Teskit, Pemeriksaan**) dari `boss.bnn.go.id` langsung ke aplikasi **SIM-SKHPN** dalam 1 kali klik.

## Langkah Instalasi (Microsoft Edge / Google Chrome)

1. Pastikan aplikasi Node.js **SIM-SKHPN** sedang berjalan (`npm start` → `http://localhost:8884`).
2. Buka browser **Microsoft Edge** lalu ketik di address bar:
   - Edge: `edge://extensions`
   - Chrome: `chrome://extensions`
3. Aktifkan **Developer mode** (Mode pengembang).
4. Klik **Load unpacked** (Muat yang belum dikemas) → pilih folder `extension/` dari proyek ini.
5. Selesai! Extension **SIM-SKHPN Sync** langsung aktif.

## Cara Pemakaian Harian

1. Buka halaman detail pemohon di `https://boss.bnn.go.id/admin_skhpn/detail_permohonan_skhpn/...` seperti biasa.
2. Di pojok kanan bawah akan muncul tombol hijau **`⚡ Kirim ke SIM-SKHPN + Arsip`**.
3. Klik tombol tersebut:
   - Seluruh biodata, Nomor SKHPN, Jenis Permohonan (**Regular / 0 Rupiah**), Tanggal Kunjungan, DAST-10, dan Indikasi otomatis tersimpan ke **SIM-SKHPN** (anti duplikat).
   - Seluruh dokumen pendukung (KTP, Billing, Bukti Transfer, Teskit, Pemeriksaan) otomatis tersimpan ke folder arsip server SIM-SKHPN **dan** ter-download rapi ke folder `Downloads/Arsip_SKHPN/<Nama>_<NoReg>/`.
