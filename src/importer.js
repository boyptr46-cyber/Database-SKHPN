const XLSX = require('xlsx');
const db = require('./db');

const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const BULAN_MAP = {};
BULAN_ID.forEach((b, i) => { BULAN_MAP[b.toLowerCase()] = i + 1; });

function excelDateToISO(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // Parse "06 Januari 2026"
  const m1 = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m1) {
    const mon = BULAN_MAP[m1[2].toLowerCase()];
    if (mon) {
      return `${m1[3]}-${String(mon).padStart(2, '0')}-${String(m1[1]).padStart(2, '0')}`;
    }
  }
  // Parse DD-MM-YYYY or DD/MM/YYYY
  const m2 = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m2) {
    return `${m2[3]}-${String(m2[2]).padStart(2, '0')}-${String(m2[1]).padStart(2, '0')}`;
  }
  return s;
}

function getBulanFromISO(iso, fallback = '') {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const idx = parseInt(iso.slice(5, 7), 10) - 1;
    if (idx >= 0 && idx < 12) return BULAN_ID[idx];
  }
  return fallback || '';
}

function cleanStr(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function cleanNumStr(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') {
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  }
  return String(v).trim();
}

function importExcelFile(filePath, { replaceExisting = false } = {}) {
  const wb = XLSX.readFile(filePath, { cellDates: false });
  const summary = {
    skhpn: 0,
    surat_sehat: 0,
    surat_sakit: 0,
    rekap_alat: 0,
    pemeriksaan_lab: 0,
  };

  const runImport = db.transaction(() => {
    if (replaceExisting) {
      db.exec(`
        DELETE FROM skhpn;
        DELETE FROM surat_sehat;
        DELETE FROM surat_sakit;
        DELETE FROM rekap_alat;
        DELETE FROM pemeriksaan_lab;
      `);
    }

    // 1. Sheet DATA -> skhpn
    if (wb.Sheets['DATA']) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets['DATA'], { header: 1, defval: '' });
      const stmt = db.prepare(`
        INSERT INTO skhpn (
          no_urut, tanggal_registrasi, tanggal_terbit, nomor_registrasi, nomor_skhpn,
          nik, nama, tempat_tanggal_lahir, jenis_kelamin, alamat, pekerjaan,
          kategori_pekerjaan, jenis_pemohon, keperluan, no_ponsel, email,
          terindikasi, umur, bulan, catatan, skrining_dast10
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (let i = 5; i < rows.length; i++) {
        const r = rows[i];
        const nama = cleanStr(r[6]);
        if (!nama || nama === '0') continue;
        const noUrut = parseInt(r[0], 10) || (summary.skhpn + 1);
        const tglReg = excelDateToISO(r[1]);
        const tglTerbit = excelDateToISO(r[2]) || tglReg;
        const bulan = cleanStr(r[19]) || getBulanFromISO(tglReg);
        const terindikasi = cleanStr(r[16]) || 'Tidak Terindikasi';
        const dast = cleanStr(r[23]) || (terindikasi.toLowerCase().includes('tidak') ? 'Tidak Ditemukan Indikasi Masalah' : 'Ditemukan Indikasi Masalah');
        const rawJenis = cleanStr(r[12]).toLowerCase();
        const jenisPemohon = (rawJenis.includes('0') || rawJenis.includes('nol') || rawJenis.includes('gratis')) ? '0 Rupiah' : 'Regular';
        stmt.run(
          noUrut, tglReg, tglTerbit, cleanStr(r[3]), cleanStr(r[4]),
          cleanStr(r[5]), nama, cleanStr(r[7]), cleanStr(r[8]), cleanStr(r[9]),
          cleanStr(r[10]), cleanStr(r[11]) || 'Lain - Lain', jenisPemohon,
          cleanStr(r[13]), cleanStr(r[14]), cleanStr(r[15]),
          terindikasi, cleanStr(r[18]), bulan, cleanStr(r[20]), dast
        );
        summary.skhpn++;
      }
    }

    // 2. Sheet S SEHAT -> surat_sehat
    if (wb.Sheets['S SEHAT']) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets['S SEHAT'], { header: 1, defval: '' });
      const stmt = db.prepare(`
        INSERT INTO surat_sehat (
          no_urut, nomor_surat, nama, tempat_tanggal_lahir, umur, alamat,
          pekerjaan, keperluan, bb, tb, td, nadi, respirasi, suhu,
          status_sehat, status_buta_warna, tanggal
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (let i = 3; i < rows.length; i++) {
        const r = rows[i];
        const nama = cleanStr(r[2]);
        if (!nama || nama === '0') continue;
        const noUrut = parseInt(r[0], 10) || (summary.surat_sehat + 1);
        const tgl = excelDateToISO(r[14]) || excelDateToISO(r[15]);
        stmt.run(
          noUrut, cleanStr(r[1]), nama, cleanStr(r[3]), cleanStr(r[4]), cleanStr(r[5]),
          cleanStr(r[6]), cleanStr(r[7]), cleanNumStr(r[8]), cleanNumStr(r[9]),
          cleanStr(r[10]), cleanNumStr(r[11]), cleanNumStr(r[12]), cleanNumStr(r[13]),
          'SEHAT', 'TIDAK BUTA WARNA', tgl
        );
        summary.surat_sehat++;
      }
    }

    // 3. Sheet S SAKIT -> surat_sakit
    if (wb.Sheets['S SAKIT']) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets['S SAKIT'], { header: 1, defval: '' });
      const stmt = db.prepare(`
        INSERT INTO surat_sakit (
          no_urut, nomor_surat, nama, tempat_tanggal_lahir, umur, alamat,
          pekerjaan, tanggal_mulai, tanggal_sampai, lama_hari, terbilang
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (let i = 3; i < rows.length; i++) {
        const r = rows[i];
        const nama = cleanStr(r[2]);
        if (!nama || nama === '0') continue;
        const noUrut = parseInt(r[0], 10) || (summary.surat_sakit + 1);
        const tglMulai = excelDateToISO(r[11]) || excelDateToISO(r[7]);
        const tglSampai = excelDateToISO(r[12]) || excelDateToISO(r[8]) || tglMulai;
        const lama = parseInt(r[9], 10) || 1;
        stmt.run(
          noUrut, cleanStr(r[1]), nama, cleanStr(r[3]), cleanStr(r[4]), cleanStr(r[5]),
          cleanStr(r[6]), tglMulai, tglSampai, lama, cleanStr(r[10]) || 'Satu'
        );
        summary.surat_sakit++;
      }
    }

    // 4. Sheet REKAP ALAT -> rekap_alat
    if (wb.Sheets['REKAP ALAT']) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets['REKAP ALAT'], { header: 1, defval: '' });
      const stmt = db.prepare(`
        INSERT INTO rekap_alat (tanggal, jenis_alat, penambahan, pemakaian, keterangan)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (let i = 5; i < rows.length; i++) {
        const r = rows[i];
        const tgl = excelDateToISO(r[0]);
        const tambah = parseInt(r[1], 10) || 0;
        const pakai = parseInt(r[2], 10) || 0;
        const ket = cleanStr(r[4]);
        if (!tgl && !tambah && !pakai && !ket) continue;
        if (!tambah && !pakai && !ket) continue;
        const ketLow = ket.toLowerCase();
        const jenisAlat = (ketLow.includes('0 rupiah') || ketLow.includes('0 rp') || ketLow.includes('nol rupiah')) ? '0 Rupiah' : 'Regular';
        stmt.run(tgl, jenisAlat, tambah, pakai, ket);
        summary.rekap_alat++;
      }
    }

    // 5. Sheet PEMERIKSAAN -> pemeriksaan_lab
    if (wb.Sheets['PEMERIKSAAN']) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets['PEMERIKSAAN'], { header: 1, defval: '' });
      const stmt = db.prepare(`
        INSERT INTO pemeriksaan_lab (nama, tanggal, gds, kolesterol, asam_urat, keterangan)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const nama = cleanStr(r[1]);
        if (!nama) continue;
        stmt.run(
          nama, excelDateToISO(r[2]), cleanNumStr(r[3]),
          cleanNumStr(r[4]), cleanNumStr(r[5]), cleanStr(r[6])
        );
        summary.pemeriksaan_lab++;
      }
    }
  });

  runImport();
  return summary;
}

module.exports = { importExcelFile, BULAN_ID, excelDateToISO, getBulanFromISO };
