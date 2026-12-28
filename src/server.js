const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const db = require('./db');
const { importExcelFile, BULAN_ID, getBulanFromISO } = require('./importer');
const { registerUpdateRoute } = require('./update');

const app = express();
const PORT = process.env.PORT || 8884;

app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  if (
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('extension://') ||
    origin === 'https://boss.bnn.go.id' ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1')
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
registerUpdateRoute(app, path.join(__dirname, '..'));

const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const arsipDir = path.join(__dirname, '..', 'Arsip_SKHPN');
if (!fs.existsSync(arsipDir)) fs.mkdirSync(arsipDir, { recursive: true });
const upload = multer({ dest: uploadDir });

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function toRomanMonth(isoDate) {
  const d = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? new Date(isoDate + 'T00:00:00') : new Date();
  return ROMAN[d.getMonth()] || 'I';
}

function getYearFromISO(isoDate) {
  if (isoDate && /^\d{4}/.test(isoDate)) return isoDate.slice(0, 4);
  return String(new Date().getFullYear());
}

function getSettingsMap() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function terbilangHari(n) {
  const num = parseInt(n, 10) || 1;
  const words = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
  if (num < 12) return words[num];
  if (num < 20) return words[num - 10] + ' Belas';
  if (num < 100) {
    const p = Math.floor(num / 10);
    const s = num % 10;
    return words[p] + ' Puluh' + (s ? ' ' + words[s] : '');
  }
  return String(num);
}

// ======================== SETTINGS ========================
app.get('/api/settings', (req, res) => {
  res.json(getSettingsMap());
});

app.put('/api/settings', (req, res) => {
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const tx = db.transaction((body) => {
    for (const [k, v] of Object.entries(body)) {
      stmt.run(k, String(v ?? ''));
    }
  });
  tx(req.body || {});
  res.json({ ok: true, settings: getSettingsMap() });
});

// ======================== DASHBOARD STATS ========================
app.get('/api/stats', (req, res) => {
  const settings = getSettingsMap();
  const target = parseInt(settings.target_tahunan, 10) || 150;
  const jenis = String(req.query.jenis || '').trim();
  const hasJenis = jenis.toLowerCase() === 'regular' || jenis.toLowerCase() === '0 rupiah';

  const totalSkhpnAll = db.prepare('SELECT COUNT(*) as c FROM skhpn').get().c;
  const totalRegular = db.prepare("SELECT COUNT(*) as c FROM skhpn WHERE LOWER(COALESCE(jenis_pemohon,'Regular')) = 'regular'").get().c;
  const total0Rupiah = db.prepare("SELECT COUNT(*) as c FROM skhpn WHERE LOWER(COALESCE(jenis_pemohon,'')) = '0 rupiah'").get().c;
  const totalSkhpn = hasJenis ? (jenis.toLowerCase() === '0 rupiah' ? total0Rupiah : totalRegular) : totalSkhpnAll;

  const totalSehat = db.prepare('SELECT COUNT(*) as c FROM surat_sehat').get().c;
  const totalButaWarna = db.prepare('SELECT COUNT(*) as c FROM surat_buta_warna').get().c;
  const totalSakit = db.prepare('SELECT COUNT(*) as c FROM surat_sakit').get().c;
  const totalLab = db.prepare('SELECT COUNT(*) as c FROM pemeriksaan_lab').get().c;

  const stokAll = db.prepare('SELECT COALESCE(SUM(penambahan), 0) as tambah, COALESCE(SUM(pemakaian), 0) as pakai FROM rekap_alat').get();
  const stokRegRow = db.prepare("SELECT COALESCE(SUM(penambahan), 0) as tambah, COALESCE(SUM(pemakaian), 0) as pakai FROM rekap_alat WHERE LOWER(COALESCE(jenis_alat,'Regular')) = 'regular'").get();
  const stok0RpRow = db.prepare("SELECT COALESCE(SUM(penambahan), 0) as tambah, COALESCE(SUM(pemakaian), 0) as pakai FROM rekap_alat WHERE LOWER(COALESCE(jenis_alat,'')) = '0 rupiah'").get();

  const sisaAlatTotal = (stokAll.tambah || 0) - (stokAll.pakai || 0);
  const sisaAlatRegular = (stokRegRow.tambah || 0) - (stokRegRow.pakai || 0);
  const sisaAlat0Rupiah = (stok0RpRow.tambah || 0) - (stok0RpRow.pakai || 0);

  const activeStokRow = hasJenis ? (jenis.toLowerCase() === '0 rupiah' ? stok0RpRow : stokRegRow) : stokAll;
  const sisaAlat = (activeStokRow.tambah || 0) - (activeStokRow.pakai || 0);

  const whereJenis = hasJenis ? "WHERE LOWER(COALESCE(jenis_pemohon,'Regular')) = LOWER(?)" : '';
  const jenisParams = hasJenis ? [jenis] : [];

  const byBulanRaw = db.prepare(`SELECT bulan, COUNT(*) as count FROM skhpn ${whereJenis} GROUP BY bulan`).all(...jenisParams);
  const bulanMap = {};
  for (const r of byBulanRaw) {
    if (r.bulan) bulanMap[r.bulan.toLowerCase()] = (bulanMap[r.bulan.toLowerCase()] || 0) + r.count;
  }
  const byBulan = BULAN_ID.map((b) => ({ bulan: b, count: bulanMap[b.toLowerCase()] || 0 }));

  const byKategoriRaw = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(kategori_pekerjaan), ''), 'Lain - Lain') as label, COUNT(*) as count
    FROM skhpn ${whereJenis} GROUP BY label
  `).all(...jenisParams);
  const KATEGORI_LIST = [
    'Pekerjaan',
    'Pendidikan',
    'Kedinasan (ASN/TNI/Polri)',
    'Kebijakan Perusahaan',
    'Lain - Lain',
  ];
  const katMap = {};
  for (const r of byKategoriRaw) {
    katMap[r.label] = (katMap[r.label] || 0) + r.count;
  }
  const byKategori = KATEGORI_LIST.map((label) => ({ label, count: katMap[label] || 0 }));
  for (const [label, count] of Object.entries(katMap)) {
    if (!KATEGORI_LIST.includes(label)) byKategori.push({ label, count });
  }

  const byGender = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(jenis_kelamin), ''), 'Lainnya') as label, COUNT(*) as count
    FROM skhpn ${whereJenis} GROUP BY label ORDER BY count DESC
  `).all(...jenisParams);

  const byHasil = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(terindikasi), ''), 'Tidak Terindikasi') as label, COUNT(*) as count
    FROM skhpn ${whereJenis} GROUP BY label ORDER BY count DESC
  `).all(...jenisParams);

  const byJenis = [
    { label: 'Regular', count: totalRegular },
    { label: '0 Rupiah', count: total0Rupiah },
  ];

  const recentSkhpn = db.prepare(`SELECT * FROM skhpn ${whereJenis} ORDER BY id DESC LIMIT 6`).all(...jenisParams);

  res.json({
    activeJenis: hasJenis ? jenis : '',
    kpi: {
      totalSkhpn,
      totalSkhpnAll,
      totalRegular,
      total0Rupiah,
      target,
      capaianPersen: target > 0 ? Math.round((totalSkhpn / target) * 1000) / 10 : 0,
      sisaAlat,
      sisaAlatTotal,
      sisaAlatRegular,
      sisaAlat0Rupiah,
      totalTambahAlat: activeStokRow.tambah || 0,
      totalPakaiAlat: activeStokRow.pakai || 0,
      totalSehat,
      totalButaWarna,
      totalSakit,
      totalLab,
    },
    byBulan,
    byKategori,
    byGender,
    byHasil,
    byJenis,
    recentSkhpn,
  });
});

// ======================== SKHPN ========================
app.get('/api/skhpn/next-number', (req, res) => {
  const settings = getSettingsMap();
  const tanggal = req.query.tanggal || new Date().toISOString().slice(0, 10);
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM skhpn').get();
  const nextUrut = (maxRow.m || 0) + 1;
  const roman = toRomanMonth(tanggal);
  const year = getYearFromISO(tanggal);
  const kode = settings.kode_skhpn || '3200-3207';
  const regCode = crypto.randomBytes(6).toString('hex') + 'a';
  res.json({
    no_urut: nextUrut,
    nomor_registrasi: regCode,
    nomor_skhpn: `SKHPN - ${nextUrut}/${roman}/${kode}/${year}/BNN`,
    bulan: getBulanFromISO(tanggal),
  });
});

function detectStatusProses(nomorSkhpn, explicitStatus) {
  const exp = String(explicitStatus || '').trim().toLowerCase();
  if (exp === 'registrasi') return 'Registrasi';
  if (exp === 'selesai') return 'Selesai';
  const no = String(nomorSkhpn || '').trim();
  return (no && no !== '-') ? 'Selesai' : 'Registrasi';
}

function ensureAlatDeductedForSkhpn(skhpnId, tgl, jenisAlat, nama) {
  const exists = db.prepare('SELECT id FROM rekap_alat WHERE skhpn_id = ?').get(skhpnId);
  if (exists) return false;
  db.prepare(`
    INSERT INTO rekap_alat (tanggal, jenis_alat, penambahan, pemakaian, keterangan, skhpn_id)
    VALUES (?, ?, 0, 1, ?, ?)
  `).run(tgl, jenisAlat || 'Regular', `Terpakai SKHPN (${jenisAlat || 'Regular'}) - ${nama}`, skhpnId);
  return true;
}

app.get('/api/skhpn', (req, res) => {
  const { q = '', bulan = '', kategori = '', terindikasi = '', jenis = '', status = '' } = req.query;
  const where = [];
  const params = [];
  if (q.trim()) {
    where.push('(nama LIKE ? OR nik LIKE ? OR nomor_skhpn LIKE ? OR nomor_registrasi LIKE ? OR alamat LIKE ? OR keperluan LIKE ?)');
    const like = `%${q.trim()}%`;
    params.push(like, like, like, like, like, like);
  }
  if (bulan) {
    where.push('LOWER(bulan) = LOWER(?)');
    params.push(bulan);
  }
  if (kategori) {
    where.push('kategori_pekerjaan = ?');
    params.push(kategori);
  }
  if (terindikasi) {
    where.push('terindikasi = ?');
    params.push(terindikasi);
  }
  if (jenis) {
    where.push('LOWER(jenis_pemohon) = LOWER(?)');
    params.push(jenis);
  }
  if (status) {
    where.push("LOWER(COALESCE(status_proses, 'Selesai')) = LOWER(?)");
    params.push(status);
  }
  const sql = `
    SELECT s.*, (SELECT COUNT(*) FROM skhpn_arsip a WHERE a.skhpn_id = s.id) as arsip_count
    FROM skhpn s
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY s.id DESC
  `;
  res.json(db.prepare(sql).all(...params));
});

app.get('/api/skhpn/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json(row);
});

app.post('/api/skhpn', (req, res) => {
  const b = req.body || {};
  if (!b.nama || !String(b.nama).trim()) {
    return res.status(400).json({ error: 'Nama pemohon wajib diisi' });
  }
  const tglReg = b.tanggal_registrasi || new Date().toISOString().slice(0, 10);
  const tglTerbit = b.tanggal_terbit || tglReg;
  const bulan = b.bulan || getBulanFromISO(tglReg);
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM skhpn').get();
  const noUrut = parseInt(b.no_urut, 10) || (maxRow.m + 1);
  const terindikasi = b.terindikasi || 'Tidak Terindikasi';
  const dast = b.skrining_dast10 || (terindikasi.toLowerCase().includes('tidak') ? 'Tidak Ditemukan Indikasi Masalah' : 'Ditemukan Indikasi Masalah');
  const statusProses = detectStatusProses(b.nomor_skhpn, b.status_proses);

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO skhpn (
        no_urut, tanggal_registrasi, tanggal_terbit, nomor_registrasi, nomor_skhpn,
        nik, nama, tempat_tanggal_lahir, jenis_kelamin, alamat, pekerjaan,
        kategori_pekerjaan, jenis_pemohon, keperluan, no_ponsel, email,
        terindikasi, umur, bulan, catatan, skrining_dast10, status_proses
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      noUrut, tglReg, tglTerbit, b.nomor_registrasi || '', b.nomor_skhpn || '',
      b.nik || '', String(b.nama).trim(), b.tempat_tanggal_lahir || '', b.jenis_kelamin || 'Laki-laki',
      b.alamat || '', b.pekerjaan || '', b.kategori_pekerjaan || 'Pekerjaan',
      b.jenis_pemohon || 'Regular', b.keperluan || '', b.no_ponsel || '', b.email || '',
      terindikasi, ensureUmur(b.umur, b.tempat_tanggal_lahir), bulan, b.catatan || '', dast, statusProses
    );

    if (statusProses === 'Selesai' && b.potong_stok_alat !== false) {
      ensureAlatDeductedForSkhpn(info.lastInsertRowid, tglReg, b.jenis_pemohon || 'Regular', String(b.nama).trim());
    }

    return info.lastInsertRowid;
  });

  const id = tx();
  res.status(201).json(db.prepare('SELECT * FROM skhpn WHERE id = ?').get(id));
});

app.put('/api/skhpn/:id', (req, res) => {
  const b = req.body || {};
  const existing = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Data tidak ditemukan' });

  const tglReg = b.tanggal_registrasi ?? existing.tanggal_registrasi;
  const bulan = b.bulan || getBulanFromISO(tglReg, existing.bulan);
  const terindikasi = b.terindikasi ?? existing.terindikasi;
  const dast = b.skrining_dast10 ?? (terindikasi.toLowerCase().includes('tidak') ? 'Tidak Ditemukan Indikasi Masalah' : 'Ditemukan Indikasi Masalah');
  const nextNoSkhpn = b.nomor_skhpn ?? existing.nomor_skhpn;
  const statusProses = detectStatusProses(nextNoSkhpn, b.status_proses ?? (nextNoSkhpn !== existing.nomor_skhpn ? '' : existing.status_proses));

  db.prepare(`
    UPDATE skhpn SET
      no_urut = ?, tanggal_registrasi = ?, tanggal_terbit = ?, nomor_registrasi = ?, nomor_skhpn = ?,
      nik = ?, nama = ?, tempat_tanggal_lahir = ?, jenis_kelamin = ?, alamat = ?, pekerjaan = ?,
      kategori_pekerjaan = ?, jenis_pemohon = ?, keperluan = ?, no_ponsel = ?, email = ?,
      terindikasi = ?, umur = ?, bulan = ?, catatan = ?, skrining_dast10 = ?, status_proses = ?
    WHERE id = ?
  `).run(
    b.no_urut ?? existing.no_urut, tglReg, b.tanggal_terbit ?? existing.tanggal_terbit,
    b.nomor_registrasi ?? existing.nomor_registrasi, nextNoSkhpn,
    b.nik ?? existing.nik, b.nama ?? existing.nama, b.tempat_tanggal_lahir ?? existing.tempat_tanggal_lahir,
    b.jenis_kelamin ?? existing.jenis_kelamin, b.alamat ?? existing.alamat, b.pekerjaan ?? existing.pekerjaan,
    b.kategori_pekerjaan ?? existing.kategori_pekerjaan, b.jenis_pemohon ?? existing.jenis_pemohon,
    b.keperluan ?? existing.keperluan, b.no_ponsel ?? existing.no_ponsel, b.email ?? existing.email,
    terindikasi, ensureUmur(b.umur ?? existing.umur, b.tempat_tanggal_lahir ?? existing.tempat_tanggal_lahir), bulan, b.catatan ?? existing.catatan, dast, statusProses,
    req.params.id
  );

  if (statusProses === 'Selesai' && b.potong_stok_alat !== false) {
    ensureAlatDeductedForSkhpn(existing.id, tglReg, b.jenis_pemohon ?? existing.jenis_pemohon, b.nama ?? existing.nama);
  }

  res.json(db.prepare('SELECT * FROM skhpn WHERE id = ?').get(req.params.id));
});

app.delete('/api/skhpn/:id', (req, res) => {
  db.prepare('DELETE FROM rekap_alat WHERE skhpn_id = ?').run(req.params.id);
  const arsips = db.prepare('SELECT file_path FROM skhpn_arsip WHERE skhpn_id = ?').all(req.params.id);
  for (const a of arsips) {
    if (a.file_path && fs.existsSync(a.file_path)) {
      try { fs.unlinkSync(a.file_path); } catch (_) {}
    }
  }
  db.prepare('DELETE FROM skhpn_arsip WHERE skhpn_id = ?').run(req.params.id);
  const info = db.prepare('DELETE FROM skhpn WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json({ ok: true });
});

// ======================== SYNC BOSS BNN & ARSIP DOKUMEN ========================
function parseBossDateToISO(str) {
  const s = String(str || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  return new Date().toISOString().slice(0, 10);
}

function guessKategoriFromKeperluan(keperluan, pekerjaan) {
  const txt = `${keperluan || ''} ${pekerjaan || ''}`.toLowerCase();
  if (/(pns|cpns|pppk|asn|tni|polri|kedinasan|kemen|pemda|dinas)/.test(txt)) return 'Kedinasan (ASN/TNI/Polri)';
  if (/(kuliah|universitas|sekolah|ppg|pendidikan|beasiswa|mahasiswa|pelajar|akademi)/.test(txt)) return 'Pendidikan';
  if (/(kebijakan perusahaan|perusahaan|pt\.|bumn|pkwt|kontrak|karyawan)/.test(txt)) return 'Kebijakan Perusahaan';
  if (/(lamaran|melamar|kerja|pekerjaan|rekrutmen)/.test(txt)) return 'Pekerjaan';
  return 'Lain - Lain';
}

const BULAN_UMUR = { januari:0, februari:1, maret:2, april:3, mei:4, juni:5, juli:6, agustus:7, september:8, oktober:9, november:10, desember:11 };
function parseTanggalLahir(ttl) {
  const str = String(ttl || '').toLowerCase();
  let m = str.match(/(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+(\d{4})/);
  if (m) return new Date(+m[3], BULAN_UMUR[m[2]], +m[1]);
  m = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = str.match(/(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = str.match(/(\d{4})/);
  if (m) return new Date(+m[1], 0, 1);
  return null;
}
function calcAgeStr(ttl, ref = new Date()) {
  const lahir = parseTanggalLahir(ttl);
  if (!lahir || isNaN(lahir) || lahir.getFullYear() <= 1920 || lahir > ref) return '';
  let umur = ref.getFullYear() - lahir.getFullYear();
  const belumUltah = ref.getMonth() < lahir.getMonth() || (ref.getMonth() === lahir.getMonth() && ref.getDate() < lahir.getDate());
  if (belumUltah) umur--;
  return umur >= 0 ? `${umur} tahun` : '';
}
// Umur tidak boleh kosong: hitung dari tanggal lahir; bila tidak bisa, penanda jelas.
function ensureUmur(umur, ttl) {
  const hitung = calcAgeStr(ttl);
  if (hitung) return hitung;
  const ada = String(umur || '').trim();
  if (ada) { const n = ada.match(/(\d+)/); return n ? `${n[1]} tahun` : ada; }
  return '-';
}

function sanitizeFileSegment(s) {
  return String(s || 'file').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'file';
}

app.post('/api/skhpn/sync-boss', (req, res) => {
  const b = req.body || {};
  const nama = String(b.nama || '').trim();
  if (!nama) return res.status(400).json({ error: 'Nama pemohon kosong' });

  const tglReg = parseBossDateToISO(b.tanggal_kunjungan || b.tanggal_registrasi);
  const bulan = getBulanFromISO(tglReg);
  const rawJenis = String(b.jenis_permohonan || b.jenis_pemohon || 'Regular').toLowerCase();
  const jenisPemohon = (rawJenis.includes('0') || rawJenis.includes('nol') || rawJenis.includes('gratis')) ? '0 Rupiah' : 'Regular';
  const terindikasi = String(b.terindikasi || 'Tidak Terindikasi').trim() || 'Tidak Terindikasi';
  const dast = String(b.skrining_dast10 || 'Tidak ada masalah yang dilaporkan').trim();
  const umur = ensureUmur(b.umur, b.tempat_tanggal_lahir);
  const kategori = String(b.kategori_pekerjaan || '').trim() || guessKategoriFromKeperluan(b.keperluan, b.pekerjaan);
  const noReg = String(b.nomor_registrasi || '').trim();
  const noSkhpn = String(b.nomor_skhpn || '').trim();

  // Anti-duplicate check by nomor_registrasi or nomor_skhpn
  let existing = null;
  if (noReg) {
    existing = db.prepare('SELECT * FROM skhpn WHERE nomor_registrasi = ?').get(noReg);
  }
  if (!existing && noSkhpn) {
    existing = db.prepare('SELECT * FROM skhpn WHERE nomor_skhpn = ?').get(noSkhpn);
  }

  if (existing) {
    const finalNoSkhpn = noSkhpn || existing.nomor_skhpn;
    const finalStatus = detectStatusProses(finalNoSkhpn, b.status_proses);
    db.prepare(`
      UPDATE skhpn SET
        tanggal_registrasi=?, tanggal_terbit=?, nomor_registrasi=?, nomor_skhpn=?,
        nik=?, nama=?, tempat_tanggal_lahir=?, jenis_kelamin=?, alamat=?, pekerjaan=?,
        kategori_pekerjaan=?, jenis_pemohon=?, keperluan=?, no_ponsel=?, email=?,
        terindikasi=?, umur=?, bulan=?, skrining_dast10=?, status_proses=?
      WHERE id=?
    `).run(
      tglReg, tglReg, noReg || existing.nomor_registrasi, finalNoSkhpn,
      b.nik || existing.nik, nama, b.tempat_tanggal_lahir || existing.tempat_tanggal_lahir,
      b.jenis_kelamin || existing.jenis_kelamin, b.alamat || existing.alamat,
      b.pekerjaan || existing.pekerjaan, kategori, jenisPemohon,
      b.keperluan || existing.keperluan, b.no_ponsel || existing.no_ponsel,
      b.email || existing.email, terindikasi, umur, bulan, dast, finalStatus, existing.id
    );
    if (finalStatus === 'Selesai' && b.potong_stok_alat !== false) {
      ensureAlatDeductedForSkhpn(existing.id, tglReg, jenisPemohon, nama);
    }
    const updated = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(existing.id);
    return res.json({ status: 'updated', status_proses: finalStatus, record: updated });
  }

  const statusProses = detectStatusProses(noSkhpn, b.status_proses);
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM skhpn').get();
  const noUrut = (maxRow.m || 0) + 1;

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO skhpn (
        no_urut, tanggal_registrasi, tanggal_terbit, nomor_registrasi, nomor_skhpn,
        nik, nama, tempat_tanggal_lahir, jenis_kelamin, alamat, pekerjaan,
        kategori_pekerjaan, jenis_pemohon, keperluan, no_ponsel, email,
        terindikasi, umur, bulan, catatan, skrining_dast10, status_proses
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      noUrut, tglReg, tglReg, noReg, noSkhpn,
      b.nik || '', nama, b.tempat_tanggal_lahir || '', b.jenis_kelamin || 'Laki-laki',
      b.alamat || '', b.pekerjaan || '', kategori, jenisPemohon,
      b.keperluan || '', b.no_ponsel || '', b.email || '',
      terindikasi, umur, bulan, b.catatan || 'Sync dari BOSS BNN', dast, statusProses
    );

    if (statusProses === 'Selesai' && b.potong_stok_alat !== false) {
      ensureAlatDeductedForSkhpn(info.lastInsertRowid, tglReg, jenisPemohon, nama);
    }

    return info.lastInsertRowid;
  });

  const newId = tx();
  res.status(201).json({ status: 'created', status_proses: statusProses, record: db.prepare('SELECT * FROM skhpn WHERE id = ?').get(newId) });
});

app.get('/api/skhpn/:id/arsip', (req, res) => {
  const rows = db.prepare('SELECT id, skhpn_id, jenis_dokumen, nama_file, mime_type, source_url, created_at FROM skhpn_arsip WHERE skhpn_id = ? ORDER BY id ASC').all(req.params.id);
  res.json(rows);
});

function sanitizeWinName(s) {
  return String(s || 'file').replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'file';
}

function getActiveArsipDir() {
  const s = getSettingsMap();
  const custom = String(s.arsip_dir || '').trim();
  if (custom) {
    const resolved = path.resolve(custom);
    if (!fs.existsSync(resolved)) fs.mkdirSync(resolved, { recursive: true });
    return resolved;
  }
  // Jika ada folder Arsip_SKHPN atau Arsip SKHPN sejajar dengan folder aplikasi (misal E:\SKHPN 2028\Arsip SKHPN), gunakan otomatis
  for (const name of ['Arsip_SKHPN', 'Arsip SKHPN']) {
    const siblingDir = path.join(__dirname, '..', '..', name);
    if (fs.existsSync(siblingDir)) {
      return siblingDir;
    }
  }
  if (!fs.existsSync(arsipDir)) fs.mkdirSync(arsipDir, { recursive: true });
  return arsipDir;
}

function resolveApplicantArchiveFolder(skhpn, baseDir) {
  const safeNama = sanitizeWinName(skhpn.nama);

  // 1. Jika pemohon ini sudah punya file arsip yang foldernya masih ada di baseDir, gunakan folder yang sama
  const existingArsip = db.prepare('SELECT file_path FROM skhpn_arsip WHERE skhpn_id = ? ORDER BY id ASC LIMIT 1').get(skhpn.id);
  if (existingArsip && existingArsip.file_path) {
    const existingFolder = path.dirname(existingArsip.file_path);
    if (fs.existsSync(existingFolder) && path.resolve(path.dirname(existingFolder)) === path.resolve(baseDir)) {
      return { folderName: path.basename(existingFolder), targetDir: existingFolder, safeNama };
    }
  }

  // 2. Scan folder di baseDir untuk mencari nomor terkecil yang belum terpakai (mulai dari 001)
  const usedNums = new Set();
  if (fs.existsSync(baseDir)) {
    for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const m = entry.name.match(/^(\d{1,5})\s*[-_\s]/);
      if (m) usedNums.add(parseInt(m[1], 10));
    }
  }

  let nextNum = 1;
  while (usedNums.has(nextNum)) nextNum++;

  const folderName = `${String(nextNum).padStart(3, '0')} - ${safeNama}`;
  const targetDir = path.join(baseDir, folderName);
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
  return { folderName, targetDir, safeNama };
}

app.post('/api/skhpn/:id/arsip', upload.single('file'), (req, res) => {
  const skhpn = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(req.params.id);
  if (!skhpn) return res.status(404).json({ error: 'Data SKHPN tidak ditemukan' });

  const activeBaseDir = getActiveArsipDir();
  const { folderName, targetDir, safeNama } = resolveApplicantArchiveFolder(skhpn, activeBaseDir);

  let jenisDok = sanitizeWinName(req.body.jenis_dokumen || 'Dokumen Pendukung');
  let namaFile = '';
  let mimeType = '';
  let finalPath = '';
  const sourceUrl = String(req.body.source_url || '').trim();

  if (req.file) {
    const ext = path.extname(req.file.originalname) || '.pdf';
    namaFile = `${jenisDok} - ${safeNama}${ext.toLowerCase()}`;
    mimeType = req.file.mimetype || 'application/octet-stream';
    finalPath = path.join(targetDir, namaFile);
    fs.renameSync(req.file.path, finalPath);
  } else if (req.body.base64) {
    const raw = String(req.body.base64);
    const base64Data = raw.includes(',') ? raw.split(',')[1] : raw;
    mimeType = req.body.mime_type || 'application/pdf';
    const origExt = req.body.nama_file ? path.extname(String(req.body.nama_file)).toLowerCase() : '';
    const extFromMime = origExt || (mimeType.includes('jpeg') || mimeType.includes('jpg') ? '.jpg'
      : mimeType.includes('png') ? '.png' : '.pdf');
    namaFile = `${jenisDok} - ${safeNama}${extFromMime}`;
    finalPath = path.join(targetDir, namaFile);
    fs.writeFileSync(finalPath, Buffer.from(base64Data, 'base64'));
  } else {
    return res.status(400).json({ error: 'File atau data base64 tidak ditemukan' });
  }

  // Replace existing archive of same jenis_dokumen for this skhpn_id
  const prev = db.prepare('SELECT id FROM skhpn_arsip WHERE skhpn_id = ? AND jenis_dokumen = ?').get(skhpn.id, jenisDok);
  if (prev) {
    db.prepare('UPDATE skhpn_arsip SET nama_file=?, file_path=?, mime_type=?, source_url=? WHERE id=?')
      .run(namaFile, finalPath, mimeType, sourceUrl, prev.id);
    const row = db.prepare('SELECT id, skhpn_id, jenis_dokumen, nama_file, mime_type, source_url, created_at FROM skhpn_arsip WHERE id = ?').get(prev.id);
    return res.json({ ...row, folder_name: folderName, arsip_base_dir: activeBaseDir });
  }

  const info = db.prepare(`
    INSERT INTO skhpn_arsip (skhpn_id, jenis_dokumen, nama_file, file_path, mime_type, source_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(skhpn.id, jenisDok, namaFile, finalPath, mimeType, sourceUrl);

  const row = db.prepare('SELECT id, skhpn_id, jenis_dokumen, nama_file, mime_type, source_url, created_at FROM skhpn_arsip WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...row, folder_name: folderName, arsip_base_dir: activeBaseDir });
});

app.get('/api/arsip/:arsipId/file', (req, res) => {
  const row = db.prepare('SELECT * FROM skhpn_arsip WHERE id = ?').get(req.params.arsipId);
  if (!row || !fs.existsSync(row.file_path)) return res.status(404).json({ error: 'File arsip tidak ditemukan' });
  if (row.mime_type) res.setHeader('Content-Type', row.mime_type);
  res.setHeader('Content-Disposition', `inline; filename="${row.nama_file}"`);
  fs.createReadStream(row.file_path).pipe(res);
});

app.delete('/api/arsip/:arsipId', (req, res) => {
  const row = db.prepare('SELECT * FROM skhpn_arsip WHERE id = ?').get(req.params.arsipId);
  if (!row) return res.status(404).json({ error: 'Arsip tidak ditemukan' });
  if (row.file_path && fs.existsSync(row.file_path)) {
    try { fs.unlinkSync(row.file_path); } catch (_) {}
  }
  db.prepare('DELETE FROM skhpn_arsip WHERE id = ?').run(req.params.arsipId);
  res.json({ ok: true });
});

// ======================== SURAT SEHAT & BUTA WARNA ========================
app.get('/api/surat-sehat/next-number', (req, res) => {
  const tanggal = req.query.tanggal || new Date().toISOString().slice(0, 10);
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM surat_sehat').get();
  const nextUrut = (maxRow.m || 0) + 1;
  const roman = toRomanMonth(tanggal);
  const year = getYearFromISO(tanggal);
  res.json({
    no_urut: nextUrut,
    nomor_surat: `${String(nextUrut).padStart(2, '0')}/Klinik/${roman}/${year}/BNNK-CMS`,
  });
});

app.get('/api/surat-sehat', (req, res) => {
  const { q = '' } = req.query;
  if (q.trim()) {
    const like = `%${q.trim()}%`;
    return res.json(db.prepare('SELECT * FROM surat_sehat WHERE nama LIKE ? OR nomor_surat LIKE ? OR keperluan LIKE ? ORDER BY id DESC').all(like, like, like));
  }
  res.json(db.prepare('SELECT * FROM surat_sehat ORDER BY id DESC').all());
});

app.post('/api/surat-sehat', (req, res) => {
  const b = req.body || {};
  if (!b.nama || !String(b.nama).trim()) return res.status(400).json({ error: 'Nama wajib diisi' });
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM surat_sehat').get();
  const noUrut = parseInt(b.no_urut, 10) || (maxRow.m + 1);
  const info = db.prepare(`
    INSERT INTO surat_sehat (
      no_urut, nomor_surat, nama, tempat_tanggal_lahir, umur, alamat, pekerjaan,
      keperluan, bb, tb, td, nadi, respirasi, suhu, status_sehat, status_buta_warna, tanggal
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    noUrut, b.nomor_surat || '', String(b.nama).trim(), b.tempat_tanggal_lahir || '',
    ensureUmur(b.umur, b.tempat_tanggal_lahir), b.alamat || '', b.pekerjaan || '', b.keperluan || '',
    b.bb || '', b.tb || '', b.td || '', b.nadi || '', b.respirasi || '', b.suhu || '',
    b.status_sehat || 'SEHAT', b.status_buta_warna || 'TIDAK BUTA WARNA',
    b.tanggal || new Date().toISOString().slice(0, 10)
  );
  res.status(201).json(db.prepare('SELECT * FROM surat_sehat WHERE id = ?').get(info.lastInsertRowid));
});

app.put('/api/surat-sehat/:id', (req, res) => {
  const b = req.body || {};
  const ex = db.prepare('SELECT * FROM surat_sehat WHERE id = ?').get(req.params.id);
  if (!ex) return res.status(404).json({ error: 'Data tidak ditemukan' });
  db.prepare(`
    UPDATE surat_sehat SET
      no_urut=?, nomor_surat=?, nama=?, tempat_tanggal_lahir=?, umur=?, alamat=?, pekerjaan=?,
      keperluan=?, bb=?, tb=?, td=?, nadi=?, respirasi=?, suhu=?, status_sehat=?, status_buta_warna=?, tanggal=?
    WHERE id=?
  `).run(
    b.no_urut ?? ex.no_urut, b.nomor_surat ?? ex.nomor_surat, b.nama ?? ex.nama,
    b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir, ensureUmur(b.umur ?? ex.umur, b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir), b.alamat ?? ex.alamat,
    b.pekerjaan ?? ex.pekerjaan, b.keperluan ?? ex.keperluan, b.bb ?? ex.bb, b.tb ?? ex.tb,
    b.td ?? ex.td, b.nadi ?? ex.nadi, b.respirasi ?? ex.respirasi, b.suhu ?? ex.suhu,
    b.status_sehat ?? ex.status_sehat, b.status_buta_warna ?? ex.status_buta_warna,
    b.tanggal ?? ex.tanggal, req.params.id
  );
  res.json(db.prepare('SELECT * FROM surat_sehat WHERE id = ?').get(req.params.id));
});

app.delete('/api/surat-sehat/:id', (req, res) => {
  const info = db.prepare('DELETE FROM surat_sehat WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json({ ok: true });
});

// ======================== SURAT BUTA WARNA (TERPISAH) ========================
app.get('/api/surat-buta-warna/next-number', (req, res) => {
  const tanggal = req.query.tanggal || new Date().toISOString().slice(0, 10);
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM surat_buta_warna').get();
  const nextUrut = (maxRow.m || 0) + 1;
  const roman = toRomanMonth(tanggal);
  const year = getYearFromISO(tanggal);
  res.json({
    no_urut: nextUrut,
    nomor_surat: `${String(nextUrut).padStart(2, '0')}/BW-Klinik/${roman}/${year}/BNNK-CMS`,
  });
});

app.get('/api/surat-buta-warna', (req, res) => {
  const { q = '' } = req.query;
  if (q.trim()) {
    const like = `%${q.trim()}%`;
    return res.json(db.prepare('SELECT * FROM surat_buta_warna WHERE nama LIKE ? OR nomor_surat LIKE ? OR keperluan LIKE ? ORDER BY id DESC').all(like, like, like));
  }
  res.json(db.prepare('SELECT * FROM surat_buta_warna ORDER BY id DESC').all());
});

app.post('/api/surat-buta-warna', (req, res) => {
  const b = req.body || {};
  if (!b.nama || !String(b.nama).trim()) return res.status(400).json({ error: 'Nama wajib diisi' });
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM surat_buta_warna').get();
  const noUrut = parseInt(b.no_urut, 10) || (maxRow.m + 1);
  const info = db.prepare(`
    INSERT INTO surat_buta_warna (
      no_urut, nomor_surat, nama, tempat_tanggal_lahir, umur, alamat, pekerjaan,
      keperluan, status_buta_warna, tanggal
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    noUrut, b.nomor_surat || '', String(b.nama).trim(), b.tempat_tanggal_lahir || '',
    ensureUmur(b.umur, b.tempat_tanggal_lahir), b.alamat || '', b.pekerjaan || '', b.keperluan || '',
    b.status_buta_warna || 'TIDAK BUTA WARNA',
    b.tanggal || new Date().toISOString().slice(0, 10)
  );
  res.status(201).json(db.prepare('SELECT * FROM surat_buta_warna WHERE id = ?').get(info.lastInsertRowid));
});

app.put('/api/surat-buta-warna/:id', (req, res) => {
  const b = req.body || {};
  const ex = db.prepare('SELECT * FROM surat_buta_warna WHERE id = ?').get(req.params.id);
  if (!ex) return res.status(404).json({ error: 'Data tidak ditemukan' });
  db.prepare(`
    UPDATE surat_buta_warna SET
      no_urut=?, nomor_surat=?, nama=?, tempat_tanggal_lahir=?, umur=?, alamat=?, pekerjaan=?,
      keperluan=?, status_buta_warna=?, tanggal=?
    WHERE id=?
  `).run(
    b.no_urut ?? ex.no_urut, b.nomor_surat ?? ex.nomor_surat, b.nama ?? ex.nama,
    b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir, ensureUmur(b.umur ?? ex.umur, b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir), b.alamat ?? ex.alamat,
    b.pekerjaan ?? ex.pekerjaan, b.keperluan ?? ex.keperluan,
    b.status_buta_warna ?? ex.status_buta_warna, b.tanggal ?? ex.tanggal, req.params.id
  );
  res.json(db.prepare('SELECT * FROM surat_buta_warna WHERE id = ?').get(req.params.id));
});

app.delete('/api/surat-buta-warna/:id', (req, res) => {
  const info = db.prepare('DELETE FROM surat_buta_warna WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json({ ok: true });
});

// ======================== SURAT SAKIT ========================
app.get('/api/surat-sakit/next-number', (req, res) => {
  const tanggal = req.query.tanggal || new Date().toISOString().slice(0, 10);
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM surat_sakit').get();
  const nextUrut = (maxRow.m || 0) + 1;
  const roman = toRomanMonth(tanggal);
  const year = getYearFromISO(tanggal);
  res.json({
    no_urut: nextUrut,
    nomor_surat: `${String(nextUrut).padStart(2, '0')} / Klinik / ${roman} / ${year} / BNNK-CMS`,
  });
});

app.get('/api/surat-sakit', (req, res) => {
  const { q = '' } = req.query;
  if (q.trim()) {
    const like = `%${q.trim()}%`;
    return res.json(db.prepare('SELECT * FROM surat_sakit WHERE nama LIKE ? OR nomor_surat LIKE ? ORDER BY id DESC').all(like, like));
  }
  res.json(db.prepare('SELECT * FROM surat_sakit ORDER BY id DESC').all());
});

app.post('/api/surat-sakit', (req, res) => {
  const b = req.body || {};
  if (!b.nama || !String(b.nama).trim()) return res.status(400).json({ error: 'Nama wajib diisi' });
  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM surat_sakit').get();
  const noUrut = parseInt(b.no_urut, 10) || (maxRow.m + 1);
  const lama = parseInt(b.lama_hari, 10) || 1;
  const terbilang = b.terbilang || terbilangHari(lama);
  const info = db.prepare(`
    INSERT INTO surat_sakit (
      no_urut, nomor_surat, nama, tempat_tanggal_lahir, umur, alamat, pekerjaan,
      tanggal_mulai, tanggal_sampai, lama_hari, terbilang, diagnosa
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    noUrut, b.nomor_surat || '', String(b.nama).trim(), b.tempat_tanggal_lahir || '',
    ensureUmur(b.umur, b.tempat_tanggal_lahir), b.alamat || '', b.pekerjaan || '',
    b.tanggal_mulai || new Date().toISOString().slice(0, 10),
    b.tanggal_sampai || b.tanggal_mulai || new Date().toISOString().slice(0, 10),
    lama, terbilang, String(b.diagnosa || '').trim()
  );
  res.status(201).json(db.prepare('SELECT * FROM surat_sakit WHERE id = ?').get(info.lastInsertRowid));
});

app.put('/api/surat-sakit/:id', (req, res) => {
  const b = req.body || {};
  const ex = db.prepare('SELECT * FROM surat_sakit WHERE id = ?').get(req.params.id);
  if (!ex) return res.status(404).json({ error: 'Data tidak ditemukan' });
  const lama = parseInt(b.lama_hari ?? ex.lama_hari, 10) || 1;
  const terbilang = b.terbilang || terbilangHari(lama);
  db.prepare(`
    UPDATE surat_sakit SET
      no_urut=?, nomor_surat=?, nama=?, tempat_tanggal_lahir=?, umur=?, alamat=?, pekerjaan=?,
      tanggal_mulai=?, tanggal_sampai=?, lama_hari=?, terbilang=?, diagnosa=?
    WHERE id=?
  `).run(
    b.no_urut ?? ex.no_urut, b.nomor_surat ?? ex.nomor_surat, b.nama ?? ex.nama,
    b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir, ensureUmur(b.umur ?? ex.umur, b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir), b.alamat ?? ex.alamat,
    b.pekerjaan ?? ex.pekerjaan, b.tanggal_mulai ?? ex.tanggal_mulai,
    b.tanggal_sampai ?? ex.tanggal_sampai, lama, terbilang,
    b.diagnosa ?? ex.diagnosa ?? '', req.params.id
  );
  res.json(db.prepare('SELECT * FROM surat_sakit WHERE id = ?').get(req.params.id));
});

app.delete('/api/surat-sakit/:id', (req, res) => {
  const info = db.prepare('DELETE FROM surat_sakit WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json({ ok: true });
});

// ======================== REKAP ALAT ========================
function formatBulanLabelID(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym || '';
  const bln = BULAN_ID[parseInt(m[2], 10) - 1] || m[2];
  return `${bln} ${m[1]}`;
}

function buildRekapAlatData({ jenis = '', dari = '', sampai = '', bulan = '' } = {}) {
  let startDate = dari;
  let endDate = sampai;
  if (bulan && /^\d{4}-\d{2}$/.test(bulan)) {
    startDate = `${bulan}-01`;
    endDate = `${bulan}-31`;
  }

  const allRows = db.prepare('SELECT * FROM rekap_alat ORDER BY tanggal ASC, id ASC').all();
  let saldoRegular = 0;
  let saldo0Rupiah = 0;
  for (const r of allRows) {
    const tgl = String(r.tanggal || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(tgl)) continue;
    const diff = (r.penambahan || 0) - (r.pemakaian || 0);
    if (String(r.jenis_alat || 'Regular').toLowerCase() === '0 rupiah') saldo0Rupiah += diff;
    else saldoRegular += diff;
  }

  const byJenis = jenis
    ? allRows.filter((r) => String(r.jenis_alat || 'Regular').toLowerCase() === jenis.toLowerCase())
    : allRows;

  // Hanya baris dengan tanggal valid untuk perhitungan saldo & tampilan bersih
  const validRows = byJenis.filter((r) => /^\d{4}-\d{2}-\d{2}/.test(String(r.tanggal || '').trim()));

  let running = 0;
  let saldoAwalPeriode = 0;
  const withRunning = validRows.map((r) => {
    const t = String(r.tanggal || '').slice(0, 10);
    if (startDate && t < startDate) {
      running += (r.penambahan || 0) - (r.pemakaian || 0);
      saldoAwalPeriode = running;
      return { ...r, saldo: running };
    }
    running += (r.penambahan || 0) - (r.pemakaian || 0);
    return { ...r, saldo: running };
  });

  const filtered = withRunning.filter((r) => {
    const t = String(r.tanggal || '').slice(0, 10);
    if (startDate && t < startDate) return false;
    if (endDate && t > endDate) return false;
    return true;
  });

  // Baris siap cetak (untuk mode per-bulan, tambahkan baris "Mutasi Alat Perpindahan Bulan" di awal jika belum ada)
  const printableAsc = filtered.slice();
  if (bulan && /^\d{4}-\d{2}$/.test(bulan)) {
    const hasMutasiAwal = printableAsc.some(
      (r) => String(r.tanggal || '').slice(0, 10) === `${bulan}-01` && /mutasi|perpindahan/i.test(String(r.keterangan || ''))
    );
    if (!hasMutasiAwal) {
      printableAsc.unshift({
        id: 0,
        tanggal: `${bulan}-01`,
        jenis_alat: jenis || 'Regular',
        penambahan: 0,
        pemakaian: 0,
        saldo: saldoAwalPeriode,
        keterangan: 'Mutasi Alat Perpindahan Bulan',
        is_mutasi_awal: true,
      });
    }
  }

  // Log pemakaian per tanggal (dikelompokkan per tanggal)
  const dailyMap = new Map();
  for (const r of filtered) {
    const tgl = String(r.tanggal || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(tgl)) continue;
    const key = tgl.slice(0, 10);
    if (!dailyMap.has(key)) {
      dailyMap.set(key, {
        tanggal: key,
        penambahan: 0,
        pemakaian: 0,
        transaksi: 0,
        saldo_akhir: r.saldo,
        pakai_regular: 0,
        pakai_0_rupiah: 0,
      });
    }
    const d = dailyMap.get(key);
    d.penambahan += r.penambahan || 0;
    d.pemakaian += r.pemakaian || 0;
    d.transaksi += 1;
    d.saldo_akhir = r.saldo;
    if (String(r.jenis_alat || 'Regular').toLowerCase() === '0 rupiah') {
      d.pakai_0_rupiah += r.pemakaian || 0;
    } else {
      d.pakai_regular += r.pemakaian || 0;
    }
  }
  const rekapHarian = Array.from(dailyMap.values()).reverse();

  return {
    saldo_awal_periode: saldoAwalPeriode,
    saldo_akhir: filtered.length ? filtered[filtered.length - 1].saldo : saldoAwalPeriode,
    saldo_total: saldoRegular + saldo0Rupiah,
    saldo_regular: saldoRegular,
    saldo_0_rupiah: saldo0Rupiah,
    rekap_harian: rekapHarian,
    items: filtered.slice().reverse(),
    items_asc: filtered,
    printable_asc: printableAsc,
  };
}

app.get('/api/rekap-alat', (req, res) => {
  const { jenis = '', dari = '', sampai = '', bulan = '' } = req.query;
  const result = buildRekapAlatData({ jenis, dari, sampai, bulan });
  res.json({
    saldo_awal_periode: result.saldo_awal_periode,
    saldo_akhir: result.saldo_akhir,
    saldo_total: result.saldo_total,
    saldo_regular: result.saldo_regular,
    saldo_0_rupiah: result.saldo_0_rupiah,
    rekap_harian: result.rekap_harian,
    items: result.items,
  });
});

function getPaperConfig(paperParam) {
  const isF4 = String(paperParam || 'A4').toUpperCase() === 'F4';
  return {
    paper: isF4 ? 'F4' : 'A4',
    size: isF4 ? [609.45, 935.43] : [595.28, 841.89],
  };
}

function drawOfficialKop(doc, settings, startX, pageWidth, kopY = 28) {
  const logoBnn = path.join(__dirname, '..', 'public', 'assets', 'logo-bnn.png');
  const logoKlinik = path.join(__dirname, '..', 'public', 'assets', 'logo-klinik.png');
  if (fs.existsSync(logoBnn)) doc.image(logoBnn, startX, kopY, { fit: [50, 50] });
  if (fs.existsSync(logoKlinik)) doc.image(logoKlinik, startX + pageWidth - 50, kopY, { fit: [50, 50] });

  doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#0B2545')
    .text(settings.nama_instansi || 'KLINIK PRATAMA "BNNK CIAMIS"', startX + 58, kopY + 1, { width: pageWidth - 116, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1E3A5F')
    .text(settings.sub_instansi || 'BADAN NARKOTIKA NASIONAL KABUPATEN CIAMIS', startX + 58, kopY + 16, { width: pageWidth - 116, align: 'center' });
  doc.font('Helvetica').fontSize(8).fillColor('#475569')
    .text(settings.alamat || 'Jalan Mr. Iwa Kusumasumantri Blok. 12 Kertasari Ciamis 46213', startX + 58, kopY + 28, { width: pageWidth - 116, align: 'center' })
    .text(`Telp: ${settings.telepon || '(0265) 771899'}  |  e-mail: ${settings.email || 'klinikpratamabnnkciamis@gmail.com'}`, startX + 58, kopY + 39, { width: pageWidth - 116, align: 'center' });

  const lineY = kopY + 55;
  doc.lineWidth(1.8).strokeColor('#0B2545').moveTo(startX, lineY).lineTo(startX + pageWidth, lineY).stroke();
  doc.lineWidth(0.6).strokeColor('#0B2545').moveTo(startX, lineY + 3).lineTo(startX + pageWidth, lineY + 3).stroke();
  return lineY + 12;
}

function drawDualSignatureBlock(doc, settings, startX, pageWidth, signY) {
  const colW = 230;
  const rightX = startX + pageWidth - colW - 6;
  const todayStr = formatTanggalLengkapID(new Date().toISOString().slice(0, 10));

  // Kanan: Dokter Pemeriksa
  doc.font('Helvetica').fontSize(8.8).fillColor('#111827')
    .text(`${settings.kota || 'Ciamis'}, ${todayStr}`, rightX, signY, { width: colW, align: 'center', lineBreak: false })
    .text(`${settings.dokter_jabatan || 'Dokter Pemeriksa'},`, rightX, signY + 13, { width: colW, align: 'center', lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#0B2545')
    .text(settings.dokter_nama || 'dr. Irfan Aktori Abdillah', rightX, signY + 60, { width: colW, align: 'center', underline: true, lineBreak: false });
  if (settings.dokter_sip) {
    doc.font('Helvetica').fontSize(7.8).fillColor('#475569')
      .text(settings.dokter_sip, rightX, signY + 74, { width: colW, align: 'center', lineBreak: false });
  }
}

app.get('/api/export/rekap-alat/pdf', (req, res) => {
  const { jenis = '', dari = '', sampai = '', bulan = '', paper = 'A4' } = req.query;
  const result = buildRekapAlatData({ jenis, dari, sampai, bulan });
  const settings = getSettingsMap();
  const paperCfg = getPaperConfig(paper);

  const tagJenis = jenis ? `_${jenis.replace(/\s+/g, '_')}` : '';
  const tagPeriode = bulan ? `_${bulan}` : (dari || sampai ? `_${dari || 'awal'}_sd_${sampai || 'akhir'}` : '');
  const filename = `Rekapan_Alat_Tes_Urine${tagJenis}${tagPeriode}_${paperCfg.paper}_${new Date().toISOString().slice(0, 10)}.pdf`;
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/pdf');

  const doc = new PDFDocument({ size: paperCfg.size, margin: 0, bufferPages: true });
  doc.pipe(res);

  const startX = 38;
  const pageWidth = doc.page.width - startX * 2;
  const bottomLimit = doc.page.height - 46;
  const tahunJudul = bulan ? bulan.slice(0, 4) : (dari ? dari.slice(0, 4) : new Date().getFullYear());

  const drawRekapAlatTop = (withKop = true) => {
    let topY = withKop ? drawOfficialKop(doc, settings, startX, pageWidth, 26) : 32;
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0B2545')
      .text('REKAPAN ALAT TES URINE PERSEDIAAN SKHPN', startX, topY, { width: pageWidth, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#1E3A5F')
      .text(`Klinik Pratama BNNK Ciamis Tahun ${tahunJudul}`, startX, topY + 16, { width: pageWidth, align: 'center' });
    const subParts = [];
    if (bulan) subParts.push(`Bulan : ${formatBulanLabelID(bulan)}`);
    else if (dari || sampai) subParts.push(`Periode : ${dari || '...'} s/d ${sampai || '...'}`);
    if (jenis) subParts.push(`Jenis Alat : ${jenis}`);
    subParts.push(`Sisa Persediaan : ${result.saldo_akhir} Alat`);
    doc.roundedRect(startX, topY + 32, pageWidth, 20, 4).fill('#F1F5F9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0F172A')
      .text(subParts.join('   •   '), startX + 8, topY + 37, { width: pageWidth - 16, align: 'center' });
    return topY + 60;
  };

  const cols = [
    { key: 'tgl', label: 'Tanggal', width: 82, align: 'center' },
    { key: 'tambah', label: 'Jumlah\nPenambahan\nAlat', width: 88, align: 'center' },
    { key: 'pakai', label: 'Pemakaian\nAlat', width: 78, align: 'center' },
    { key: 'saldo', label: 'Jumlah\nPersediaan\nAlat', width: 88, align: 'center' },
    { key: 'ket', label: 'Keterangan', width: pageWidth - 336, align: 'center' },
  ];

  function drawAlatHeader(topY) {
    const headerH = 36;
    let cx = startX;
    for (const c of cols) {
      doc.rect(cx, topY, c.width, headerH).fillAndStroke('#F4B084', '#1E293B');
      const lines = c.label.split('\n');
      const textTop = lines.length === 1 ? topY + 13 : (lines.length === 2 ? topY + 8 : topY + 4);
      doc.font('Helvetica-Bold').fontSize(8.4).fillColor('#0F172A')
        .text(c.label, cx + 4, textTop, { width: c.width - 8, align: 'center', lineGap: 1 });
      cx += c.width;
    }
    return topY + headerH;
  }

  let y = drawRekapAlatTop(true);
  y = drawAlatHeader(y);

  const rows = result.printable_asc;
  let totalTambah = 0;
  let totalPakai = 0;

  if (!rows.length) {
    doc.rect(startX, y, pageWidth, 24).strokeColor('#1E293B').lineWidth(0.6).stroke();
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#475569')
      .text('Belum ada data mutasi alat pada periode ini.', startX, y + 7, { width: pageWidth, align: 'center' });
    y += 24;
  } else {
    rows.forEach((r, idx) => {
      const tambahVal = r.penambahan || 0;
      const pakaiVal = r.pemakaian || 0;
      totalTambah += tambahVal;
      totalPakai += pakaiVal;

      const vals = {
        tgl: formatTanggalPendek(r.tanggal),
        tambah: r.is_mutasi_awal ? '0' : (tambahVal ? String(tambahVal) : ''),
        pakai: pakaiVal ? String(pakaiVal) : '',
        saldo: String(r.saldo),
        ket: r.keterangan || (pakaiVal ? 'terpakai' : (tambahVal ? 'tambah alat' : '')),
      };
      doc.font('Helvetica').fontSize(8.6);
      const ketW = cols[4].width - 10;
      const h = Math.max(20, doc.heightOfString(vals.ket || '-', { width: ketW }) + 8);
      if (y + h > bottomLimit - 24) {
        doc.addPage({ size: paperCfg.size, margin: 0 });
        y = drawRekapAlatTop(false);
        y = drawAlatHeader(y);
      }

      let cx = startX;
      for (const c of cols) {
        const isYellowKet = c.key === 'ket' && tambahVal > 0;
        if (isYellowKet) {
          doc.rect(cx, y, c.width, h).fillAndStroke('#FEF08A', '#1E293B');
        } else if (idx % 2 === 1) {
          doc.rect(cx, y, c.width, h).fillAndStroke('#F8FAFC', '#1E293B');
        } else {
          doc.rect(cx, y, c.width, h).lineWidth(0.55).strokeColor('#1E293B').stroke();
        }
        doc.font('Helvetica').fontSize(8.6).fillColor('#0F172A')
          .text(vals[c.key], cx + 4, y + 5, { width: c.width - 8, align: c.align });
        cx += c.width;
      }
      y += h;
    });
  }

  // Baris Jumlah
  if (y + 24 > bottomLimit) {
    doc.addPage({ size: paperCfg.size, margin: 0 });
    y = drawAlatHeader(36);
  }
  const sumVals = {
    tgl: 'Jumlah',
    tambah: String(totalTambah),
    pakai: String(totalPakai),
    saldo: String(result.saldo_akhir),
    ket: '',
  };
  let scx = startX;
  for (const c of cols) {
    doc.rect(scx, y, c.width, 22).fillAndStroke('#FDE9D9', '#1E293B');
    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#0F172A')
      .text(sumVals[c.key], scx + 4, y + 6, { width: c.width - 8, align: c.align });
    scx += c.width;
  }
  y += 22;

  // Ringkasan Log Pemakaian per Tanggal
  const dailyAsc = result.rekap_harian.slice().reverse();
  if (dailyAsc.length) {
    y += 16;
    if (y + 60 > bottomLimit) {
      doc.addPage({ size: paperCfg.size, margin: 0 });
      y = 38;
    }
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0B2545')
      .text('Ringkasan Log Pemakaian per Tanggal', startX, y);
    y += 14;

    const dCols = [
      { key: 'no', label: 'No', width: 32, align: 'center' },
      { key: 'tgl', label: 'Tanggal', width: 88, align: 'center' },
      { key: 'tambah', label: 'Penambahan (+)', width: 85, align: 'center' },
      { key: 'pakai', label: 'Pemakaian (-)', width: 85, align: 'center' },
      { key: 'rincian', label: 'Rincian (Reg / 0 Rp)', width: 135, align: 'center' },
      { key: 'saldo', label: 'Saldo Akhir', width: pageWidth - 425, align: 'center' },
    ];
    const drawDailyHdr = (topY) => {
      let cx = startX;
      for (const c of dCols) {
        doc.rect(cx, topY, c.width, 21).fillAndStroke('#0B2545', '#0B2545');
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF')
          .text(c.label, cx + 3, topY + 6, { width: c.width - 6, align: 'center' });
        cx += c.width;
      }
      return topY + 21;
    };
    y = drawDailyHdr(y);
    dailyAsc.forEach((d, idx) => {
      if (y + 19 > bottomLimit) {
        doc.addPage({ size: paperCfg.size, margin: 0 });
        y = drawDailyHdr(38);
      }
      const dVals = {
        no: String(idx + 1),
        tgl: formatTanggalPendek(d.tanggal),
        tambah: d.penambahan ? String(d.penambahan) : '-',
        pakai: d.pemakaian ? String(d.pemakaian) : '-',
        rincian: `Reg: ${d.pakai_regular} | 0 Rp: ${d.pakai_0_rupiah}`,
        saldo: String(d.saldo_akhir),
      };
      let cx = startX;
      for (const c of dCols) {
        if (idx % 2 === 1) doc.rect(cx, y, c.width, 19).fillAndStroke('#F8FAFC', '#CBD5E1');
        else doc.rect(cx, y, c.width, 19).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
        doc.font('Helvetica').fontSize(8.1).fillColor('#0F172A')
          .text(dVals[c.key], cx + 3, y + 5, { width: c.width - 6, align: c.align });
        cx += c.width;
      }
      y += 19;
    });
  }

  // Dual Signature Block (Admin Kiri + Dokter Kanan)
  if (y + 106 > doc.page.height - 30) {
    doc.addPage({ size: paperCfg.size, margin: 0 });
    y = 40;
  }
  drawDualSignatureBlock(doc, settings, startX, pageWidth, y + 18);

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(7.5).fillColor('#64748B')
      .text(`SIM-SKHPN Klinik Pratama BNNK Ciamis  •  ${paperCfg.paper}  •  Halaman ${i + 1} dari ${range.count}`, startX, doc.page.height - 22, { width: pageWidth, align: 'center', lineBreak: false });
  }

  doc.end();
});

// ======================== DAFTAR LAYANAN SKHPN (PER PETUGAS & TANGGAL) ========================
function queryDaftarLayanan({ bulan = '', tahun = '', petugas = '', jenis = '' } = {}) {
  const where = [];
  const params = [];
  if (bulan && /^\d{4}-\d{2}$/.test(bulan)) {
    where.push('tanggal LIKE ?');
    params.push(`${bulan}%`);
  } else if (tahun && /^\d{4}$/.test(tahun)) {
    where.push('tanggal LIKE ?');
    params.push(`${tahun}%`);
  }
  if (petugas) {
    where.push('LOWER(TRIM(nama_petugas)) = LOWER(TRIM(?))');
    params.push(petugas);
  }
  if (jenis) {
    where.push("LOWER(COALESCE(jenis_layanan, 'Regular')) = LOWER(?)");
    params.push(jenis);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const items = db.prepare(`SELECT * FROM daftar_layanan_skhpn ${whereSql} ORDER BY tanggal ASC, id ASC`).all(...params);
  const totalLayanan = items.reduce((sum, r) => sum + (parseInt(r.jumlah_layanan, 10) || 0), 0);
  const dbPetugas = db.prepare("SELECT DISTINCT TRIM(nama_petugas) AS p FROM daftar_layanan_skhpn WHERE TRIM(COALESCE(nama_petugas,'')) != '' ORDER BY p ASC").all().map((r) => r.p);
  const petugasList = Array.from(new Set(['YUDI', 'YAZIR', 'IWAN', ...dbPetugas]));
  return { items, total_layanan: totalLayanan, petugas_list: petugasList };
}

app.get('/api/daftar-layanan', (req, res) => {
  const { bulan = '', tahun = '', petugas = '', jenis = '' } = req.query;
  res.json(queryDaftarLayanan({ bulan, tahun, petugas, jenis }));
});

app.post('/api/daftar-layanan', (req, res) => {
  const b = req.body || {};
  if (!b.tanggal || !b.nama_petugas) {
    return res.status(400).json({ error: 'Tanggal dan Nama Petugas wajib diisi' });
  }
  const jml = parseInt(b.jumlah_layanan, 10);
  if (!jml || jml < 1) {
    return res.status(400).json({ error: 'Jumlah layanan minimal 1' });
  }
  const info = db.prepare(`
    INSERT INTO daftar_layanan_skhpn (tanggal, nama_petugas, jumlah_layanan, jenis_layanan, keterangan)
    VALUES (?, ?, ?, ?, ?)
  `).run(b.tanggal, String(b.nama_petugas).trim().toUpperCase(), jml, b.jenis_layanan || 'Regular', b.keterangan || '');
  res.status(201).json(db.prepare('SELECT * FROM daftar_layanan_skhpn WHERE id = ?').get(info.lastInsertRowid));
});

app.put('/api/daftar-layanan/:id', (req, res) => {
  const b = req.body || {};
  const existing = db.prepare('SELECT * FROM daftar_layanan_skhpn WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Data tidak ditemukan' });
  const nextPetugas = b.nama_petugas !== undefined
    ? String(b.nama_petugas).trim().toUpperCase()
    : existing.nama_petugas;
  db.prepare(`
    UPDATE daftar_layanan_skhpn
    SET tanggal = ?, nama_petugas = ?, jumlah_layanan = ?, jenis_layanan = ?, keterangan = ?
    WHERE id = ?
  `).run(
    b.tanggal || existing.tanggal,
    nextPetugas,
    parseInt(b.jumlah_layanan, 10) || existing.jumlah_layanan,
    b.jenis_layanan || existing.jenis_layanan || 'Regular',
    b.keterangan !== undefined ? b.keterangan : existing.keterangan,
    req.params.id
  );
  res.json(db.prepare('SELECT * FROM daftar_layanan_skhpn WHERE id = ?').get(req.params.id));
});

app.delete('/api/daftar-layanan/:id', (req, res) => {
  db.prepare('DELETE FROM daftar_layanan_skhpn WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/daftar-layanan/sync-skhpn', (req, res) => {
  const { bulan = '', nama_petugas = '', jenis = '' } = req.body || {};
  const where = ["TRIM(COALESCE(tanggal_registrasi, '')) != ''"];
  const params = [];
  if (bulan && /^\d{4}-\d{2}$/.test(bulan)) {
    where.push('tanggal_registrasi LIKE ?');
    params.push(`${bulan}%`);
  }
  if (jenis) {
    where.push("LOWER(COALESCE(jenis_pemohon, 'Regular')) = LOWER(?)");
    params.push(jenis);
  }
  const grouped = db.prepare(`
    SELECT
      substr(TRIM(tanggal_registrasi), 1, 10) AS tanggal,
      CASE
        WHEN LOWER(COALESCE(jenis_pemohon, 'Regular')) LIKE '%0%' THEN '0 Rupiah'
        ELSE 'Regular'
      END AS jenis_layanan,
      COUNT(*) AS jml
    FROM skhpn
    WHERE ${where.join(' AND ')}
    GROUP BY substr(TRIM(tanggal_registrasi), 1, 10), jenis_layanan
    ORDER BY tanggal ASC, jenis_layanan ASC
  `).all(...params);

  let inserted = 0;
  let updated = 0;
  const findStmt = db.prepare("SELECT * FROM daftar_layanan_skhpn WHERE tanggal = ? AND LOWER(COALESCE(jenis_layanan,'Regular')) = LOWER(?)");
  const insStmt = db.prepare('INSERT INTO daftar_layanan_skhpn (tanggal, nama_petugas, jumlah_layanan, jenis_layanan, keterangan) VALUES (?, ?, ?, ?, ?)');
  const updStmt = db.prepare('UPDATE daftar_layanan_skhpn SET jumlah_layanan = ? WHERE id = ?');

  const defaultPetugas = String(nama_petugas || '').trim().toUpperCase();
  for (const g of grouped) {
    if (!g.tanggal || !/^\d{4}-\d{2}-\d{2}$/.test(g.tanggal)) continue;
    const rows = findStmt.all(g.tanggal, g.jenis_layanan);
    if (rows.length === 0) {
      insStmt.run(g.tanggal, defaultPetugas, g.jml, g.jenis_layanan, '');
      inserted++;
    } else if (rows.length === 1 && rows[0].jumlah_layanan !== g.jml) {
      // Update jumlah layanan terbaru dari Database SKHPN tanpa mengubah nama petugas yang sudah dipilih
      updStmt.run(g.jml, rows[0].id);
      updated++;
    }
  }
  res.json({ ok: true, inserted, updated, total_dates: grouped.length });
});

app.get('/api/export/daftar-layanan/pdf', (req, res) => {
  const { bulan = '', tahun = '', petugas = '', jenis = '', paper = 'A4' } = req.query;
  const { items, total_layanan } = queryDaftarLayanan({ bulan, tahun, petugas, jenis });
  const settings = getSettingsMap();
  const paperCfg = getPaperConfig(paper);

  const tagPeriode = bulan ? `_${bulan}` : (tahun ? `_${tahun}` : '');
  const tagJenis = jenis ? `_${jenis.replace(/\s+/g, '_')}` : '';
  const filename = `Daftar_Layanan_SKHPN${tagJenis}${tagPeriode}_${paperCfg.paper}_${new Date().toISOString().slice(0, 10)}.pdf`;
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/pdf');

  const doc = new PDFDocument({ size: paperCfg.size, margin: 0, bufferPages: true });
  doc.pipe(res);

  const startX = 38;
  const pageWidth = doc.page.width - startX * 2;
  const bottomLimit = doc.page.height - 42;

  const periodeLabel = bulan
    ? `BULAN : ${formatBulanLabelID(bulan).toUpperCase()}`
    : (tahun ? `TAHUN : ${tahun}` : 'PERIODE : SEMUA DATA');
  const extraParts = [
    periodeLabel,
    jenis ? `JENIS : ${jenis.toUpperCase()}` : '',
    petugas ? `PETUGAS : ${petugas.toUpperCase()}` : '',
    `TOTAL : ${total_layanan} LAYANAN`,
  ].filter(Boolean);

  const cols = [
    { key: 'no', label: 'NO', width: 40, align: 'center' },
    { key: 'tgl', label: 'TANGGAL', width: 96, align: 'center' },
    { key: 'petugas', label: 'NAMA PETUGAS', width: 142, align: 'center' },
    { key: 'jumlah', label: 'JUMLAH\nLAYANAN', width: 92, align: 'center' },
    { key: 'ttd', label: 'TANDA TANGAN', width: pageWidth - 370, align: 'center' },
  ];

  function drawLayananTop(withKop = true) {
    let topY = withKop ? drawOfficialKop(doc, settings, startX, pageWidth, 26) : 30;
    doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#0B2545')
      .text('DAFTAR LAYANAN SKHPN', startX, topY, { width: pageWidth, align: 'center' });
    doc.roundedRect(startX, topY + 20, pageWidth, 20, 4).fill('#F1F5F9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0F172A')
      .text(extraParts.join('   •   '), startX + 8, topY + 25, { width: pageWidth - 16, align: 'center' });

    const hdrY = topY + 48;
    const hdrH = 30;
    let cx = startX;
    for (const c of cols) {
      doc.rect(cx, hdrY, c.width, hdrH).fillAndStroke('#0B2545', '#0B2545');
      const lines = c.label.split('\n');
      const textTop = lines.length === 1 ? hdrY + 10 : hdrY + 5;
      doc.font('Helvetica-Bold').fontSize(8.6).fillColor('#FFFFFF')
        .text(c.label, cx + 4, textTop, { width: c.width - 8, align: 'center', lineGap: 1 });
      cx += c.width;
    }
    return hdrY + hdrH;
  }

  let y = drawLayananTop(true);
  const rowH = 24;
  // Hitung jumlah baris pas agar 1 halaman muat rapi bersama blok tanda tangan (Admin + Dokter)
  const signatureReserve = 128; // total row (26) + dual signature (102)
  const maxRowsPage1 = Math.max(10, Math.floor((bottomLimit - y - signatureReserve) / rowH));
  const totalRows = Math.max(items.length, Math.min(maxRowsPage1, paperCfg.paper === 'F4' ? 18 : 15));

  for (let i = 0; i < totalRows; i++) {
    if (y + rowH > bottomLimit - 28) {
      doc.addPage({ size: paperCfg.size, margin: 0 });
      y = drawLayananTop(false);
    }
    const r = items[i];
    const vals = r
      ? {
          no: String(i + 1),
          tgl: formatTanggalPendek(r.tanggal),
          petugas: String(r.nama_petugas || '').toUpperCase(),
          jumlah: String(r.jumlah_layanan || 0),
          ttd: '',
        }
      : { no: '', tgl: '', petugas: '', jumlah: '', ttd: '' };

    let cx = startX;
    for (const c of cols) {
      if (i % 2 === 1) {
        doc.rect(cx, y, c.width, rowH).fillAndStroke('#F8FAFC', '#334155');
      } else {
        doc.rect(cx, y, c.width, rowH).lineWidth(0.6).strokeColor('#334155').stroke();
      }
      if (vals[c.key]) {
        doc.font(c.key === 'petugas' || c.key === 'jumlah' ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9)
          .fillColor('#0F172A')
          .text(vals[c.key], cx + 4, y + 7, { width: c.width - 8, align: c.align, lineBreak: false });
      }
      cx += c.width;
    }
    y += rowH;
  }

  // Baris Total JUMLAH LAYANAN
  if (y + 28 > bottomLimit) {
    doc.addPage({ size: paperCfg.size, margin: 0 });
    y = drawLayananTop(false);
  }
  const leftSpan = cols[0].width + cols[1].width + cols[2].width;
  doc.rect(startX, y, leftSpan, 25).fillAndStroke('#E2E8F0', '#0B2545');
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0B2545')
    .text('JUMLAH LAYANAN', startX, y + 7, { width: leftSpan, align: 'center', lineBreak: false });

  doc.rect(startX + leftSpan, y, cols[3].width, 25).fillAndStroke('#E2E8F0', '#0B2545');
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#0B2545')
    .text(String(total_layanan), startX + leftSpan, y + 7, { width: cols[3].width, align: 'center', lineBreak: false });

  doc.rect(startX + leftSpan + cols[3].width, y, cols[4].width, 25).fillAndStroke('#E2E8F0', '#0B2545');
  y += 25;

  // Blok Tanda Tangan Ganda (Admin Kiri & Dokter Kanan)
  if (y + 104 > doc.page.height - 26) {
    doc.addPage({ size: paperCfg.size, margin: 0 });
    y = 40;
  }
  drawDualSignatureBlock(doc, settings, startX, pageWidth, y + 18);

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(7.5).fillColor('#64748B')
      .text(`SIM-SKHPN Klinik Pratama BNNK Ciamis  •  ${paperCfg.paper}  •  Halaman ${i + 1} dari ${range.count}`, startX, doc.page.height - 20, { width: pageWidth, align: 'center', lineBreak: false });
  }

  doc.end();
});

// ======================== DATA MASTER PENANDATANGAN (DOKTER & ADMIN) ========================
function syncMasterToSettings(row) {
  if (!row || !row.aktif) return;
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  if (String(row.peran).toLowerCase() === 'admin') {
    upsert.run('admin_nama', row.nama || '');
    upsert.run('admin_jabatan', row.jabatan || 'Admin Layanan SKHPN');
    upsert.run('admin_sip', row.no_sipp || '');
  } else {
    upsert.run('dokter_nama', row.nama || '');
    upsert.run('dokter_jabatan', row.jabatan || 'Dokter Pemeriksa');
    upsert.run('dokter_sip', row.no_sipp || '');
  }
}

app.get('/api/master-penandatangan', (req, res) => {
  const rows = db.prepare("SELECT * FROM master_penandatangan ORDER BY peran ASC, aktif DESC, id ASC").all();
  res.json(rows);
});

app.post('/api/master-penandatangan', (req, res) => {
  const b = req.body || {};
  if (!b.nama) return res.status(400).json({ error: 'Nama wajib diisi' });
  const peran = String(b.peran || 'Dokter').toLowerCase() === 'admin' ? 'Admin' : 'Dokter';
  const jabatan = b.jabatan || (peran === 'Admin' ? 'Admin Layanan SKHPN' : 'Dokter Pemeriksa');
  const aktif = b.aktif ? 1 : 0;
  if (aktif) {
    db.prepare('UPDATE master_penandatangan SET aktif = 0 WHERE peran = ?').run(peran);
  }
  const info = db.prepare(`
    INSERT INTO master_penandatangan (peran, nama, jabatan, no_sipp, aktif)
    VALUES (?, ?, ?, ?, ?)
  `).run(peran, String(b.nama).trim(), String(jabatan).trim(), String(b.no_sipp || '').trim(), aktif);
  const created = db.prepare('SELECT * FROM master_penandatangan WHERE id = ?').get(info.lastInsertRowid);
  if (created.aktif) syncMasterToSettings(created);
  res.status(201).json(created);
});

app.put('/api/master-penandatangan/:id', (req, res) => {
  const b = req.body || {};
  const existing = db.prepare('SELECT * FROM master_penandatangan WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Data penandatangan tidak ditemukan' });
  const peran = b.peran ? (String(b.peran).toLowerCase() === 'admin' ? 'Admin' : 'Dokter') : existing.peran;
  const aktif = b.aktif !== undefined ? (b.aktif ? 1 : 0) : existing.aktif;
  if (aktif) {
    db.prepare('UPDATE master_penandatangan SET aktif = 0 WHERE peran = ? AND id != ?').run(peran, existing.id);
  }
  db.prepare(`
    UPDATE master_penandatangan
    SET peran = ?, nama = ?, jabatan = ?, no_sipp = ?, aktif = ?
    WHERE id = ?
  `).run(
    peran,
    String(b.nama ?? existing.nama).trim(),
    String(b.jabatan ?? existing.jabatan).trim(),
    String(b.no_sipp ?? existing.no_sipp).trim(),
    aktif,
    existing.id
  );
  const updated = db.prepare('SELECT * FROM master_penandatangan WHERE id = ?').get(existing.id);
  if (updated.aktif) syncMasterToSettings(updated);
  res.json(updated);
});

app.post('/api/master-penandatangan/:id/aktif', (req, res) => {
  const existing = db.prepare('SELECT * FROM master_penandatangan WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Data penandatangan tidak ditemukan' });
  db.prepare('UPDATE master_penandatangan SET aktif = 0 WHERE peran = ?').run(existing.peran);
  db.prepare('UPDATE master_penandatangan SET aktif = 1 WHERE id = ?').run(existing.id);
  const updated = db.prepare('SELECT * FROM master_penandatangan WHERE id = ?').get(existing.id);
  syncMasterToSettings(updated);
  res.json(updated);
});

app.delete('/api/master-penandatangan/:id', (req, res) => {
  db.prepare('DELETE FROM master_penandatangan WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/export/daftar-layanan', (req, res) => {
  const { bulan = '', tahun = '', petugas = '', jenis = '' } = req.query;
  const { items, total_layanan } = queryDaftarLayanan({ bulan, tahun, petugas, jenis });
  const wb = XLSX.utils.book_new();
  const rows = items.map((r, i) => ({
    NO: i + 1,
    TANGGAL: formatTanggalPendek(r.tanggal),
    'NAMA PETUGAS': String(r.nama_petugas || '').toUpperCase(),
    'JUMLAH LAYANAN': r.jumlah_layanan || 0,
    'TANDA TANGAN': '',
  }));
  rows.push({
    NO: '',
    TANGGAL: '',
    'NAMA PETUGAS': 'JUMLAH LAYANAN',
    'JUMLAH LAYANAN': total_layanan,
    'TANDA TANGAN': '',
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'DAFTAR LAYANAN SKHPN');
  const tagPeriode = bulan ? `_${bulan}` : (tahun ? `_${tahun}` : '');
  const filename = `Daftar_Layanan_SKHPN${tagPeriode}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.post('/api/rekap-alat', (req, res) => {
  const b = req.body || {};
  const tambah = parseInt(b.penambahan, 10) || 0;
  const pakai = parseInt(b.pemakaian, 10) || 0;
  if (!tambah && !pakai) return res.status(400).json({ error: 'Isi jumlah penambahan atau pemakaian' });
  const jenisAlat = b.jenis_alat || 'Regular';
  const info = db.prepare(`
    INSERT INTO rekap_alat (tanggal, jenis_alat, penambahan, pemakaian, keterangan)
    VALUES (?, ?, ?, ?, ?)
  `).run(b.tanggal || new Date().toISOString().slice(0, 10), jenisAlat, tambah, pakai, b.keterangan || '');
  res.status(201).json(db.prepare('SELECT * FROM rekap_alat WHERE id = ?').get(info.lastInsertRowid));
});

app.delete('/api/rekap-alat/:id', (req, res) => {
  const info = db.prepare('DELETE FROM rekap_alat WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json({ ok: true });
});

// ======================== PEMERIKSAAN LAB ========================
app.get('/api/pemeriksaan', (req, res) => {
  const { q = '' } = req.query;
  if (q.trim()) {
    const like = `%${q.trim()}%`;
    return res.json(db.prepare('SELECT * FROM pemeriksaan_lab WHERE nama LIKE ? OR keterangan LIKE ? ORDER BY id DESC').all(like, like));
  }
  res.json(db.prepare('SELECT * FROM pemeriksaan_lab ORDER BY id DESC').all());
});

app.post('/api/pemeriksaan', (req, res) => {
  const b = req.body || {};
  if (!b.nama || !String(b.nama).trim()) return res.status(400).json({ error: 'Nama wajib diisi' });
  const info = db.prepare(`
    INSERT INTO pemeriksaan_lab (nama, tanggal, gds, kolesterol, asam_urat, keterangan)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(b.nama.trim(), b.tanggal || new Date().toISOString().slice(0, 10), b.gds || '', b.kolesterol || '', b.asam_urat || '', b.keterangan || '');
  res.status(201).json(db.prepare('SELECT * FROM pemeriksaan_lab WHERE id = ?').get(info.lastInsertRowid));
});

app.delete('/api/pemeriksaan/:id', (req, res) => {
  const info = db.prepare('DELETE FROM pemeriksaan_lab WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json({ ok: true });
});

// ======================== IMPORT EXCEL ========================
app.post('/api/import-excel', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'File Excel belum dipilih' });
  try {
    const replaceExisting = req.body.replace === 'true' || req.body.replace === true;
    const summary = importExcelFile(req.file.path, { replaceExisting });
    fs.unlinkSync(req.file.path);
    res.json({ ok: true, summary });
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: 'Gagal mengimpor file Excel: ' + err.message });
  }
});

// ======================== REPORT HELPERS (TRIWULAN & TAHUNAN) ========================
const TRIWULAN_MAP = {
  tw1: { months: ['januari', 'februari', 'maret'], label: 'Triwulan 1 (Januari - Maret)', fileTag: 'Triwulan_1' },
  tw2: { months: ['april', 'mei', 'juni'], label: 'Triwulan 2 (April - Juni)', fileTag: 'Triwulan_2' },
  tw3: { months: ['juli', 'agustus', 'september'], label: 'Triwulan 3 (Juli - September)', fileTag: 'Triwulan_3' },
  tw4: { months: ['oktober', 'november', 'desember'], label: 'Triwulan 4 (Oktober - Desember)', fileTag: 'Triwulan_4' },
};

function formatTanggalPendek(iso) {
  if (!iso) return '-';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function formatTanggalLengkapID(iso) {
  if (!iso) return '-';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  const mon = BULAN_ID[parseInt(m[2], 10) - 1] || m[2];
  return `${m[3]} ${mon} ${m[1]}`;
}

function querySkhpnByPeriode({ periode = '', bulan = '', tahun = '', jenis = '' }) {
  const where = ["COALESCE(status_proses, 'Selesai') = 'Selesai'"];
  const params = [];
  let label = 'Tahunan';
  let fileTag = 'Tahunan';

  const p = String(periode || '').toLowerCase();
  if (TRIWULAN_MAP[p]) {
    const tw = TRIWULAN_MAP[p];
    where.push(`LOWER(bulan) IN (${tw.months.map(() => '?').join(',')})`);
    params.push(...tw.months);
    label = tw.label;
    fileTag = tw.fileTag;
  } else if (bulan && String(bulan).trim()) {
    where.push('LOWER(bulan) = LOWER(?)');
    params.push(String(bulan).trim());
    label = `Bulan ${String(bulan).trim()}`;
    fileTag = `Bulan_${String(bulan).trim()}`;
  }

  if (tahun && /^\d{4}$/.test(String(tahun).trim())) {
    where.push('tanggal_registrasi LIKE ?');
    params.push(`${String(tahun).trim()}-%`);
    label = `${label} ${String(tahun).trim()}`;
    fileTag = `${fileTag}_${String(tahun).trim()}`;
  }

  if (jenis && String(jenis).trim()) {
    where.push('LOWER(jenis_pemohon) = LOWER(?)');
    params.push(String(jenis).trim());
    label = `${label} (${String(jenis).trim()})`;
    fileTag = `${fileTag}_${String(jenis).trim().replace(/\s+/g, '_')}`;
  }

  const sql = `SELECT tanggal_registrasi, nomor_skhpn, nama, kategori_pekerjaan FROM skhpn ${
    where.length ? 'WHERE ' + where.join(' AND ') : ''
  } ORDER BY tanggal_registrasi ASC, no_urut ASC, id ASC`;

  const rows = db.prepare(sql).all(...params);
  return { rows, label, fileTag };
}

// ======================== EXPORT PDF (SKHPN) ========================
app.get('/api/export/skhpn/pdf', (req, res) => {
  const { periode = 'tahunan', bulan = '', tahun = '', jenis = '' } = req.query;
  const { rows, label, fileTag } = querySkhpnByPeriode({ periode, bulan, tahun, jenis });
  const settings = getSettingsMap();

  const filename = `Laporan_SKHPN_${fileTag}_${new Date().toISOString().slice(0, 10)}.pdf`;
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/pdf');

  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  doc.pipe(res);

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const startX = doc.page.margins.left;

  // Kop Surat
  const logoBnn = path.join(__dirname, '..', 'public', 'assets', 'logo-bnn.png');
  const logoKlinik = path.join(__dirname, '..', 'public', 'assets', 'logo-klinik.png');
  const kopY = 34;

  if (fs.existsSync(logoBnn)) {
    doc.image(logoBnn, startX, kopY, { fit: [52, 52] });
  }
  if (fs.existsSync(logoKlinik)) {
    doc.image(logoKlinik, startX + pageWidth - 52, kopY, { fit: [52, 52] });
  }

  doc.font('Helvetica-Bold').fontSize(13).fillColor('#0B2545')
    .text(settings.nama_instansi || 'KLINIK PRATAMA "BNNK CIAMIS"', startX + 60, kopY + 2, { width: pageWidth - 120, align: 'center' });
  doc.font('Helvetica').fontSize(8.5).fillColor('#334155')
    .text(settings.alamat || 'Jalan Mr. Iwa Kusumasumantri Blok. 12 Kertasari Ciamis 46213', startX + 60, kopY + 19, { width: pageWidth - 120, align: 'center' })
    .text(`Telepon : ${settings.telepon || '(0265) 771899'}`, startX + 60, kopY + 31, { width: pageWidth - 120, align: 'center' })
    .text(`e-mail : ${settings.email || 'klinikpratamabnnkciamis@gmail.com'}`, startX + 60, kopY + 42, { width: pageWidth - 120, align: 'center' });

  // Double divider line
  const lineY = kopY + 58;
  doc.lineWidth(1.6).strokeColor('#0B2545').moveTo(startX, lineY).lineTo(startX + pageWidth, lineY).stroke();
  doc.lineWidth(0.5).moveTo(startX, lineY + 3).lineTo(startX + pageWidth, lineY + 3).stroke();

  // Report Heading
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#0F172A')
    .text('LAPORAN REKAPITULASI SKHPN', startX, lineY + 14, { width: pageWidth, align: 'center' });
  doc.font('Helvetica').fontSize(9.5).fillColor('#475569')
    .text(`Periode : ${label}   |   Total Pemohon : ${rows.length} Orang`, startX, lineY + 30, { width: pageWidth, align: 'center' });

  // Table config: NO | TANGGAL | NO. SKHPN | NAMA | KATEGORI KEPERLUAN
  const cols = [
    { key: 'no', label: 'NO', width: 32, align: 'center' },
    { key: 'tgl', label: 'TANGGAL', width: 72, align: 'center' },
    { key: 'no_skhpn', label: 'NO. SKHPN', width: 158, align: 'left' },
    { key: 'nama', label: 'NAMA', width: 143, align: 'left' },
    { key: 'kategori', label: 'KATEGORI KEPERLUAN', width: 110, align: 'left' },
  ];

  let y = lineY + 52;
  const headerH = 22;

  function drawTableHeader(topY) {
    doc.rect(startX, topY, pageWidth, headerH).fill('#0B2545');
    let cx = startX;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#FFFFFF');
    for (const col of cols) {
      doc.text(col.label, cx + 5, topY + 7, { width: col.width - 10, align: col.align });
      cx += col.width;
    }
    return topY + headerH;
  }

  y = drawTableHeader(y);

  if (rows.length === 0) {
    doc.rect(startX, y, pageWidth, 28).strokeColor('#CBD5E1').lineWidth(0.5).stroke();
    doc.font('Helvetica-Oblique').fontSize(9).fillColor('#64748B')
      .text('Tidak ada data SKHPN pada periode ini.', startX, y + 9, { width: pageWidth, align: 'center' });
    y += 28;
  } else {
    rows.forEach((r, idx) => {
      const vals = {
        no: String(idx + 1),
        tgl: formatTanggalPendek(r.tanggal_registrasi),
        no_skhpn: r.nomor_skhpn || '-',
        nama: r.nama || '-',
        kategori: r.kategori_pekerjaan || '-',
      };

      doc.font('Helvetica').fontSize(8.2);
      const heights = cols.map((col) => doc.heightOfString(vals[col.key], { width: col.width - 10 }));
      const rowH = Math.max(20, Math.max(...heights) + 9);

      if (y + rowH > doc.page.height - 70) {
        doc.addPage();
        y = drawTableHeader(40);
      }

      if (idx % 2 === 1) {
        doc.rect(startX, y, pageWidth, rowH).fill('#F8FAFC');
      }

      doc.rect(startX, y, pageWidth, rowH).strokeColor('#E2E8F0').lineWidth(0.5).stroke();

      let cx = startX;
      doc.fillColor('#0F172A').font('Helvetica').fontSize(8.2);
      for (const col of cols) {
        doc.text(vals[col.key], cx + 5, y + 5, { width: col.width - 10, align: col.align });
        cx += col.width;
      }
      y += rowH;
    });
  }

  // Signature block
  if (y + 110 > doc.page.height - 40) {
    doc.addPage();
    y = 50;
  }
  const signX = startX + pageWidth - 210;
  const signY = y + 22;
  const todayStr = formatTanggalLengkapID(new Date().toISOString().slice(0, 10));
  doc.font('Helvetica').fontSize(9).fillColor('#0F172A')
    .text(`${settings.kota || 'Ciamis'}, ${todayStr}`, signX, signY, { width: 210, align: 'center' })
    .text('Dokter Pemeriksa,', signX, signY + 13, { width: 210, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(9)
    .text(settings.dokter_nama || 'dr. Irfan Aktori Abdillah', signX, signY + 64, { width: 210, align: 'center', underline: true });
  doc.font('Helvetica').fontSize(7.8).fillColor('#475569')
    .text(settings.dokter_sip || '', signX, signY + 77, { width: 210, align: 'center' });

  // Page numbers
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(7.5).fillColor('#94A3B8')
      .text(`Dicetak dari SIM-SKHPN Klinik Pratama BNNK Ciamis  •  Halaman ${i + 1} dari ${range.count}`, startX, doc.page.height - 28, { width: pageWidth, align: 'center' });
  }

  doc.end();
});

// ======================== EXPORT EXCEL ========================
app.get('/api/export/:type', (req, res) => {
  const { type } = req.params;
  const { periode = '', bulan = '', tahun = '', jenis = '' } = req.query;
  const wb = XLSX.utils.book_new();
  let filename = `export_${type}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  if (type === 'skhpn' || type === 'laporan-skp') {
    const { rows, fileTag } = querySkhpnByPeriode({ periode, bulan, tahun, jenis });
    const data = rows.map((r, idx) => ({
      NO: idx + 1,
      TANGGAL: formatTanggalPendek(r.tanggal_registrasi),
      'NO. SKHPN': r.nomor_skhpn || '-',
      NAMA: r.nama || '-',
      'KATEGORI KEPERLUAN': r.kategori_pekerjaan || '-',
    }));
    const ws = XLSX.utils.json_to_sheet(data, { header: ['NO', 'TANGGAL', 'NO. SKHPN', 'NAMA', 'KATEGORI KEPERLUAN'] });
    ws['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 34 }, { wch: 32 }, { wch: 26 }];
    XLSX.utils.book_append_sheet(wb, ws, 'LAPORAN SKHPN');
    filename = `Laporan_SKHPN_${fileTag}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else if (type === 'surat-sehat') {
    const rows = db.prepare('SELECT * FROM surat_sehat ORDER BY no_urut ASC, id ASC').all();
    const data = rows.map((r, i) => ({
      NO: i + 1, 'NOMOR SURAT': r.nomor_surat, NAMA: r.nama, TTL: r.tempat_tanggal_lahir,
      UMUR: ensureUmur(r.umur, r.tempat_tanggal_lahir), ALAMAT: r.alamat, PEKERJAAN: r.pekerjaan, KEPERLUAN: r.keperluan,
      BB: r.bb, TB: r.tb, TD: r.td, NADI: r.nadi, RESPIRASI: r.respirasi, SUHU: r.suhu,
      'STATUS SEHAT': r.status_sehat, TANGGAL: r.tanggal,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'SURAT SEHAT');
    filename = `Rekap_Surat_Sehat_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else if (type === 'surat-buta-warna') {
    const rows = db.prepare('SELECT * FROM surat_buta_warna ORDER BY no_urut ASC, id ASC').all();
    const data = rows.map((r, i) => ({
      NO: i + 1, 'NOMOR SURAT': r.nomor_surat, NAMA: r.nama, TTL: r.tempat_tanggal_lahir,
      UMUR: ensureUmur(r.umur, r.tempat_tanggal_lahir), ALAMAT: r.alamat, PEKERJAAN: r.pekerjaan, KEPERLUAN: r.keperluan,
      'HASIL BUTA WARNA': r.status_buta_warna, TANGGAL: r.tanggal,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'SURAT BUTA WARNA');
    filename = `Rekap_Surat_Buta_Warna_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else if (type === 'surat-sakit') {
    const rows = db.prepare('SELECT * FROM surat_sakit ORDER BY no_urut ASC, id ASC').all();
    const data = rows.map((r, i) => ({
      NO: i + 1, 'NOMOR SURAT': r.nomor_surat, NAMA: r.nama, TTL: r.tempat_tanggal_lahir,
      UMUR: ensureUmur(r.umur, r.tempat_tanggal_lahir), ALAMAT: r.alamat, PEKERJAAN: r.pekerjaan,
      'DIAGNOSA DOKTER': r.diagnosa || '-',
      'TANGGAL MULAI': r.tanggal_mulai, 'SAMPAI': r.tanggal_sampai,
      'LAMA (HARI)': r.lama_hari, TERBILANG: r.terbilang,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'SURAT SAKIT');
    filename = `Rekap_Surat_Sakit_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else if (type === 'rekap-alat') {
    const dari = req.query.dari || '';
    const sampai = req.query.sampai || '';
    const result = buildRekapAlatData({ jenis, dari, sampai, bulan });
    const rekapData = result.printable_asc.map((r) => ({
      Tanggal: formatTanggalPendek(r.tanggal),
      'Jumlah Penambahan Alat': r.is_mutasi_awal ? 0 : (r.penambahan || ''),
      'Pemakaian Alat': r.pemakaian || '',
      'Jumlah Persediaan Alat': r.saldo,
      Keterangan: r.keterangan || '',
    }));
    const dailyData = result.rekap_harian.map((d, i) => ({
      NO: i + 1,
      TANGGAL: formatTanggalPendek(d.tanggal),
      'PENAMBAHAN (+)': d.penambahan,
      'PEMAKAIAN (-)': d.pemakaian,
      'PAKAI REGULAR': d.pakai_regular,
      'PAKAI 0 RUPIAH': d.pakai_0_rupiah,
      'SALDO AKHIR': d.saldo_akhir,
      'JUMLAH TRANSAKSI': d.transaksi,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rekapData.length ? rekapData : [{ INFO: 'Belum ada data' }]), 'REKAP ALAT');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dailyData.length ? dailyData : [{ INFO: 'Belum ada data' }]), 'LOG PER TANGGAL');
    const tag = jenis ? `_${jenis.replace(/\s+/g, '_')}` : '';
    const rangeTag = bulan ? `_${bulan}` : ((dari || sampai) ? `_${dari || 'awal'}_sd_${sampai || 'akhir'}` : '');
    filename = `Rekapan_Alat_Tes_Urine${tag}${rangeTag}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else {
    return res.status(400).json({ error: 'Tipe export tidak dikenal' });
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== DOWNLOAD PDF DOKUMEN SATUAN (A4 / F4 PRESISI) ========================
app.get('/api/pdf/:docType/:id', (req, res) => {
  const { docType, id } = req.params;
  const paper = String(req.query.paper || 'A4').toUpperCase() === 'F4' ? 'F4' : 'A4';
  const pageSize = paper === 'F4' ? [609.45, 935.43] : [595.28, 841.89]; // F4 (215x330mm) vs A4 (210x297mm)
  const s = getSettingsMap();

  let r = null;
  let filename = 'Dokumen.pdf';
  if (docType === 'surat-sehat') {
    r = db.prepare('SELECT * FROM surat_sehat WHERE id = ?').get(id);
    if (r) filename = `Surat_Sehat_${sanitizeFileSegment(r.nama)}_${paper}.pdf`;
  } else if (docType === 'surat-buta-warna') {
    r = db.prepare('SELECT * FROM surat_buta_warna WHERE id = ?').get(id);
    if (r) filename = `Surat_Buta_Warna_${sanitizeFileSegment(r.nama)}_${paper}.pdf`;
  } else if (docType === 'surat-sakit') {
    r = db.prepare('SELECT * FROM surat_sakit WHERE id = ?').get(id);
    if (r) filename = `Surat_Sakit_${sanitizeFileSegment(r.nama)}_${paper}.pdf`;
  } else if (docType === 'skhpn-form' || docType === 'skhpn-cert') {
    r = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(id);
    if (r) filename = `${docType === 'skhpn-form' ? 'Formulir_SKHPN' : 'SKHPN'}_${sanitizeFileSegment(r.nama)}_${paper}.pdf`;
  } else {
    return res.status(400).json({ error: 'Jenis dokumen tidak dikenal' });
  }

  if (!r) return res.status(404).json({ error: 'Data tidak ditemukan' });

  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/pdf');

  const doc = new PDFDocument({ size: pageSize, margin: 0 });
  doc.pipe(res);

  const W = doc.page.width;
  const H = doc.page.height;
  const framePad = 24;
  const innerX = framePad + 22;
  const innerW = W - innerX * 2;

  const NAVY = '#0B2545';
  const EMERALD = '#0F8B6D';
  const SLATE = '#334155';
  const MUTED = '#64748B';
  const BORDER = '#CBD5E1';

  // Official outer double frame
  doc.rect(framePad, framePad, W - framePad * 2, H - framePad * 2).lineWidth(1.5).strokeColor(NAVY).stroke();
  doc.rect(framePad + 4, framePad + 4, W - (framePad + 4) * 2, H - (framePad + 4) * 2).lineWidth(0.5).strokeColor(BORDER).stroke();

  // Top accent ribbon inside frame
  doc.rect(framePad + 4, framePad + 4, (W - (framePad + 4) * 2) * 0.72, 5).fill(NAVY);
  doc.rect(framePad + 4 + (W - (framePad + 4) * 2) * 0.72, framePad + 4, (W - (framePad + 4) * 2) * 0.28, 5).fill(EMERALD);

  // Kop Surat
  const logoBnn = path.join(__dirname, '..', 'public', 'assets', 'logo-bnn.png');
  const logoKlinik = path.join(__dirname, '..', 'public', 'assets', 'logo-klinik.png');
  const kopY = framePad + 20;

  if (fs.existsSync(logoBnn)) doc.image(logoBnn, innerX, kopY, { fit: [62, 62] });
  if (fs.existsSync(logoKlinik)) doc.image(logoKlinik, innerX + innerW - 62, kopY, { fit: [62, 62] });

  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(EMERALD)
    .text((s.sub_instansi || 'BADAN NARKOTIKA NASIONAL KABUPATEN CIAMIS').toUpperCase(), innerX + 68, kopY + 2, { width: innerW - 136, align: 'center', characterSpacing: 0.6 });
  doc.font('Times-Bold').fontSize(15.5).fillColor(NAVY)
    .text(s.nama_instansi || 'KLINIK PRATAMA "BNNK CIAMIS"', innerX + 68, kopY + 15, { width: innerW - 136, align: 'center' });
  doc.font('Times-Roman').fontSize(9.2).fillColor(SLATE)
    .text(s.alamat || 'Jalan Mr. Iwa Kusumasumantri Blok. 12 Kertasari Ciamis 46213', innerX + 68, kopY + 35, { width: innerW - 136, align: 'center' })
    .text(`Telepon : ${s.telepon || '(0265) 771899 / Faximili : (0265) 775093'}`, innerX + 68, kopY + 47, { width: innerW - 136, align: 'center' })
    .text(`e-mail : ${s.email || 'klinikpratamabnnkciamis@gmail.com'}`, innerX + 68, kopY + 58, { width: innerW - 136, align: 'center' });

  const lineY = kopY + 75;
  doc.lineWidth(2).strokeColor(NAVY).moveTo(innerX, lineY).lineTo(innerX + innerW, lineY).stroke();
  doc.lineWidth(0.75).strokeColor(EMERALD).moveTo(innerX, lineY + 3.5).lineTo(innerX + innerW, lineY + 3.5).stroke();

  let y = lineY + 22;

  function drawTitle(title, nomor) {
    doc.font('Times-Bold').fontSize(14.5).fillColor(NAVY)
      .text(title, innerX, y, { width: innerW, align: 'center' });
    const titleBottom = doc.y + 4;
    const barW = 140;
    doc.lineWidth(1.5).strokeColor(EMERALD).moveTo(W / 2 - barW / 2, titleBottom).lineTo(W / 2 + barW / 2, titleBottom).stroke();
    y = titleBottom + 8;
    if (nomor) {
      doc.font('Helvetica').fontSize(9.5).fillColor(SLATE)
        .text(`Nomor : ${nomor}`, innerX, y, { width: innerW, align: 'center' });
      y = doc.y + 18;
    } else {
      y += 10;
    }
  }

  function drawIdentityCard(rows) {
    // Pre-calculate height
    doc.font('Times-Roman').fontSize(11);
    let totalH = 14;
    const rowHeights = rows.map(([, val]) => {
      const h = Math.max(18, doc.heightOfString(String(val || '-'), { width: innerW - 185 }) + 5);
      totalH += h;
      return h;
    });
    totalH += 6;

    doc.roundedRect(innerX, y, innerW, totalH, 6).fillAndStroke('#F8FAFC', BORDER);
    let ry = y + 11;
    rows.forEach(([label, val, boldVal], idx) => {
      doc.font('Times-Roman').fontSize(11).fillColor(SLATE).text(label, innerX + 14, ry, { width: 145 });
      doc.text(':', innerX + 160, ry, { width: 10 });
      doc.font(boldVal ? 'Times-Bold' : 'Times-Roman').fontSize(11).fillColor('#0F172A')
        .text(String(val || '-'), innerX + 172, ry, { width: innerW - 186 });
      ry += rowHeights[idx];
    });
    y += totalH + 16;
  }

  function drawResultBanner(text, isPositive = true) {
    const bg = isPositive ? '#ECFDF5' : '#FEF2F2';
    const stroke = isPositive ? EMERALD : '#DC2626';
    const fg = isPositive ? '#065F46' : '#991B1B';
    const boxW = Math.min(400, innerW - 20);
    const boxX = innerX + (innerW - boxW) / 2;
    doc.font('Helvetica-Bold').fontSize(13.5);
    const h = Math.max(38, doc.heightOfString(text, { width: boxW - 24 }) + 20);
    doc.roundedRect(boxX, y, boxW, h, 6).lineWidth(1.4).fillAndStroke(bg, stroke);
    doc.fillColor(fg).text(text, boxX + 12, y + (h - 14) / 2, { width: boxW - 24, align: 'center' });
    y += h + 18;
  }

  function drawDoctorSign(dateIso, includeNip = false) {
    const signBlockH = includeNip ? 132 : 118;
    const minSignY = H - framePad - 40 - signBlockH;
    const signY = Math.max(y + 18, minSignY);
    const sx = innerX + innerW - 225;

    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text(`${s.kota || 'Ciamis'}, ${formatTanggalLengkapID(dateIso)}`, sx, signY, { width: 225, align: 'center' })
      .text('Dokter Pemeriksa,', sx, signY + 16, { width: 225, align: 'center' });
    doc.font('Times-Bold').fontSize(11.5).fillColor(NAVY)
      .text(s.dokter_nama || 'dr. Irfan Aktori Abdillah', sx, signY + 82, { width: 225, align: 'center', underline: true });
    doc.font('Times-Roman').fontSize(9).fillColor(SLATE)
      .text(s.dokter_sip || '', sx, signY + 98, { width: 225, align: 'center' });
    if (includeNip && s.dokter_nip) {
      doc.text(s.dokter_nip, sx, signY + 111, { width: 225, align: 'center' });
    }
  }

  function drawBottomFooter() {
    const fy = H - framePad - 18;
    doc.lineWidth(0.5).strokeColor(BORDER).moveTo(innerX, fy - 6).lineTo(innerX + innerW, fy - 6).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
      .text(`${s.nama_instansi || 'Klinik Pratama BNNK Ciamis'}  •  Dokumen Resmi Pemeriksaan Kesehatan`, innerX, fy, { width: innerW, align: 'center', lineBreak: false });
  }

  if (docType === 'surat-sehat') {
    drawTitle('SURAT KETERANGAN SEHAT', r.nomor_surat || '-');
    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text('Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada Klinik Pratama BNN Kabupaten Ciamis, dengan ini menerangkan bahwa :', innerX, y, { width: innerW, align: 'justify' });
    y = doc.y + 12;

    drawIdentityCard([
      ['Nama Lengkap', r.nama, true],
      ['Tempat, Tanggal Lahir', r.tempat_tanggal_lahir, false],
      ['Umur', ensureUmur(r.umur, r.tempat_tanggal_lahir), false],
      ['Pekerjaan', r.pekerjaan, false],
      ['Alamat', r.alamat, false],
    ]);

    // 2x3 Vital Signs Grid
    doc.font('Helvetica-Bold').fontSize(9).fillColor(NAVY)
      .text('HASIL PEMERIKSAAN FISIK / TANDA VITAL', innerX, y);
    y = doc.y + 6;
    const vitals = [
      ['Berat Badan', `${r.bb || '-'} Kg`, 'Tinggi Badan', `${r.tb || '-'} Cm`],
      ['Tekanan Darah (TD)', `${r.td || '-'} mmHg`, 'Denyut Nadi', `${r.nadi || '-'} x/menit`],
      ['Respirasi', `${r.respirasi || '-'} x/menit`, 'Suhu Tubuh', `${r.suhu || '-'} °C`],
    ];
    const halfW = innerW / 2;
    const rowH = 22;
    vitals.forEach(([l1, v1, l2, v2], i) => {
      const ry = y + i * rowH;
      if (i % 2 === 0) doc.rect(innerX, ry, innerW, rowH).fill('#F8FAFC');
      doc.rect(innerX, ry, halfW, rowH).lineWidth(0.5).strokeColor(BORDER).stroke();
      doc.rect(innerX + halfW, ry, halfW, rowH).lineWidth(0.5).strokeColor(BORDER).stroke();
      doc.font('Times-Roman').fontSize(10).fillColor(SLATE).text(l1, innerX + 8, ry + 6, { width: 105 });
      doc.font('Times-Bold').fontSize(10).fillColor('#0F172A').text(`: ${v1}`, innerX + 114, ry + 6, { width: halfW - 120 });
      doc.font('Times-Roman').fontSize(10).fillColor(SLATE).text(l2, innerX + halfW + 8, ry + 6, { width: 105 });
      doc.font('Times-Bold').fontSize(10).fillColor('#0F172A').text(`: ${v2}`, innerX + halfW + 114, ry + 6, { width: halfW - 120 });
    });
    y += vitals.length * rowH + 16;

    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text('Berdasarkan hasil pemeriksaan fisik pada hari ini, yang bersangkutan dinyatakan dalam keadaan :', innerX, y, { width: innerW });
    y = doc.y + 10;
    const isSehat = !String(r.status_sehat || 'SEHAT').toUpperCase().includes('TIDAK');
    drawResultBanner(String(r.status_sehat || 'SEHAT').toUpperCase(), isSehat);

    doc.font('Times-Bold').fontSize(11).fillColor(NAVY).text('Untuk Keperluan : ', innerX, y, { continued: true })
      .font('Times-Roman').fillColor('#0F172A').text(r.keperluan || '-');
    y = doc.y + 10;
    doc.font('Times-Roman').fontSize(10.5).fillColor(SLATE)
      .text('Demikian Surat Keterangan Sehat ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.', innerX, y, { width: innerW });
    y = doc.y;
    drawDoctorSign(r.tanggal, false);
  } else if (docType === 'surat-buta-warna') {
    drawTitle('SURAT KETERANGAN HASIL TES BUTA WARNA', r.nomor_surat || '-');
    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text('Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada Klinik Pratama BNN Kabupaten Ciamis, dengan ini menerangkan bahwa :', innerX, y, { width: innerW, align: 'justify' });
    y = doc.y + 14;

    drawIdentityCard([
      ['Nama Lengkap', r.nama, true],
      ['Tempat, Tanggal Lahir', r.tempat_tanggal_lahir, false],
      ['Umur', ensureUmur(r.umur, r.tempat_tanggal_lahir), false],
      ['Pekerjaan', r.pekerjaan, false],
      ['Alamat', r.alamat, false],
    ]);

    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text('Berdasarkan pemeriksaan tes buta warna (Ishihara) yang telah dilakukan pada hari ini, yang bersangkutan dinyatakan :', innerX, y, { width: innerW, align: 'justify' });
    y = doc.y + 14;

    const isNormal = String(r.status_buta_warna || 'TIDAK BUTA WARNA').toUpperCase().includes('TIDAK');
    drawResultBanner(String(r.status_buta_warna || 'TIDAK BUTA WARNA').toUpperCase(), isNormal);

    doc.font('Times-Bold').fontSize(11).fillColor(NAVY).text('Untuk Keperluan : ', innerX, y, { continued: true })
      .font('Times-Roman').fillColor('#0F172A').text(r.keperluan || '-');
    y = doc.y + 14;
    doc.font('Times-Roman').fontSize(10.5).fillColor(SLATE)
      .text('Demikian Surat Keterangan Hasil Tes Buta Warna ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.', innerX, y, { width: innerW });
    y = doc.y;
    drawDoctorSign(r.tanggal, false);
  } else if (docType === 'surat-sakit') {
    drawTitle('SURAT KETERANGAN SAKIT', r.nomor_surat || '-');
    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text('Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada Klinik Pratama BNN Kabupaten Ciamis, menerangkan bahwa berdasarkan hasil pemeriksaan medis kepada pasien :', innerX, y, { width: innerW, align: 'justify' });
    y = doc.y + 12;

    drawIdentityCard([
      ['Nama Lengkap', r.nama, true],
      ['Tempat, Tanggal Lahir', r.tempat_tanggal_lahir, false],
      ['Umur', ensureUmur(r.umur, r.tempat_tanggal_lahir), false],
      ['Pekerjaan', r.pekerjaan, false],
      ['Alamat', r.alamat, false],
    ]);

    // Box Diagnosa Dokter & Masa Istirahat
    const diagText = String(r.diagnosa || '').trim() || '-';
    const periodText = `${r.lama_hari} (${r.terbilang}) hari, terhitung mulai tanggal ${formatTanggalLengkapID(r.tanggal_mulai)} s/d ${formatTanggalLengkapID(r.tanggal_sampai)}`;
    doc.font('Times-Roman').fontSize(11);
    const diagH = Math.max(18, doc.heightOfString(diagText, { width: innerW - 185 }) + 4);
    const perH = Math.max(18, doc.heightOfString(periodText, { width: innerW - 185 }) + 4);
    const boxH = diagH + perH + 34;

    doc.roundedRect(innerX, y, innerW, boxH, 6).lineWidth(1).fillAndStroke('#FFFBEB', '#D97706');
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#92400E')
      .text('KETERANGAN MEDIS & ANJURAN ISTIRAHAT', innerX + 14, y + 9);
    let by = y + 25;
    doc.font('Times-Bold').fontSize(11).fillColor('#0F172A').text('Diagnosa Dokter', innerX + 14, by, { width: 145 });
    doc.text(':', innerX + 160, by, { width: 10 });
    doc.font('Times-Bold').fontSize(11).fillColor('#92400E').text(diagText, innerX + 172, by, { width: innerW - 186 });
    by += diagH + 4;
    doc.font('Times-Bold').fontSize(11).fillColor('#0F172A').text('Istirahat Sakit', innerX + 14, by, { width: 145 });
    doc.text(':', innerX + 160, by, { width: 10 });
    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A').text(periodText, innerX + 172, by, { width: innerW - 186 });

    y += boxH + 18;
    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text('Oleh karena itu yang bersangkutan perlu diberikan istirahat sakit agar dapat menjalani pemulihan kesehatan dengan optimal.', innerX, y, { width: innerW, align: 'justify' });
    doc.text('Demikian surat keterangan sakit ini diberikan untuk diketahui dan dipergunakan sebagaimana mestinya.', innerX, doc.y + 10, { width: innerW });
    y = doc.y;
    drawDoctorSign(r.tanggal_mulai, false);
  } else if (docType === 'skhpn-cert') {
    drawTitle('SURAT KETERANGAN HASIL PEMERIKSAAN NARKOTIKA', r.nomor_skhpn || '-');
    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A').text(
      `Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada ${s.nama_instansi || 'Klinik Pratama BNNK Ciamis'}, menerangkan bahwa telah dilakukan pemeriksaan fisik, wawancara skrining (DAST-10), dan tes urine terhadap :`,
      innerX, y, { width: innerW, align: 'justify' }
    );
    y = doc.y + 12;
    drawIdentityCard([
      ['Nama Lengkap', r.nama, true],
      ['NIK', r.nik, false],
      ['Tempat, Tanggal Lahir', `${r.tempat_tanggal_lahir || '-'} (${ensureUmur(r.umur, r.tempat_tanggal_lahir)})`, false],
      ['Jenis Kelamin', r.jenis_kelamin, false],
      ['Pekerjaan', r.pekerjaan, false],
      ['Alamat', r.alamat, false],
      ['Keperluan', r.keperluan, false],
    ]);
    doc.font('Times-Roman').fontSize(11).fillColor('#0F172A')
      .text(`Berdasarkan hasil pemeriksaan yang telah dilakukan pada tanggal ${formatTanggalLengkapID(r.tanggal_registrasi)}, yang bersangkutan dinyatakan :`, innerX, y, { width: innerW });
    y = doc.y + 12;
    const isNeg = String(r.terindikasi || 'Tidak Terindikasi').toLowerCase().includes('tidak');
    drawResultBanner(`${String(r.terindikasi || 'TIDAK TERINDIKASI').toUpperCase()} MENGGUNAKAN NARKOTIKA`, isNeg);
    doc.font('Times-Bold').fontSize(10.5).fillColor(NAVY).text('Hasil Skrining DAST-10 : ', innerX, y, { continued: true })
      .font('Times-Roman').fillColor('#0F172A').text(r.skrining_dast10 || 'Tidak Ditemukan Indikasi Masalah');
    doc.font('Times-Roman').fontSize(10.5).fillColor(SLATE).text('Demikian Surat Keterangan Hasil Pemeriksaan Narkotika ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.', innerX, doc.y + 10, { width: innerW });
    y = doc.y;
    drawDoctorSign(r.tanggal_terbit || r.tanggal_registrasi, true);
  } else if (docType === 'skhpn-form') {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(SLATE)
      .text(`NO : ${r.no_urut || '-'}  |  NO. REG : ${r.nomor_registrasi || '-'}`, innerX, y - 10, { width: innerW, align: 'right' });
    y += 4;
    drawTitle('FORMULIR\nSURAT KETERANGAN HASIL PEMERIKSAAN NARKOTIKA', '');

    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(NAVY).text('IDENTITAS DIRI', innerX, y);
    y += 14;
    doc.font('Times-Roman').fontSize(10.5).fillColor('#0F172A').text('Saya yang bertanda tangan di bawah ini :', innerX, y);
    y = doc.y + 8;
    drawIdentityCard([
      ['Nama', r.nama, true],
      ['Jenis Kelamin', r.jenis_kelamin, false],
      ['Tempat, Tgl Lahir', r.tempat_tanggal_lahir, false],
      ['Alamat', r.alamat, false],
      ['Pekerjaan', r.pekerjaan, false],
      ['Nomor Telepon', r.no_ponsel, false],
      ['Email', r.email, false],
      ['Keperluan', r.keperluan, false],
    ]);
    doc.font('Times-Roman').fontSize(10.5).fillColor('#0F172A').text(
      'Dengan ini menyatakan bersedia diambil urine untuk keperluan pemeriksaan terhadap Zat Psikoaktif (Narkotika, Psikotropika dan Zat Adiktif Lainnya) dan bersedia memberikan keterangan yang diperlukan sesuai dengan nomor yang tertera pada pot urine dan formulir urine ini.',
      innerX, y, { width: innerW, align: 'justify' }
    );
    const fy = Math.max(doc.y + 20, H - framePad - 172);
    doc.font('Times-Bold').fontSize(10).fillColor(NAVY).text('Petugas Pemeriksa :', innerX, fy);
    doc.font('Times-Roman').fontSize(9.8).fillColor(SLATE)
      .text('1. Nama                        : ___________________________', innerX, fy + 16)
      .text('   No. Identitas (KTP/SIM) : ___________________________', innerX, fy + 32)
      .text('2. Nama                        : ___________________________', innerX, fy + 52)
      .text('   No. Identitas (KTP/SIM) : ___________________________', innerX, fy + 68);

    const sx = innerX + innerW - 210;
    doc.font('Times-Roman').fontSize(10.5).fillColor('#0F172A')
      .text(`${s.kota || 'Ciamis'}, ${formatTanggalLengkapID(r.tanggal_registrasi)}`, sx, fy, { width: 210, align: 'center' })
      .text('Yang Menyatakan,', sx, fy + 15, { width: 210, align: 'center' });
    doc.font('Times-Bold').fontSize(10.5).fillColor(NAVY)
      .text(r.nama, sx, fy + 74, { width: 210, align: 'center', underline: true });
    drawBottomFooter();

    // HALAMAN 2: ANAMNESA, PEMERIKSAAN FISIK & PEMERIKSAAN PSIKIATRIS (sesuai FORMULIR_terbaru.docx)
    doc.addPage({ size: pageSize, margin: 0 });
    doc.lineWidth(1.2).strokeColor(NAVY).rect(framePad, framePad, W - framePad * 2, H - framePad * 2).stroke();
    doc.lineWidth(0.4).strokeColor('#B48A3E').rect(framePad + 4, framePad + 4, W - (framePad + 4) * 2, H - (framePad + 4) * 2).stroke();

    let y2 = framePad + 22;
    const secHdr = (title) => {
      doc.roundedRect(innerX, y2, innerW, 20, 3).fill(NAVY);
      doc.font('Helvetica-Bold').fontSize(9.2).fillColor('#FFFFFF').text(title, innerX + 8, y2 + 5, { width: innerW - 16 });
      y2 += 26;
    };

    // 1. ANAMNESA
    secHdr('ANAMNESA');
    doc.font('Times-Bold').fontSize(9.8).fillColor('#0F172A')
      .text('1. Pernahkah Anda berobat ke dokter dalam 1 minggu terakhir ini? (Lingkari salah satu)', innerX, y2, { width: innerW });
    y2 += 15;
    doc.font('Times-Roman').fontSize(9.5).fillColor('#0F172A')
      .text('   [  ] Pernah       [  ] Tidak Pernah', innerX, y2);
    y2 += 14;
    doc.text('   Terakhir berobat tanggal : _________________________    Bukti Resep :  Ada / Tidak Ada', innerX, y2);
    y2 += 14;
    doc.text('   Diagnosa penyakit           : _________________________________________________________', innerX, y2);
    y2 += 14;
    doc.text('   Obat yang diberikan        : 1. ___________________  2. ___________________  3. ___________________', innerX, y2);
    y2 += 18;

    doc.font('Times-Bold').fontSize(9.8).fillColor('#0F172A')
      .text('2. Pernahkah Anda mencoba salah satu jenis narkoba?   Pernah / Tidak Pernah', innerX, y2, { width: innerW });
    y2 += 14;
    doc.font('Times-Roman').fontSize(9.3).fillColor(SLATE)
      .text('   Jika pernah, lingkari jenis Narkoba di bawah ini:', innerX, y2);
    y2 += 13;
    doc.font('Times-Roman').fontSize(9.3).fillColor('#0F172A')
      .text('   a. Heroin / Putau             b. Ganja / Cimeng             c. Kokain                    d. Ecstacy / Inex', innerX, y2);
    y2 += 13;
    doc.text('   e. Sabu / Methamfetamin   f. Obat penenang (BK, dll)   g. Alkohol                   h. Lain-lain: ____________', innerX, y2);
    y2 += 14;
    doc.text('   Kapan terakhir kali Anda menggunakannya? : ___________________________________________', innerX, y2);
    y2 += 16;

    doc.font('Times-Bold').fontSize(9.8).fillColor('#0F172A')
      .text('3. Pernahkah Anda berobat masalah Narkoba?   Pernah / Tidak Pernah', innerX, y2, { width: innerW });
    y2 += 14;
    doc.font('Times-Roman').fontSize(9.5).fillColor('#0F172A')
      .text('   Jika pernah, kapan terakhir kali Anda berobat untuk masalah Narkoba? : _____________________', innerX, y2);
    y2 += 22;

    // 2. PEMERIKSAAN FISIK
    secHdr('PEMERIKSAAN FISIK (Diisi Oleh Dokter)');
    doc.font('Times-Bold').fontSize(9.5).fillColor(NAVY).text('Tanda-Tanda Vital', innerX, y2);
    y2 += 14;
    doc.font('Times-Roman').fontSize(9.5).fillColor('#0F172A')
      .text('   TD : __________ mmHg    Nadi (P) : ________ x/mnt    Respirasi (R) : ________ x/mnt    Suhu (S) : ______ °C', innerX, y2);
    y2 += 14;
    doc.text('   BB : __________ kg          TB : __________ cm', innerX, y2);
    y2 += 18;

    const physRows = [
      ['Keadaan Umum', 'Penampilan :  ( ) Rapi   ( ) Tidak Rapi    |    Cara Berjalan :  ( ) Biasa   ( ) Sempoyongan'],
      ['', 'Cara Bicara :  ( ) Biasa   ( ) Pelo / Cadel'],
      ['Mata', 'Konjunctiva :  ( ) Normal   ( ) Anemis   ( ) Hiperemis    |    Sklera :  ( ) Normal   ( ) Ikterik'],
      ['', 'Pupil :  ( ) Normal   ( ) Miosis   ( ) Midriasis'],
      ['Ekstremitas', 'Needle Track :  ( ) Ada   ( ) Tidak Ada    |    Tremor :  ( ) Ada   ( ) Tidak Ada'],
    ];
    for (const [lbl, val] of physRows) {
      if (lbl) doc.font('Times-Bold').fontSize(9.5).fillColor(NAVY).text(lbl, innerX, y2, { width: 95 });
      doc.font('Times-Roman').fontSize(9.4).fillColor('#0F172A').text(val, innerX + 98, y2, { width: innerW - 98 });
      y2 += 15;
    }
    y2 += 10;

    // 3. PEMERIKSAAN PSIKIATRIS
    secHdr('PEMERIKSAAN PSIKIATRIS (Diisi Oleh Dokter)');
    const psikRows = [
      ['Alur Pembicaraan', ':  ( ) Normal      ( ) Tidak Normal'],
      ['Waham', ':  ( ) Ada          ( ) Tidak Ada'],
      ['Halusinasi', ':  ( ) Ada          ( ) Tidak Ada    —  ( ) Akustik   ( ) Visual   ( ) Lain-lain: ________________'],
    ];
    for (const [lbl, val] of psikRows) {
      doc.font('Times-Bold').fontSize(9.5).fillColor('#0F172A').text(lbl, innerX, y2, { width: 110 });
      doc.font('Times-Roman').fontSize(9.5).fillColor('#0F172A').text(val, innerX + 112, y2, { width: innerW - 112 });
      y2 += 16;
    }

    // Tanda Tangan Dokter Pemeriksa di Halaman 2
    const signY2 = Math.max(y2 + 24, H - framePad - 135);
    const sx2 = innerX + innerW - 225;
    doc.font('Times-Roman').fontSize(10.5).fillColor('#0F172A')
      .text(`${s.kota || 'Ciamis'}, ${formatTanggalLengkapID(r.tanggal_registrasi)}`, sx2, signY2, { width: 225, align: 'center', lineBreak: false })
      .text(`${s.dokter_jabatan || 'Dokter Pemeriksa'},`, sx2, signY2 + 15, { width: 225, align: 'center', lineBreak: false });
    doc.font('Times-Bold').fontSize(10.5).fillColor(NAVY)
      .text(s.dokter_nama || 'dr. Irfan Aktori Abdillah', sx2, signY2 + 68, { width: 225, align: 'center', underline: true, lineBreak: false });
    if (s.dokter_sip) {
      doc.font('Helvetica').fontSize(8).fillColor(SLATE)
        .text(s.dokter_sip, sx2, signY2 + 83, { width: 225, align: 'center', lineBreak: false });
    }
  }

  drawBottomFooter();
  doc.end();
});

app.listen(PORT, () => {
  console.log(`Server Database SKHPN BNNK Ciamis berjalan di http://localhost:${PORT}`);
});
