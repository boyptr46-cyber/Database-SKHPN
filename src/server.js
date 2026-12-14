const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const db = require('./db');
const { importExcelFile, BULAN_ID, getBulanFromISO } = require('./importer');

const app = express();
const PORT = process.env.PORT || 3000;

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

const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const arsipDir = path.join(__dirname, '..', 'data', 'arsip');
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

  const totalSkhpn = db.prepare('SELECT COUNT(*) as c FROM skhpn').get().c;
  const totalSehat = db.prepare('SELECT COUNT(*) as c FROM surat_sehat').get().c;
  const totalButaWarna = db.prepare('SELECT COUNT(*) as c FROM surat_buta_warna').get().c;
  const totalSakit = db.prepare('SELECT COUNT(*) as c FROM surat_sakit').get().c;
  const totalLab = db.prepare('SELECT COUNT(*) as c FROM pemeriksaan_lab').get().c;

  const stokRow = db.prepare('SELECT COALESCE(SUM(penambahan), 0) as tambah, COALESCE(SUM(pemakaian), 0) as pakai FROM rekap_alat').get();
  const sisaAlat = (stokRow.tambah || 0) - (stokRow.pakai || 0);
  const stokReg = db.prepare("SELECT COALESCE(SUM(penambahan - pemakaian), 0) as s FROM rekap_alat WHERE LOWER(COALESCE(jenis_alat,'Regular')) = 'regular'").get().s;
  const stok0Rp = db.prepare("SELECT COALESCE(SUM(penambahan - pemakaian), 0) as s FROM rekap_alat WHERE LOWER(COALESCE(jenis_alat,'')) = '0 rupiah'").get().s;
  const totalRegular = db.prepare("SELECT COUNT(*) as c FROM skhpn WHERE LOWER(COALESCE(jenis_pemohon,'Regular')) = 'regular'").get().c;
  const total0Rupiah = db.prepare("SELECT COUNT(*) as c FROM skhpn WHERE LOWER(COALESCE(jenis_pemohon,'')) = '0 rupiah'").get().c;

  const byBulanRaw = db.prepare('SELECT bulan, COUNT(*) as count FROM skhpn GROUP BY bulan').all();
  const bulanMap = {};
  for (const r of byBulanRaw) {
    if (r.bulan) bulanMap[r.bulan.toLowerCase()] = (bulanMap[r.bulan.toLowerCase()] || 0) + r.count;
  }
  const byBulan = BULAN_ID.map((b) => ({ bulan: b, count: bulanMap[b.toLowerCase()] || 0 }));

  const byKategori = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(kategori_pekerjaan), ''), 'Lain - Lain') as label, COUNT(*) as count
    FROM skhpn GROUP BY label ORDER BY count DESC
  `).all();

  const byGender = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(jenis_kelamin), ''), 'Lainnya') as label, COUNT(*) as count
    FROM skhpn GROUP BY label ORDER BY count DESC
  `).all();

  const byHasil = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(terindikasi), ''), 'Tidak Terindikasi') as label, COUNT(*) as count
    FROM skhpn GROUP BY label ORDER BY count DESC
  `).all();

  const byJenis = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(jenis_pemohon), ''), 'Regular') as label, COUNT(*) as count
    FROM skhpn GROUP BY label ORDER BY count DESC
  `).all();

  const recentSkhpn = db.prepare('SELECT * FROM skhpn ORDER BY id DESC LIMIT 6').all();

  res.json({
    kpi: {
      totalSkhpn,
      totalRegular,
      total0Rupiah,
      target,
      capaianPersen: target > 0 ? Math.round((totalSkhpn / target) * 1000) / 10 : 0,
      sisaAlat,
      sisaAlatRegular: stokReg,
      sisaAlat0Rupiah: stok0Rp,
      totalTambahAlat: stokRow.tambah || 0,
      totalPakaiAlat: stokRow.pakai || 0,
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

app.get('/api/skhpn', (req, res) => {
  const { q = '', bulan = '', kategori = '', terindikasi = '', jenis = '' } = req.query;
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

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO skhpn (
        no_urut, tanggal_registrasi, tanggal_terbit, nomor_registrasi, nomor_skhpn,
        nik, nama, tempat_tanggal_lahir, jenis_kelamin, alamat, pekerjaan,
        kategori_pekerjaan, jenis_pemohon, keperluan, no_ponsel, email,
        terindikasi, umur, bulan, catatan, skrining_dast10
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      noUrut, tglReg, tglTerbit, b.nomor_registrasi || '', b.nomor_skhpn || '',
      b.nik || '', String(b.nama).trim(), b.tempat_tanggal_lahir || '', b.jenis_kelamin || 'Laki-laki',
      b.alamat || '', b.pekerjaan || '', b.kategori_pekerjaan || 'Pekerjaan',
      b.jenis_pemohon || 'Regular', b.keperluan || '', b.no_ponsel || '', b.email || '',
      terindikasi, b.umur || '', bulan, b.catatan || '', dast
    );

    if (b.potong_stok_alat !== false) {
      const jenisAlat = b.jenis_pemohon || 'Regular';
      db.prepare(`
        INSERT INTO rekap_alat (tanggal, jenis_alat, penambahan, pemakaian, keterangan, skhpn_id)
        VALUES (?, ?, 0, 1, ?, ?)
      `).run(tglReg, jenisAlat, `Terpakai SKHPN (${jenisAlat}) - ${String(b.nama).trim()}`, info.lastInsertRowid);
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

  db.prepare(`
    UPDATE skhpn SET
      no_urut = ?, tanggal_registrasi = ?, tanggal_terbit = ?, nomor_registrasi = ?, nomor_skhpn = ?,
      nik = ?, nama = ?, tempat_tanggal_lahir = ?, jenis_kelamin = ?, alamat = ?, pekerjaan = ?,
      kategori_pekerjaan = ?, jenis_pemohon = ?, keperluan = ?, no_ponsel = ?, email = ?,
      terindikasi = ?, umur = ?, bulan = ?, catatan = ?, skrining_dast10 = ?
    WHERE id = ?
  `).run(
    b.no_urut ?? existing.no_urut, tglReg, b.tanggal_terbit ?? existing.tanggal_terbit,
    b.nomor_registrasi ?? existing.nomor_registrasi, b.nomor_skhpn ?? existing.nomor_skhpn,
    b.nik ?? existing.nik, b.nama ?? existing.nama, b.tempat_tanggal_lahir ?? existing.tempat_tanggal_lahir,
    b.jenis_kelamin ?? existing.jenis_kelamin, b.alamat ?? existing.alamat, b.pekerjaan ?? existing.pekerjaan,
    b.kategori_pekerjaan ?? existing.kategori_pekerjaan, b.jenis_pemohon ?? existing.jenis_pemohon,
    b.keperluan ?? existing.keperluan, b.no_ponsel ?? existing.no_ponsel, b.email ?? existing.email,
    terindikasi, b.umur ?? existing.umur, bulan, b.catatan ?? existing.catatan, dast,
    req.params.id
  );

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

function calcAgeStr(ttl) {
  const m = String(ttl || '').match(/(\d{4})/);
  if (!m) return '';
  const y = parseInt(m[1], 10);
  const now = new Date().getFullYear();
  return (y > 1920 && y <= now) ? `${now - y} Th` : '';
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
  const umur = String(b.umur || '').trim() || calcAgeStr(b.tempat_tanggal_lahir);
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
    db.prepare(`
      UPDATE skhpn SET
        tanggal_registrasi=?, tanggal_terbit=?, nomor_registrasi=?, nomor_skhpn=?,
        nik=?, nama=?, tempat_tanggal_lahir=?, jenis_kelamin=?, alamat=?, pekerjaan=?,
        kategori_pekerjaan=?, jenis_pemohon=?, keperluan=?, no_ponsel=?, email=?,
        terindikasi=?, umur=?, bulan=?, skrining_dast10=?
      WHERE id=?
    `).run(
      tglReg, tglReg, noReg || existing.nomor_registrasi, noSkhpn || existing.nomor_skhpn,
      b.nik || existing.nik, nama, b.tempat_tanggal_lahir || existing.tempat_tanggal_lahir,
      b.jenis_kelamin || existing.jenis_kelamin, b.alamat || existing.alamat,
      b.pekerjaan || existing.pekerjaan, kategori, jenisPemohon,
      b.keperluan || existing.keperluan, b.no_ponsel || existing.no_ponsel,
      b.email || existing.email, terindikasi, umur || existing.umur, bulan, dast, existing.id
    );
    const updated = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(existing.id);
    return res.json({ status: 'updated', record: updated });
  }

  const maxRow = db.prepare('SELECT COALESCE(MAX(no_urut), 0) as m FROM skhpn').get();
  const noUrut = (maxRow.m || 0) + 1;

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO skhpn (
        no_urut, tanggal_registrasi, tanggal_terbit, nomor_registrasi, nomor_skhpn,
        nik, nama, tempat_tanggal_lahir, jenis_kelamin, alamat, pekerjaan,
        kategori_pekerjaan, jenis_pemohon, keperluan, no_ponsel, email,
        terindikasi, umur, bulan, catatan, skrining_dast10
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      noUrut, tglReg, tglReg, noReg, noSkhpn,
      b.nik || '', nama, b.tempat_tanggal_lahir || '', b.jenis_kelamin || 'Laki-laki',
      b.alamat || '', b.pekerjaan || '', kategori, jenisPemohon,
      b.keperluan || '', b.no_ponsel || '', b.email || '',
      terindikasi, umur, bulan, b.catatan || 'Sync dari BOSS BNN', dast
    );

    if (b.potong_stok_alat !== false) {
      db.prepare(`
        INSERT INTO rekap_alat (tanggal, jenis_alat, penambahan, pemakaian, keterangan, skhpn_id)
        VALUES (?, ?, 0, 1, ?, ?)
      `).run(tglReg, jenisPemohon, `Terpakai SKHPN (${jenisPemohon}) - ${nama}`, info.lastInsertRowid);
    }

    return info.lastInsertRowid;
  });

  const newId = tx();
  res.status(201).json({ status: 'created', record: db.prepare('SELECT * FROM skhpn WHERE id = ?').get(newId) });
});

app.get('/api/skhpn/:id/arsip', (req, res) => {
  const rows = db.prepare('SELECT id, skhpn_id, jenis_dokumen, nama_file, mime_type, source_url, created_at FROM skhpn_arsip WHERE skhpn_id = ? ORDER BY id ASC').all(req.params.id);
  res.json(rows);
});

app.post('/api/skhpn/:id/arsip', upload.single('file'), (req, res) => {
  const skhpn = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(req.params.id);
  if (!skhpn) return res.status(404).json({ error: 'Data SKHPN tidak ditemukan' });

  const folderName = sanitizeFileSegment(`${skhpn.nomor_registrasi || skhpn.id}_${skhpn.nama}`);
  const targetDir = path.join(arsipDir, folderName);
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

  let jenisDok = String(req.body.jenis_dokumen || 'Dokumen Pendukung').trim();
  let namaFile = '';
  let mimeType = '';
  let finalPath = '';
  const sourceUrl = String(req.body.source_url || '').trim();

  if (req.file) {
    const ext = path.extname(req.file.originalname) || '.pdf';
    namaFile = sanitizeFileSegment(req.body.nama_file || `${jenisDok}${ext}`);
    mimeType = req.file.mimetype || 'application/octet-stream';
    finalPath = path.join(targetDir, namaFile);
    fs.renameSync(req.file.path, finalPath);
  } else if (req.body.base64) {
    const raw = String(req.body.base64);
    const base64Data = raw.includes(',') ? raw.split(',')[1] : raw;
    mimeType = req.body.mime_type || 'application/pdf';
    const extFromMime = mimeType.includes('jpeg') || mimeType.includes('jpg') ? '.jpg'
      : mimeType.includes('png') ? '.png' : '.pdf';
    namaFile = sanitizeFileSegment(req.body.nama_file || `${jenisDok}${extFromMime}`);
    if (!path.extname(namaFile)) namaFile += extFromMime;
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
    return res.json(db.prepare('SELECT id, skhpn_id, jenis_dokumen, nama_file, mime_type, source_url, created_at FROM skhpn_arsip WHERE id = ?').get(prev.id));
  }

  const info = db.prepare(`
    INSERT INTO skhpn_arsip (skhpn_id, jenis_dokumen, nama_file, file_path, mime_type, source_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(skhpn.id, jenisDok, namaFile, finalPath, mimeType, sourceUrl);

  res.status(201).json(db.prepare('SELECT id, skhpn_id, jenis_dokumen, nama_file, mime_type, source_url, created_at FROM skhpn_arsip WHERE id = ?').get(info.lastInsertRowid));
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
    b.umur || '', b.alamat || '', b.pekerjaan || '', b.keperluan || '',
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
    b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir, b.umur ?? ex.umur, b.alamat ?? ex.alamat,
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
    b.umur || '', b.alamat || '', b.pekerjaan || '', b.keperluan || '',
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
    b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir, b.umur ?? ex.umur, b.alamat ?? ex.alamat,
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
      tanggal_mulai, tanggal_sampai, lama_hari, terbilang
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    noUrut, b.nomor_surat || '', String(b.nama).trim(), b.tempat_tanggal_lahir || '',
    b.umur || '', b.alamat || '', b.pekerjaan || '',
    b.tanggal_mulai || new Date().toISOString().slice(0, 10),
    b.tanggal_sampai || b.tanggal_mulai || new Date().toISOString().slice(0, 10),
    lama, terbilang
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
      tanggal_mulai=?, tanggal_sampai=?, lama_hari=?, terbilang=?
    WHERE id=?
  `).run(
    b.no_urut ?? ex.no_urut, b.nomor_surat ?? ex.nomor_surat, b.nama ?? ex.nama,
    b.tempat_tanggal_lahir ?? ex.tempat_tanggal_lahir, b.umur ?? ex.umur, b.alamat ?? ex.alamat,
    b.pekerjaan ?? ex.pekerjaan, b.tanggal_mulai ?? ex.tanggal_mulai,
    b.tanggal_sampai ?? ex.tanggal_sampai, lama, terbilang, req.params.id
  );
  res.json(db.prepare('SELECT * FROM surat_sakit WHERE id = ?').get(req.params.id));
});

app.delete('/api/surat-sakit/:id', (req, res) => {
  const info = db.prepare('DELETE FROM surat_sakit WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
  res.json({ ok: true });
});

// ======================== REKAP ALAT ========================
app.get('/api/rekap-alat', (req, res) => {
  const { jenis = '' } = req.query;
  const allRows = db.prepare('SELECT * FROM rekap_alat ORDER BY id ASC').all();
  let saldoRegular = 0;
  let saldo0Rupiah = 0;
  for (const r of allRows) {
    const diff = (r.penambahan || 0) - (r.pemakaian || 0);
    if (String(r.jenis_alat || 'Regular').toLowerCase() === '0 rupiah') saldo0Rupiah += diff;
    else saldoRegular += diff;
  }

  const filtered = jenis
    ? allRows.filter((r) => String(r.jenis_alat || 'Regular').toLowerCase() === jenis.toLowerCase())
    : allRows;

  let saldo = 0;
  const withSaldo = filtered.map((r) => {
    saldo += (r.penambahan || 0) - (r.pemakaian || 0);
    return { ...r, saldo };
  });

  res.json({
    saldo_akhir: saldo,
    saldo_total: saldoRegular + saldo0Rupiah,
    saldo_regular: saldoRegular,
    saldo_0_rupiah: saldo0Rupiah,
    items: withSaldo.reverse(),
  });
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
  const where = [];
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
      UMUR: r.umur, ALAMAT: r.alamat, PEKERJAAN: r.pekerjaan, KEPERLUAN: r.keperluan,
      BB: r.bb, TB: r.tb, TD: r.td, NADI: r.nadi, RESPIRASI: r.respirasi, SUHU: r.suhu,
      'STATUS SEHAT': r.status_sehat, TANGGAL: r.tanggal,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'SURAT SEHAT');
    filename = `Rekap_Surat_Sehat_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else if (type === 'surat-buta-warna') {
    const rows = db.prepare('SELECT * FROM surat_buta_warna ORDER BY no_urut ASC, id ASC').all();
    const data = rows.map((r, i) => ({
      NO: i + 1, 'NOMOR SURAT': r.nomor_surat, NAMA: r.nama, TTL: r.tempat_tanggal_lahir,
      UMUR: r.umur, ALAMAT: r.alamat, PEKERJAAN: r.pekerjaan, KEPERLUAN: r.keperluan,
      'HASIL BUTA WARNA': r.status_buta_warna, TANGGAL: r.tanggal,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'SURAT BUTA WARNA');
    filename = `Rekap_Surat_Buta_Warna_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else if (type === 'surat-sakit') {
    const rows = db.prepare('SELECT * FROM surat_sakit ORDER BY no_urut ASC, id ASC').all();
    const data = rows.map((r, i) => ({
      NO: i + 1, 'NOMOR SURAT': r.nomor_surat, NAMA: r.nama, TTL: r.tempat_tanggal_lahir,
      UMUR: r.umur, ALAMAT: r.alamat, PEKERJAAN: r.pekerjaan,
      'TANGGAL MULAI': r.tanggal_mulai, 'SAMPAI': r.tanggal_sampai,
      'LAMA (HARI)': r.lama_hari, TERBILANG: r.terbilang,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'SURAT SAKIT');
    filename = `Rekap_Surat_Sakit_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else if (type === 'rekap-alat') {
    const rows = jenis
      ? db.prepare("SELECT * FROM rekap_alat WHERE LOWER(COALESCE(jenis_alat,'Regular')) = LOWER(?) ORDER BY id ASC").all(jenis)
      : db.prepare('SELECT * FROM rekap_alat ORDER BY id ASC').all();
    let saldo = 0;
    const data = rows.map((r, i) => {
      saldo += (r.penambahan || 0) - (r.pemakaian || 0);
      return {
        NO: i + 1, TANGGAL: r.tanggal, 'JENIS ALAT': r.jenis_alat || 'Regular', PENAMBAHAN: r.penambahan,
        PEMAKAIAN: r.pemakaian, 'PERSEDIAAN (SALDO)': saldo, KETERANGAN: r.keterangan,
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'REKAP ALAT');
    const tag = jenis ? `_${jenis.replace(/\s+/g, '_')}` : '';
    filename = `Rekap_Alat_Urine${tag}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  } else {
    return res.status(400).json({ error: 'Tipe export tidak dikenal' });
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== DOWNLOAD PDF DOKUMEN SATUAN ========================
app.get('/api/pdf/:docType/:id', (req, res) => {
  const { docType, id } = req.params;
  const s = getSettingsMap();

  let r = null;
  let filename = 'Dokumen.pdf';
  if (docType === 'surat-sehat') {
    r = db.prepare('SELECT * FROM surat_sehat WHERE id = ?').get(id);
    if (r) filename = `Surat_Sehat_${sanitizeFileSegment(r.nama)}.pdf`;
  } else if (docType === 'surat-buta-warna') {
    r = db.prepare('SELECT * FROM surat_buta_warna WHERE id = ?').get(id);
    if (r) filename = `Surat_Buta_Warna_${sanitizeFileSegment(r.nama)}.pdf`;
  } else if (docType === 'surat-sakit') {
    r = db.prepare('SELECT * FROM surat_sakit WHERE id = ?').get(id);
    if (r) filename = `Surat_Sakit_${sanitizeFileSegment(r.nama)}.pdf`;
  } else if (docType === 'skhpn-form' || docType === 'skhpn-cert') {
    r = db.prepare('SELECT * FROM skhpn WHERE id = ?').get(id);
    if (r) filename = `${docType === 'skhpn-form' ? 'Formulir_SKHPN' : 'SKHPN'}_${sanitizeFileSegment(r.nama)}.pdf`;
  } else {
    return res.status(400).json({ error: 'Jenis dokumen tidak dikenal' });
  }

  if (!r) return res.status(404).json({ error: 'Data tidak ditemukan' });

  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/pdf');

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(res);

  const startX = doc.page.margins.left;
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const logoBnn = path.join(__dirname, '..', 'public', 'assets', 'logo-bnn.png');
  const logoKlinik = path.join(__dirname, '..', 'public', 'assets', 'logo-klinik.png');

  // Kop Surat
  const kopY = 38;
  if (fs.existsSync(logoBnn)) doc.image(logoBnn, startX, kopY, { fit: [56, 56] });
  if (fs.existsSync(logoKlinik)) doc.image(logoKlinik, startX + pageWidth - 56, kopY, { fit: [56, 56] });

  doc.font('Times-Bold').fontSize(14).fillColor('#000')
    .text(s.nama_instansi || 'KLINIK PRATAMA "BNNK CIAMIS"', startX + 64, kopY + 2, { width: pageWidth - 128, align: 'center' });
  doc.font('Times-Roman').fontSize(9.5)
    .text(s.alamat || 'Jalan Mr. Iwa Kusumasumantri Blok. 12 Kertasari Ciamis 46213', startX + 64, kopY + 20, { width: pageWidth - 128, align: 'center' })
    .text(`Telepon : ${s.telepon || '(0265) 771899 / Faximili : (0265) 775093'}`, startX + 64, kopY + 32, { width: pageWidth - 128, align: 'center' })
    .text(`e-mail : ${s.email || 'klinikpratamabnnkciamis@gmail.com'}`, startX + 64, kopY + 44, { width: pageWidth - 128, align: 'center' });

  const lineY = kopY + 62;
  doc.lineWidth(1.8).strokeColor('#000').moveTo(startX, lineY).lineTo(startX + pageWidth, lineY).stroke();
  doc.lineWidth(0.6).moveTo(startX, lineY + 3).lineTo(startX + pageWidth, lineY + 3).stroke();

  let y = lineY + 20;

  function drawTitle(title, nomor) {
    doc.font('Times-Bold').fontSize(13.5).text(title, startX, y, { width: pageWidth, align: 'center', underline: true });
    y = doc.y + 4;
    if (nomor) {
      doc.font('Times-Roman').fontSize(11).text(`Nomor : ${nomor}`, startX, y, { width: pageWidth, align: 'center' });
      y = doc.y + 14;
    } else {
      y += 10;
    }
  }

  function drawKeyValue(rows) {
    for (const [label, val, boldVal] of rows) {
      doc.font('Times-Roman').fontSize(11).text(label, startX, y, { width: 145 });
      doc.text(':', startX + 145, y, { width: 12 });
      doc.font(boldVal ? 'Times-Bold' : 'Times-Roman').fontSize(11).text(String(val || '-'), startX + 158, y, { width: pageWidth - 158 });
      y = Math.max(y + 18, doc.y + 4);
    }
    y += 6;
  }

  function drawResultBox(text) {
    const boxW = 360;
    const boxX = startX + (pageWidth - boxW) / 2;
    doc.font('Times-Bold').fontSize(13);
    const h = Math.max(30, doc.heightOfString(text, { width: boxW - 20 }) + 14);
    doc.rect(boxX, y, boxW, h).lineWidth(1.2).strokeColor('#000').stroke();
    doc.text(text, boxX + 10, y + (h - 14) / 2, { width: boxW - 20, align: 'center' });
    y += h + 16;
  }

  function drawDoctorSign(dateIso, signY, includeNip = false) {
    const sx = startX + pageWidth - 220;
    doc.font('Times-Roman').fontSize(11)
      .text(`${s.kota || 'Ciamis'}, ${formatTanggalLengkapID(dateIso)}`, sx, signY, { width: 220, align: 'center' })
      .text('Dokter Pemeriksa,', sx, signY + 15, { width: 220, align: 'center' });
    doc.font('Times-Bold').fontSize(11)
      .text(s.dokter_nama || 'dr. Irfan Aktori Abdillah', sx, signY + 78, { width: 220, align: 'center', underline: true });
    doc.font('Times-Roman').fontSize(9)
      .text(s.dokter_sip || '', sx, signY + 93, { width: 220, align: 'center' });
    if (includeNip && s.dokter_nip) {
      doc.text(s.dokter_nip, sx, signY + 106, { width: 220, align: 'center' });
    }
  }

  if (docType === 'surat-sehat') {
    drawTitle('SURAT KETERANGAN SEHAT', r.nomor_surat || '-');
    doc.font('Times-Roman').fontSize(11).text('Dengan ini saya menerangkan bahwa :', startX, y);
    y = doc.y + 10;
    drawKeyValue([
      ['Nama', r.nama, true],
      ['Tempat, Tanggal Lahir', `${r.tempat_tanggal_lahir || '-'}     Umur : ${r.umur || '-'}`, false],
      ['Alamat', r.alamat, false],
      ['Pekerjaan', r.pekerjaan, false],
    ]);
    doc.font('Times-Roman').fontSize(11).text('Pada pemeriksaan saya hari ini menyatakan dalam keadaan :', startX, y);
    y = doc.y + 12;
    drawResultBox(r.status_sehat || 'SEHAT');
    doc.font('Times-Bold').fontSize(11).text('Untuk keperluan :', startX, y);
    doc.font('Times-Roman').fontSize(11).text(r.keperluan || '-', startX, doc.y + 2, { width: pageWidth });
    const footerY = doc.y + 28;
    const vitals = [
      ['Berat Badan', `${r.bb || '-'} Kg`],
      ['Tinggi Badan', `${r.tb || '-'} Cm`],
      ['TD', `${r.td || '-'} mmHg`],
      ['Nadi', `${r.nadi || '-'} x/menit`],
      ['Respirasi', `${r.respirasi || '-'} x/menit`],
      ['Suhu', `${r.suhu || '-'} °C`],
    ];
    let vy = footerY;
    for (const [vl, vv] of vitals) {
      doc.font('Times-Roman').fontSize(10.5).text(vl, startX, vy, { width: 90 });
      doc.text(`: ${vv}`, startX + 92, vy, { width: 130 });
      vy += 16;
    }
    drawDoctorSign(r.tanggal, footerY, false);
  } else if (docType === 'surat-buta-warna') {
    drawTitle('SURAT KETERANGAN HASIL BUTA WARNA', r.nomor_surat || '-');
    doc.font('Times-Roman').fontSize(11).text('Dengan ini saya menerangkan bahwa :', startX, y);
    y = doc.y + 10;
    drawKeyValue([
      ['Nama', r.nama, true],
      ['Tempat, Tanggal Lahir', `${r.tempat_tanggal_lahir || '-'}     Umur : ${r.umur || '-'}`, false],
      ['Alamat', r.alamat, false],
      ['Pekerjaan', r.pekerjaan, false],
    ]);
    doc.font('Times-Roman').fontSize(11).text('Pada pemeriksaan test buta warna, saya hari ini menyatakan dalam keadaan :', startX, y);
    y = doc.y + 12;
    drawResultBox(r.status_buta_warna || 'TIDAK BUTA WARNA');
    doc.font('Times-Bold').fontSize(11).text('Untuk keperluan :', startX, y);
    doc.font('Times-Roman').fontSize(11).text(r.keperluan || '-', startX, doc.y + 2, { width: pageWidth });
    drawDoctorSign(r.tanggal, doc.y + 32, false);
  } else if (docType === 'surat-sakit') {
    drawTitle('SURAT KETERANGAN SAKIT', r.nomor_surat || '-');
    doc.font('Times-Roman').fontSize(11).text('Dengan ini menerangkan bahwa berdasarkan hasil pemeriksaan yang telah dilakukan kepada pasien :', startX, y, { width: pageWidth });
    y = doc.y + 12;
    drawKeyValue([
      ['Nama', r.nama, true],
      ['Tempat, Tanggal Lahir', `${r.tempat_tanggal_lahir || '-'}     Umur : ${r.umur || '-'}`, false],
      ['Alamat', r.alamat, false],
      ['Pekerjaan', r.pekerjaan, false],
    ]);
    doc.font('Times-Roman').fontSize(11).text(
      `Diberikan istirahat sakit selama ${r.lama_hari} (${r.terbilang}) hari terhitung mulai tanggal ${formatTanggalLengkapID(r.tanggal_mulai)} sampai dengan tanggal ${formatTanggalLengkapID(r.tanggal_sampai)}.`,
      startX, y + 6, { width: pageWidth, align: 'justify' }
    );
    doc.text('Demikian surat ini diberikan untuk diketahui dan dipergunakan sebagaimana mestinya.', startX, doc.y + 12, { width: pageWidth });
    drawDoctorSign(r.tanggal_mulai, doc.y + 32, false);
  } else if (docType === 'skhpn-cert') {
    drawTitle('SURAT KETERANGAN HASIL PEMERIKSAAN NARKOTIKA', r.nomor_skhpn || '-');
    doc.font('Times-Roman').fontSize(11).text(
      `Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada ${s.nama_instansi || 'Klinik Pratama BNNK Ciamis'}, menerangkan bahwa telah dilakukan pemeriksaan fisik, wawancara skrining (DAST-10), dan tes urine terhadap :`,
      startX, y, { width: pageWidth, align: 'justify' }
    );
    y = doc.y + 12;
    drawKeyValue([
      ['Nama', r.nama, true],
      ['NIK', r.nik, false],
      ['Tempat, Tanggal Lahir', `${r.tempat_tanggal_lahir || '-'} (${r.umur || '-'})`, false],
      ['Jenis Kelamin', r.jenis_kelamin, false],
      ['Pekerjaan', r.pekerjaan, false],
      ['Alamat', r.alamat, false],
      ['Keperluan', r.keperluan, false],
    ]);
    doc.font('Times-Roman').fontSize(11).text(`Berdasarkan hasil pemeriksaan yang telah dilakukan pada tanggal ${formatTanggalLengkapID(r.tanggal_registrasi)}, yang bersangkutan dinyatakan :`, startX, y, { width: pageWidth });
    y = doc.y + 12;
    drawResultBox(`${String(r.terindikasi || 'TIDAK TERINDIKASI').toUpperCase()} MENGGUNAKAN NARKOTIKA`);
    doc.font('Times-Bold').fontSize(10.5).text(`Hasil Skrining DAST-10 : `, startX, y, { continued: true })
      .font('Times-Roman').text(r.skrining_dast10 || 'Tidak Ditemukan Indikasi Masalah');
    doc.font('Times-Roman').fontSize(11).text('Demikian Surat Keterangan Hasil Pemeriksaan Narkotika ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.', startX, doc.y + 10, { width: pageWidth });
    drawDoctorSign(r.tanggal_terbit || r.tanggal_registrasi, doc.y + 26, true);
  } else if (docType === 'skhpn-form') {
    doc.font('Times-Roman').fontSize(10).text(`NO. URUT : ${r.no_urut || '-'} / Reg : ${r.nomor_registrasi || '-'}`, startX, y - 8, { width: pageWidth, align: 'right' });
    y += 10;
    drawTitle('FORMULIR\nSURAT KETERANGAN HASIL PEMERIKSAAN NARKOTIKA', '');
    doc.font('Times-Bold').fontSize(11).text('IDENTITAS DIRI', startX, y);
    doc.font('Times-Roman').fontSize(11).text('Saya yang bertanda tangan di bawah ini :', startX, doc.y + 4);
    y = doc.y + 10;
    drawKeyValue([
      ['Nama', r.nama, true],
      ['NIK', r.nik, false],
      ['Jenis Kelamin', r.jenis_kelamin, false],
      ['Tempat, Tanggal Lahir', r.tempat_tanggal_lahir, false],
      ['Alamat', r.alamat, false],
      ['Pekerjaan', r.pekerjaan, false],
      ['No. Telepon', r.no_ponsel, false],
      ['Email', r.email, false],
      ['Keperluan', r.keperluan, false],
    ]);
    doc.font('Times-Roman').fontSize(11).text(
      'Dengan ini menyatakan bersedia diambil urine untuk keperluan pemeriksaan narkotika di Klinik Pratama BNN Kabupaten Ciamis, dan menyatakan bahwa data identitas yang saya berikan di atas adalah benar.',
      startX, y, { width: pageWidth, align: 'justify' }
    );
    const fy = doc.y + 24;
    doc.font('Times-Bold').fontSize(10.5).text('Petugas Pemeriksa :', startX, fy);
    doc.font('Times-Roman').fontSize(10)
      .text('1. Nama                  : _______________________', startX, fy + 16)
      .text('   No. Identitas (KTP) : _______________________', startX, fy + 32)
      .text('2. Nama                  : _______________________', startX, fy + 52)
      .text('   No. Identitas (KTP) : _______________________', startX, fy + 68);

    const sx = startX + pageWidth - 210;
    doc.font('Times-Roman').fontSize(11)
      .text(`${s.kota || 'Ciamis'}, ${formatTanggalLengkapID(r.tanggal_registrasi)}`, sx, fy, { width: 210, align: 'center' })
      .text('Yang Menyatakan,', sx, fy + 15, { width: 210, align: 'center' });
    doc.font('Times-Bold').fontSize(11)
      .text(r.nama, sx, fy + 76, { width: 210, align: 'center', underline: true });
  }

  doc.end();
});

app.listen(PORT, () => {
  console.log(`Server Database SKHPN BNNK Ciamis berjalan di http://localhost:${PORT}`);
});
