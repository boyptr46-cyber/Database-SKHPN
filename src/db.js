const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, 'skhpn.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS skhpn (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    no_urut INTEGER,
    tanggal_registrasi TEXT,
    tanggal_terbit TEXT,
    nomor_registrasi TEXT,
    nomor_skhpn TEXT,
    nik TEXT,
    nama TEXT NOT NULL,
    tempat_tanggal_lahir TEXT,
    jenis_kelamin TEXT,
    alamat TEXT,
    pekerjaan TEXT,
    kategori_pekerjaan TEXT,
    jenis_pemohon TEXT DEFAULT 'regular',
    keperluan TEXT,
    no_ponsel TEXT,
    email TEXT,
    terindikasi TEXT DEFAULT 'Tidak Terindikasi',
    umur TEXT,
    bulan TEXT,
    catatan TEXT,
    skrining_dast10 TEXT DEFAULT 'Tidak Ditemukan Indikasi Masalah',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS surat_sehat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    no_urut INTEGER,
    nomor_surat TEXT,
    nama TEXT NOT NULL,
    tempat_tanggal_lahir TEXT,
    umur TEXT,
    alamat TEXT,
    pekerjaan TEXT,
    keperluan TEXT,
    bb TEXT,
    tb TEXT,
    td TEXT,
    nadi TEXT,
    respirasi TEXT,
    suhu TEXT,
    status_sehat TEXT DEFAULT 'SEHAT',
    status_buta_warna TEXT DEFAULT 'TIDAK BUTA WARNA',
    tanggal TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS surat_buta_warna (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    no_urut INTEGER,
    nomor_surat TEXT,
    nama TEXT NOT NULL,
    tempat_tanggal_lahir TEXT,
    umur TEXT,
    alamat TEXT,
    pekerjaan TEXT,
    keperluan TEXT,
    status_buta_warna TEXT DEFAULT 'TIDAK BUTA WARNA',
    tanggal TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS surat_sakit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    no_urut INTEGER,
    nomor_surat TEXT,
    nama TEXT NOT NULL,
    tempat_tanggal_lahir TEXT,
    umur TEXT,
    alamat TEXT,
    pekerjaan TEXT,
    tanggal_mulai TEXT,
    tanggal_sampai TEXT,
    lama_hari INTEGER DEFAULT 1,
    terbilang TEXT DEFAULT 'Satu',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS rekap_alat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tanggal TEXT,
    jenis_alat TEXT DEFAULT 'Regular',
    penambahan INTEGER DEFAULT 0,
    pemakaian INTEGER DEFAULT 0,
    keterangan TEXT,
    skhpn_id INTEGER,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS pemeriksaan_lab (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nama TEXT NOT NULL,
    tanggal TEXT,
    gds TEXT,
    kolesterol TEXT,
    asam_urat TEXT,
    keterangan TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS skhpn_arsip (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    skhpn_id INTEGER NOT NULL,
    jenis_dokumen TEXT NOT NULL,
    nama_file TEXT NOT NULL,
    file_path TEXT NOT NULL,
    mime_type TEXT,
    source_url TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS daftar_layanan_skhpn (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tanggal TEXT NOT NULL,
    nama_petugas TEXT NOT NULL,
    jumlah_layanan INTEGER DEFAULT 1,
    jenis_layanan TEXT DEFAULT 'Regular',
    keterangan TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS master_penandatangan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    peran TEXT NOT NULL DEFAULT 'Dokter',
    nama TEXT NOT NULL,
    jabatan TEXT DEFAULT '',
    no_sipp TEXT DEFAULT '',
    aktif INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_skhpn_tanggal ON skhpn(tanggal_registrasi);
  CREATE INDEX IF NOT EXISTS idx_skhpn_bulan ON skhpn(bulan);
  CREATE INDEX IF NOT EXISTS idx_skhpn_nama ON skhpn(nama);
  CREATE INDEX IF NOT EXISTS idx_skhpn_jenis ON skhpn(jenis_pemohon);
  CREATE INDEX IF NOT EXISTS idx_arsip_skhpn ON skhpn_arsip(skhpn_id);
  CREATE INDEX IF NOT EXISTS idx_sehat_tanggal ON surat_sehat(tanggal);
  CREATE INDEX IF NOT EXISTS idx_bw_tanggal ON surat_buta_warna(tanggal);
  CREATE INDEX IF NOT EXISTS idx_sakit_tanggal ON surat_sakit(tanggal_mulai);
  CREATE INDEX IF NOT EXISTS idx_daftar_layanan_tanggal ON daftar_layanan_skhpn(tanggal);
`);

// Safe migration: add jenis_alat to existing rekap_alat table if missing
const alatCols = db.prepare('PRAGMA table_info(rekap_alat)').all().map((c) => c.name);
if (!alatCols.includes('jenis_alat')) {
  db.exec(`ALTER TABLE rekap_alat ADD COLUMN jenis_alat TEXT DEFAULT 'Regular'`);
}
// Safe migration: add diagnosa to existing surat_sakit table if missing
const sakitCols = db.prepare('PRAGMA table_info(surat_sakit)').all().map((c) => c.name);
if (!sakitCols.includes('diagnosa')) {
  db.exec(`ALTER TABLE surat_sakit ADD COLUMN diagnosa TEXT DEFAULT ''`);
}
db.exec(`
  UPDATE rekap_alat SET jenis_alat = '0 Rupiah'
  WHERE LOWER(COALESCE(keterangan, '')) LIKE '%0 rupiah%'
     OR LOWER(COALESCE(keterangan, '')) LIKE '%0 rp%'
     OR LOWER(COALESCE(keterangan, '')) LIKE '%nol rupiah%';
  UPDATE rekap_alat SET jenis_alat = 'Regular'
  WHERE jenis_alat IS NULL OR TRIM(jenis_alat) = '';
`);

// Normalize jenis_pemohon values to 'Regular' or '0 Rupiah'
db.exec(`
  UPDATE skhpn SET jenis_pemohon = '0 Rupiah'
  WHERE LOWER(TRIM(COALESCE(jenis_pemohon, ''))) LIKE '%0%'
     OR LOWER(TRIM(COALESCE(jenis_pemohon, ''))) LIKE '%nol%'
     OR LOWER(TRIM(COALESCE(jenis_pemohon, ''))) LIKE '%gratis%';
  UPDATE skhpn SET jenis_pemohon = 'Regular'
  WHERE jenis_pemohon IS NULL
     OR TRIM(jenis_pemohon) = ''
     OR LOWER(TRIM(jenis_pemohon)) IN ('regular', 'reguler');
`);

const defaultSettings = {
  nama_instansi: 'KLINIK PRATAMA "BNNK CIAMIS"',
  sub_instansi: 'BADAN NARKOTIKA NASIONAL KABUPATEN CIAMIS',
  alamat: 'Jalan Mr. Iwa Kusumasumantri Blok. 12 Kertasari Ciamis 46213',
  telepon: '(0265) 771899 / Faximili : (0265) 775093',
  email: 'klinikpratamabnnkciamis@gmail.com / bnnkab_ciamis@bnn.go.id',
  kota: 'Ciamis',
  dokter_jabatan: 'Dokter Pemeriksa',
  dokter_nama: 'dr. Irfan Aktori Abdillah',
  dokter_sip: 'SIP. 500.16.7.4/120.2/dr/DPMPTSP.03/CMS/III/2024',
  dokter_nip: 'NIP. 199112122024211002',
  admin_jabatan: 'Admin Layanan SKHPN',
  admin_nama: 'Admin Klinik Pratama BNNK Ciamis',
  admin_sip: '',
  target_tahunan: '150',
  kode_skhpn: '3200-3207',
  arsip_dir: '',
};

const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(defaultSettings)) {
  insertSetting.run(k, v);
}

// Seed master_penandatangan once if empty
const masterCount = db.prepare('SELECT COUNT(*) AS c FROM master_penandatangan').get().c;
if (masterCount === 0) {
  const getSet = (k, fb) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? fb);
  const insMaster = db.prepare('INSERT INTO master_penandatangan (peran, nama, jabatan, no_sipp, aktif) VALUES (?, ?, ?, ?, ?)');
  insMaster.run('Dokter', getSet('dokter_nama', defaultSettings.dokter_nama), getSet('dokter_jabatan', 'Dokter Pemeriksa'), getSet('dokter_sip', defaultSettings.dokter_sip), 1);
  insMaster.run('Admin', getSet('admin_nama', defaultSettings.admin_nama), getSet('admin_jabatan', 'Admin Layanan SKHPN'), getSet('admin_sip', ''), 1);
}

module.exports = db;
