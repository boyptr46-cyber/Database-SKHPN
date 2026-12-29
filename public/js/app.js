// SIM-SKHPN Klinik Pratama BNNK Ciamis — Frontend App
const state = {
  settings: {},
  skhpnList: [],
  sehatList: [],
  bwList: [],
  sakitList: [],
  alatList: [],
  labList: [],
  layananList: [],
  masterList: [],
  currentView: 'dashboard',
};

const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const VIEW_META = {
  dashboard: ['Dashboard Layanan SKHPN', 'Ringkasan capaian, stok alat tes urine, dan layanan Klinik Pratama BNNK Ciamis'],
  registrasi: ['Registrasi Awal', 'Pencatatan awal pemohon sebelum lanjut ke Input SKHPN Baru'],
  skhpn: ['Database & Input SKHPN (Regular & 0 Rupiah)', 'Penginputan cepat, filter Regular / 0 Rupiah, dan cetak Formulir / Lembar SKHPN'],
  sehat: ['Surat Keterangan Sehat', 'Kelola data pemeriksaan fisik (tanda vital) dan cetak Surat Keterangan Sehat'],
  bw: ['Surat Keterangan Buta Warna', 'Kelola data pemeriksaan tes buta warna dan cetak Surat Keterangan Hasil Buta Warna'],
  sakit: ['Surat Keterangan Sakit', 'Input surat istirahat sakit dengan hitung hari & terbilang otomatis'],
  alat: ['Rekap Stok Alat Tes Urine', 'Pantau penambahan, pemakaian, dan saldo persediaan alat tes urine'],
  lab: ['Pemeriksaan Laboratorium', 'Catatan pemeriksaan GDS, Kolesterol, dan Asam Urat'],
  layanan: ['Daftar Layanan SKHPN', 'Rekap jumlah layanan harian per petugas lengkap dengan Export PDF A4/F4 & tanda tangan'],
  master: ['Data Master Penandatangan', 'Kelola daftar Dokter Pemeriksa, Admin Tanda Tangan, Jabatan, dan No. SIP / SIPP / NIP'],
  laporan: ['Laporan, Export/Import Excel & PDF', 'Download laporan Triwulan 1–4 / Tahunan (Excel & PDF), impor Excel, dan pengaturan'],
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatDateID(iso) {
  if (!iso) return '-';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  const mon = BULAN_ID[parseInt(m[2], 10) - 1] || m[2];
  return `${m[3]} ${mon} ${m[1]}`;
}

function calcAgeFromTTL(ttl) {
  const BULAN = { januari:0, februari:1, maret:2, april:3, mei:4, juni:5, juli:6, agustus:7, september:8, oktober:9, november:10, desember:11 };
  const str = String(ttl || '').toLowerCase();
  let lahir = null, m;
  if ((m = str.match(/(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+(\d{4})/))) lahir = new Date(+m[3], BULAN[m[2]], +m[1]);
  else if ((m = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) lahir = new Date(+m[1], +m[2] - 1, +m[3]);
  else if ((m = str.match(/(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/))) lahir = new Date(+m[3], +m[2] - 1, +m[1]);
  else if ((m = str.match(/(\d{4})/))) lahir = new Date(+m[1], 0, 1);
  if (!lahir || isNaN(lahir) || lahir.getFullYear() <= 1920) return '';
  const now = new Date();
  let umur = now.getFullYear() - lahir.getFullYear();
  if (now.getMonth() < lahir.getMonth() || (now.getMonth() === lahir.getMonth() && now.getDate() < lahir.getDate())) umur--;
  return umur >= 0 ? `${umur} tahun` : '';
}
function umurTampil(r) { return calcAgeFromTTL(r.tempat_tanggal_lahir) || (String(r.umur || '').match(/(\d+)/) ? `${String(r.umur).match(/(\d+)/)[1]} tahun` : '-'); }

function terbilang(n) {
  const num = parseInt(n, 10) || 1;
  const w = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
  if (num < 12) return w[num];
  if (num < 20) return w[num - 10] + ' Belas';
  if (num < 100) return w[Math.floor(num / 10)] + ' Puluh' + (num % 10 ? ' ' + w[num % 10] : '');
  return String(num);
}

function toast(msg) {
  const wrap = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.remove(); }, 3200);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: opts.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Terjadi kesalahan server');
  return data;
}

// ================= THEME SWITCHER =================
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('skhpn_theme', theme);
  document.querySelectorAll('[data-set-theme]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.setTheme === theme);
  });
}

document.querySelectorAll('[data-set-theme]').forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.setTheme));
});

// ================= NAVIGATION =================
function switchView(view) {
  state.currentView = view;
  document.querySelectorAll('.view-panel').forEach((p) => p.classList.remove('active'));
  const target = document.getElementById(`view-${view}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-item').forEach((n) => {
    n.classList.toggle('active', n.dataset.view === view);
  });

  const meta = VIEW_META[view] || ['SIM-SKHPN', ''];
  document.getElementById('topbar-title').textContent = meta[0];
  document.getElementById('topbar-subtitle').textContent = meta[1];
  document.getElementById('sidebar').classList.remove('open');

  if (view === 'dashboard') loadDashboard();
  if (view === 'registrasi') loadRegistrasiAwal();
  if (view === 'skhpn') loadSkhpn();
  if (view === 'sehat') loadSehat();
  if (view === 'bw') loadBw();
  if (view === 'sakit') loadSakit();
  if (view === 'alat') loadAlat();
  if (view === 'layanan') loadLayanan();
  if (view === 'master') loadMaster();
  if (view === 'lab') loadLab();
  if (view === 'laporan') loadSettings();
}
window.switchView = switchView;

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

document.getElementById('mobile-menu-btn').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});

// ================= MODALS =================
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
window.openModal = openModal;
window.closeModal = closeModal;

document.querySelectorAll('.modal-backdrop').forEach((bd) => {
  bd.addEventListener('click', (e) => {
    if (e.target === bd) bd.classList.remove('open');
  });
});

// ================= DASHBOARD =================
let activeDashJenis = '';

document.querySelectorAll('[data-dash-jenis]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-dash-jenis]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeDashJenis = btn.dataset.dashJenis;
    loadDashboard();
  });
});

async function loadDashboard() {
  try {
    const qs = activeDashJenis ? `?jenis=${encodeURIComponent(activeDashJenis)}` : '';
    const data = await api(`/api/stats${qs}`);
    const k = data.kpi;
    const isFiltered = Boolean(activeDashJenis);

    document.getElementById('kpi-skhpn-label').textContent = isFiltered ? `Pemohon SKHPN (${activeDashJenis})` : 'Total Pemohon SKHPN';
    document.getElementById('kpi-skhpn').textContent = k.totalSkhpn;
    document.getElementById('kpi-progress').style.width = `${Math.min(100, k.capaianPersen)}%`;
    document.getElementById('kpi-target-meta').textContent = `Target: ${k.target} • Capaian ${k.capaianPersen}%`;

    document.getElementById('kpi-stok-label').textContent = isFiltered ? `Stok Alat Urine (${activeDashJenis})` : 'Sisa Stok Alat Urine';
    document.getElementById('kpi-stok').textContent = k.sisaAlat;
    document.getElementById('kpi-stok-meta').textContent = isFiltered
      ? `Masuk: ${k.totalTambahAlat} • Terpakai: ${k.totalPakaiAlat}`
      : `Regular: ${k.sisaAlatRegular ?? k.sisaAlat} • 0 Rupiah: ${k.sisaAlat0Rupiah ?? 0}`;

    document.getElementById('dash-chart-title').textContent = isFiltered
      ? `Tren Pemohon SKHPN ${activeDashJenis} per Bulan`
      : 'Tren Pemohon SKHPN per Bulan';
    const expParams = new URLSearchParams({ periode: 'tahunan' });
    if (activeDashJenis) expParams.set('jenis', activeDashJenis);
    document.getElementById('dash-export-excel').href = `/api/export/skhpn?${expParams.toString()}`;
    document.getElementById('dash-export-pdf').href = `/api/export/skhpn/pdf?${expParams.toString()}`;

    document.getElementById('kpi-sehat').textContent = k.totalSehat;
    document.getElementById('kpi-bw-meta').textContent = `Surat Buta Warna: ${k.totalButaWarna || 0}`;
    document.getElementById('kpi-sakit').textContent = k.totalSakit;
    document.getElementById('kpi-lab-meta').textContent = `Pemeriksaan Lab: ${k.totalLab} data`;

    // Sidebar & Tab badges (always reflect totals)
    const totalAll = k.totalSkhpnAll ?? k.totalSkhpn;
    const totalAlatAll = k.sisaAlatTotal ?? k.sisaAlat;
    document.getElementById('badge-skhpn').textContent = totalAll;
    document.getElementById('badge-sehat').textContent = k.totalSehat;
    document.getElementById('badge-bw').textContent = k.totalButaWarna || 0;
    document.getElementById('badge-sakit').textContent = k.totalSakit;
    document.getElementById('badge-alat').textContent = totalAlatAll;
    document.getElementById('badge-lab').textContent = k.totalLab;

    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setTxt('tab-dash-all', totalAll);
    setTxt('tab-dash-regular', k.totalRegular ?? 0);
    setTxt('tab-dash-0rp', k.total0Rupiah ?? 0);
    setTxt('tab-skhpn-all', totalAll);
    setTxt('tab-skhpn-regular', k.totalRegular ?? 0);
    setTxt('tab-skhpn-0rp', k.total0Rupiah ?? 0);
    setTxt('tab-alat-all', totalAlatAll);
    setTxt('tab-alat-regular', k.sisaAlatRegular ?? 0);
    setTxt('tab-alat-0rp', k.sisaAlat0Rupiah ?? 0);

    // Monthly bar chart
    const maxVal = Math.max(1, ...data.byBulan.map((b) => b.count));
    document.getElementById('chart-bulan').innerHTML = data.byBulan.map((b) => {
      const pct = Math.max(4, Math.round((b.count / maxVal) * 100));
      return `
        <div class="bar-col" title="${b.bulan}: ${b.count} pemohon">
          <div class="bar-val">${b.count || ''}</div>
          <div class="bar-rect" style="height:${b.count ? pct : 3}%; ${b.count ? '' : 'opacity:0.2;'}"></div>
          <div class="bar-label">${b.bulan.slice(0, 3)}</div>
        </div>
      `;
    }).join('');

    // Category breakdown
    const totalKat = Math.max(1, k.totalSkhpn);
    document.getElementById('chart-kategori').innerHTML = data.byKategori.map((c) => {
      const pct = Math.round((c.count / totalKat) * 100);
      return `
        <div class="stat-row">
          <div class="stat-row-head">
            <span class="stat-row-label">${esc(c.label)}</span>
            <span class="stat-row-val">${c.count} (${pct}%)</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join('');

    // Jenis, Gender & Hasil badges
    const badgeParts = [];
    (data.byJenis || []).forEach((j) => {
      const cls = j.label.toLowerCase().includes('0') ? 'badge-warn' : 'badge-info';
      badgeParts.push(`<span class="badge ${cls}">${esc(j.label)}: ${j.count}</span>`);
    });
    data.byGender.forEach((g) => badgeParts.push(`<span class="badge badge-info">${esc(g.label)}: ${g.count}</span>`));
    data.byHasil.forEach((h) => {
      const cls = h.label.toLowerCase().includes('tidak') ? 'badge-ok' : 'badge-danger';
      badgeParts.push(`<span class="badge ${cls}">${esc(h.label)}: ${h.count}</span>`);
    });
    document.getElementById('chart-badges').innerHTML = badgeParts.join('');

    // Recent table
    state.skhpnList = data.recentSkhpn;
    document.getElementById('recent-skhpn-body').innerHTML = data.recentSkhpn.map((r) => `
      <tr>
        <td class="mono" style="font-size:12px;">${esc(r.nomor_skhpn || r.nomor_registrasi || '-')}</td>
        <td>${formatDateID(r.tanggal_registrasi)}</td>
        <td>
          <div class="cell-main">${esc(r.nama)}</div>
          <div class="cell-sub">${renderJenisBadge(r.jenis_pemohon)}</div>
        </td>
        <td>
          <div>${esc(r.kategori_pekerjaan || '-')}</div>
          <div class="cell-sub">${esc(r.keperluan || '')}</div>
        </td>
        <td>${renderHasilBadge(r.terindikasi)}</td>
        <td class="actions-cell">
          <button class="btn btn-outline btn-sm" onclick="printSkhpnForm(${r.id})">Form Reg</button>
          <button class="btn btn-accent btn-sm" onclick="printSkhpnCert(${r.id})">Print SKHPN</button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    toast(err.message);
  }
}

function renderHasilBadge(val) {
  const s = String(val || 'Tidak Terindikasi');
  if (s.toLowerCase().includes('tidak')) return `<span class="badge badge-ok">✓ ${esc(s)}</span>`;
  return `<span class="badge badge-danger">! ${esc(s)}</span>`;
}

function renderJenisBadge(val) {
  const s = String(val || 'Regular');
  if (s.toLowerCase().includes('0')) return `<span class="badge badge-warn">0 Rupiah</span>`;
  return `<span class="badge badge-info">Regular</span>`;
}

function renderStatusProsesBadge(val) {
  const s = String(val || 'Selesai');
  if (s.toLowerCase() === 'registrasi') return `<span class="badge badge-warn">Registrasi</span>`;
  return `<span class="badge badge-ok">Selesai</span>`;
}

// ================= SKHPN MODULE =================
async function loadSkhpn() {
  const q = document.getElementById('skhpn-search').value;
  const bulan = document.getElementById('skhpn-filter-bulan').value;
  const jenis = document.getElementById('skhpn-filter-jenis').value;
  const kategori = document.getElementById('skhpn-filter-kategori').value;
  const status = document.getElementById('skhpn-filter-status')?.value || '';
  const params = new URLSearchParams({ q, bulan, jenis, kategori, status });
  const rows = await api(`/api/skhpn?${params.toString()}`);
  state.skhpnList = rows;

  const tbody = document.getElementById('skhpn-table-body');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">Belum ada data SKHPN sesuai filter.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map((r, i) => `
    <tr>
      <td class="mono">${r.no_urut || (rows.length - i)}</td>
      <td>
        <div class="cell-main mono" style="font-size:12px;">${esc(r.nomor_skhpn || '(Belum Terbit — Registrasi)')}</div>
        <div class="cell-sub">${formatDateID(r.tanggal_registrasi)} • Reg: ${esc(r.nomor_registrasi || '-')}</div>
      </td>
      <td>
        <div class="cell-main">${esc(r.nama)}</div>
        <div class="cell-sub mono">${esc(r.nik || '-')} • ${esc(r.jenis_kelamin || '-')} (${esc(umurTampil(r))})</div>
      </td>
      <td>
        <div>${renderJenisBadge(r.jenis_pemohon)}</div>
        <div style="margin-top:4px;">${renderStatusProsesBadge(r.status_proses)}</div>
      </td>
      <td>
        <div><span class="badge badge-info">${esc(r.kategori_pekerjaan || '-')}</span></div>
        <div class="cell-sub">${esc(r.keperluan || '-')}</div>
      </td>
      <td>${renderHasilBadge(r.terindikasi)}</td>
      <td class="actions-cell">
        <button class="btn btn-outline btn-sm" onclick="openArsipModal(${r.id}, '${esc(r.nama).replace(/'/g, "\\'")}')" title="Arsip Dokumen Pendukung">Arsip${r.arsip_count ? ` (${r.arsip_count})` : ''}</button>
        <button class="btn btn-outline btn-sm" onclick="printSkhpnForm(${r.id})" title="Cetak Formulir Pemeriksaan SKHPN">Form</button>
        <button class="btn btn-accent btn-sm" onclick="printSkhpnCert(${r.id})" title="Cetak Lembar Hasil SKHPN">Print</button>
        <button class="btn btn-outline btn-sm" onclick="editSkhpn(${r.id})">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="deleteSkhpn(${r.id})">Hapus</button>
      </td>
    </tr>
  `).join('');
}

async function openNewSkhpnModal() {
  const form = document.getElementById('form-skhpn');
  form.reset();
  form.elements.id.value = '';
  const tgl = todayISO();
  form.elements.tanggal_registrasi.value = tgl;
  form.elements.tanggal_terbit.value = tgl;
  const activeJenis = document.getElementById('skhpn-filter-jenis')?.value;
  if (activeJenis) form.elements.jenis_pemohon.value = activeJenis;
  document.getElementById('modal-skhpn-title').textContent = 'Input Data SKHPN Baru';
  document.getElementById('skhpn-potong-stok-wrap').style.display = 'flex';
  openModal('modal-skhpn');

  try {
    const next = await api(`/api/skhpn/next-number?tanggal=${tgl}`);
    form.elements.nomor_skhpn.value = next.nomor_skhpn;
    form.elements.nomor_registrasi.value = next.nomor_registrasi;
  } catch (_) {}
}

window.editSkhpn = async (id) => {
  const r = await api(`/api/skhpn/${id}`);
  const form = document.getElementById('form-skhpn');
  form.reset();
  for (const [k, v] of Object.entries(r)) {
    if (form.elements[k]) form.elements[k].value = v ?? '';
  }
  document.getElementById('modal-skhpn-title').textContent = `Edit SKHPN — ${r.nama}`;
  document.getElementById('skhpn-potong-stok-wrap').style.display = 'none';
  openModal('modal-skhpn');
};

window.deleteSkhpn = async (id) => {
  if (!confirm('Hapus data SKHPN ini?')) return;
  await api(`/api/skhpn/${id}`, { method: 'DELETE' });
  toast('Data SKHPN dihapus');
  loadSkhpn();
  loadDashboard();
};

document.getElementById('btn-add-skhpn').addEventListener('click', openNewSkhpnModal);


// ================= TOMBOL UPDATE =================
document.getElementById('btn-update').addEventListener('click', async () => {
        let updateAvailable = true;
      try {
        const checkRes = await fetch('/api/update/check');
        if (checkRes.ok) { const check = await checkRes.json(); updateAvailable = check.available !== false; }
      } catch {}
      if (!updateAvailable) { toast('Versi sudah Terbaru'); return; }
      if (!confirm('Versi terbaru tersedia. Update, data lokal aman tidak terhapus.')) return;
  const btn = document.getElementById('btn-update');
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = 'Mengupdate...';
  try {
    const res = await fetch('/api/update', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.message || 'Update gagal.');
    toast(data.message);
    if (data.restarting) {
      btn.textContent = 'Memuat ulang...';
      // Tunggu server hidup lagi, lalu muat ulang halaman.
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        try {
          const ping = await fetch('/api/settings', { cache: 'no-store' });
          if (ping.ok) break;
        } catch { /* server masih restart */ }
      }
      location.reload();
    } else {
      btn.disabled = false;
      btn.innerHTML = label;
    }
  } catch (err) {
    toast(err.message || 'Update gagal. Periksa koneksi internet lalu coba lagi.');
    btn.disabled = false;
    btn.innerHTML = label;
  }
});

document.querySelectorAll('form').forEach((form) => {
  if (!form.elements.tempat_tanggal_lahir || !form.elements.umur) return;
  form.elements.tempat_tanggal_lahir.addEventListener('input', (e) => {
    const hitung = calcAgeFromTTL(e.target.value);
    if (hitung) form.elements.umur.value = hitung;
  });
});

document.getElementById('form-skhpn').elements.terindikasi.addEventListener('change', (e) => {
  const form = document.getElementById('form-skhpn');
  form.elements.skrining_dast10.value = e.target.value === 'Terindikasi'
    ? 'Ditemukan Indikasi Masalah'
    : 'Tidak Ditemukan Indikasi Masalah';
});

document.getElementById('form-skhpn').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  payload.potong_stok_alat = e.target.elements.potong_stok_alat.checked;
  const id = payload.id;
  delete payload.id;

  try {
    if (id) {
      await api(`/api/skhpn/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Data SKHPN berhasil diperbarui');
    } else {
      await api('/api/skhpn', { method: 'POST', body: JSON.stringify(payload) });
      toast('Data SKHPN berhasil disimpan!');
    }
    closeModal('modal-skhpn');
    loadDashboard();
    if (state.currentView === 'skhpn') loadSkhpn();
  } catch (err) {
    toast(err.message);
  }
});

document.querySelectorAll('[data-skhpn-jenis]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-skhpn-jenis]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('skhpn-filter-jenis').value = btn.dataset.skhpnJenis;
    loadSkhpn();
  });
});

['skhpn-search', 'skhpn-filter-bulan', 'skhpn-filter-jenis', 'skhpn-filter-kategori', 'skhpn-filter-status'].forEach((id) => {
  document.getElementById(id).addEventListener('input', loadSkhpn);
  document.getElementById(id).addEventListener('change', loadSkhpn);
});

document.getElementById('btn-export-skhpn-filtered').addEventListener('click', () => {
  const bulan = document.getElementById('skhpn-filter-bulan').value;
  const jenis = document.getElementById('skhpn-filter-jenis').value;
  const params = new URLSearchParams();
  if (bulan) params.set('bulan', bulan);
  else params.set('periode', 'tahunan');
  if (jenis) params.set('jenis', jenis);
  window.location.href = `/api/export/skhpn?${params.toString()}`;
});

document.getElementById('btn-export-skhpn-pdf-filtered').addEventListener('click', () => {
  const bulan = document.getElementById('skhpn-filter-bulan').value;
  const jenis = document.getElementById('skhpn-filter-jenis').value;
  const params = new URLSearchParams();
  if (bulan) params.set('bulan', bulan);
  else params.set('periode', 'tahunan');
  if (jenis) params.set('jenis', jenis);
  window.location.href = `/api/export/skhpn/pdf?${params.toString()}`;
});

// ================= SURAT SEHAT =================
async function loadSehat() {
  const q = document.getElementById('sehat-search').value;
  const rows = await api(`/api/surat-sehat?q=${encodeURIComponent(q)}`);
  state.sehatList = rows;
  const tbody = document.getElementById('sehat-table-body');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted);">Belum ada data surat sehat.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((r, i) => `
    <tr>
      <td class="mono">${r.no_urut || (rows.length - i)}</td>
      <td>
        <div class="cell-main mono" style="font-size:12px;">${esc(r.nomor_surat || '-')}</div>
        <div class="cell-sub">${formatDateID(r.tanggal)}</div>
      </td>
      <td>
        <div class="cell-main">${esc(r.nama)}</div>
        <div class="cell-sub">${esc(r.tempat_tanggal_lahir || '-')} (${esc(umurTampil(r))})</div>
      </td>
      <td class="mono" style="font-size:12px;">
        BB:${esc(r.bb || '-')} TB:${esc(r.tb || '-')} TD:${esc(r.td || '-')}<br/>
        N:${esc(r.nadi || '-')} R:${esc(r.respirasi || '-')} S:${esc(r.suhu || '-')}°C
      </td>
      <td>${esc(r.keperluan || '-')}</td>
      <td class="actions-cell">
        <button class="btn btn-accent btn-sm" onclick="printSuratSehat(${r.id})">Lihat Sehat</button>
        <button class="btn btn-outline btn-sm" onclick="cloneSehat(${r.id})" title="Buat surat baru dengan identitas pasien ini">Clone</button>
        <button class="btn btn-outline btn-sm" onclick="editSehat(${r.id})">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="deleteSehat(${r.id})">Hapus</button>
      </td>
    </tr>
  `).join('');
}

document.getElementById('sehat-search').addEventListener('input', loadSehat);

document.getElementById('btn-add-sehat').addEventListener('click', async () => {
  const form = document.getElementById('form-sehat');
  form.reset();
  form.elements.id.value = '';
  const tgl = todayISO();
  form.elements.tanggal.value = tgl;
  document.getElementById('modal-sehat-title').textContent = 'Input Surat Keterangan Sehat';
  openModal('modal-sehat');
  try {
    const next = await api(`/api/surat-sehat/next-number?tanggal=${tgl}`);
    form.elements.nomor_surat.value = next.nomor_surat;
  } catch (_) {}
});

window.cloneSehat = async (id) => {
  const r = state.sehatList.find((x) => x.id === id);
  if (!r) return;
  const form = document.getElementById('form-sehat');
  form.reset();
  form.elements.id.value = '';
  const tgl = todayISO();
  form.elements.tanggal.value = tgl;
  form.elements.nama.value = r.nama || '';
  form.elements.tempat_tanggal_lahir.value = r.tempat_tanggal_lahir || '';
  form.elements.umur.value = r.umur || '';
  form.elements.alamat.value = r.alamat || '';
  form.elements.pekerjaan.value = r.pekerjaan || '';
  form.elements.status_sehat.value = 'SEHAT';
  document.getElementById('modal-sehat-title').textContent = `Clone Surat Sehat — ${r.nama}`;
  openModal('modal-sehat');
  try {
    const next = await api(`/api/surat-sehat/next-number?tanggal=${tgl}`);
    form.elements.nomor_surat.value = next.nomor_surat;
  } catch (_) {}
  toast('Identitas pasien disalin! Tinggal isi tanda vital & keperluan hari ini.');
};

window.editSehat = (id) => {
  const r = state.sehatList.find((x) => x.id === id);
  if (!r) return;
  const form = document.getElementById('form-sehat');
  form.reset();
  for (const [k, v] of Object.entries(r)) {
    if (form.elements[k]) form.elements[k].value = v ?? '';
  }
  document.getElementById('modal-sehat-title').textContent = `Edit Surat Sehat — ${r.nama}`;
  openModal('modal-sehat');
};

window.deleteSehat = async (id) => {
  if (!confirm('Hapus data surat sehat ini?')) return;
  await api(`/api/surat-sehat/${id}`, { method: 'DELETE' });
  toast('Data surat sehat dihapus');
  loadSehat();
  loadDashboard();
};

document.getElementById('form-sehat').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const id = payload.id;
  delete payload.id;
  try {
    if (id) {
      await api(`/api/surat-sehat/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Surat Sehat diperbarui');
    } else {
      await api('/api/surat-sehat', { method: 'POST', body: JSON.stringify(payload) });
      toast('Surat Sehat disimpan');
    }
    closeModal('modal-sehat');
    loadSehat();
    loadDashboard();
  } catch (err) {
    toast(err.message);
  }
});

// ================= SURAT BUTA WARNA (TERPISAH) =================
async function loadBw() {
  const q = document.getElementById('bw-search').value;
  const rows = await api(`/api/surat-buta-warna?q=${encodeURIComponent(q)}`);
  state.bwList = rows;
  const tbody = document.getElementById('bw-table-body');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted);">Belum ada data surat buta warna. Klik "+ Input Surat Buta Warna" untuk menambah.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((r, i) => `
    <tr>
      <td class="mono">${r.no_urut || (rows.length - i)}</td>
      <td>
        <div class="cell-main mono" style="font-size:12px;">${esc(r.nomor_surat || '-')}</div>
        <div class="cell-sub">${formatDateID(r.tanggal)}</div>
      </td>
      <td>
        <div class="cell-main">${esc(r.nama)}</div>
        <div class="cell-sub">${esc(r.tempat_tanggal_lahir || '-')} (${esc(umurTampil(r))})</div>
      </td>
      <td>
        <div>${esc(r.pekerjaan || '-')}</div>
        <div class="cell-sub">${esc(r.keperluan || '-')}</div>
      </td>
      <td><span class="badge ${String(r.status_buta_warna || '').includes('TIDAK') ? 'badge-ok' : 'badge-warn'}">${esc(r.status_buta_warna || 'TIDAK BUTA WARNA')}</span></td>
      <td class="actions-cell">
        <button class="btn btn-primary btn-sm" onclick="printButaWarna(${r.id})">Lihat BW</button>
        <button class="btn btn-outline btn-sm" onclick="cloneBw(${r.id})" title="Buat surat baru dengan identitas pasien ini">Clone</button>
        <button class="btn btn-outline btn-sm" onclick="editBw(${r.id})">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="deleteBw(${r.id})">Hapus</button>
      </td>
    </tr>
  `).join('');
}

document.getElementById('bw-search').addEventListener('input', loadBw);

document.getElementById('btn-add-bw').addEventListener('click', async () => {
  const form = document.getElementById('form-bw');
  form.reset();
  form.elements.id.value = '';
  const tgl = todayISO();
  form.elements.tanggal.value = tgl;
  document.getElementById('modal-bw-title').textContent = 'Input Surat Keterangan Buta Warna';
  openModal('modal-bw');
  try {
    const next = await api(`/api/surat-buta-warna/next-number?tanggal=${tgl}`);
    form.elements.nomor_surat.value = next.nomor_surat;
  } catch (_) {}
});

window.cloneBw = async (id) => {
  const r = state.bwList.find((x) => x.id === id);
  if (!r) return;
  const form = document.getElementById('form-bw');
  form.reset();
  form.elements.id.value = '';
  const tgl = todayISO();
  form.elements.tanggal.value = tgl;
  form.elements.nama.value = r.nama || '';
  form.elements.tempat_tanggal_lahir.value = r.tempat_tanggal_lahir || '';
  form.elements.umur.value = r.umur || '';
  form.elements.alamat.value = r.alamat || '';
  form.elements.pekerjaan.value = r.pekerjaan || '';
  form.elements.status_buta_warna.value = r.status_buta_warna || 'TIDAK BUTA WARNA';
  document.getElementById('modal-bw-title').textContent = `Clone Surat Buta Warna — ${r.nama}`;
  openModal('modal-bw');
  try {
    const next = await api(`/api/surat-buta-warna/next-number?tanggal=${tgl}`);
    form.elements.nomor_surat.value = next.nomor_surat;
  } catch (_) {}
  toast('Identitas pasien disalin! Tinggal isi keperluan & simpan.');
};

window.editBw = (id) => {
  const r = state.bwList.find((x) => x.id === id);
  if (!r) return;
  const form = document.getElementById('form-bw');
  form.reset();
  for (const [k, v] of Object.entries(r)) {
    if (form.elements[k]) form.elements[k].value = v ?? '';
  }
  document.getElementById('modal-bw-title').textContent = `Edit Surat Buta Warna — ${r.nama}`;
  openModal('modal-bw');
};

window.deleteBw = async (id) => {
  if (!confirm('Hapus data surat buta warna ini?')) return;
  await api(`/api/surat-buta-warna/${id}`, { method: 'DELETE' });
  toast('Data surat buta warna dihapus');
  loadBw();
  loadDashboard();
};

document.getElementById('form-bw').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const id = payload.id;
  delete payload.id;
  try {
    if (id) {
      await api(`/api/surat-buta-warna/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Surat Buta Warna diperbarui');
    } else {
      await api('/api/surat-buta-warna', { method: 'POST', body: JSON.stringify(payload) });
      toast('Surat Buta Warna disimpan');
    }
    closeModal('modal-bw');
    loadBw();
    loadDashboard();
  } catch (err) {
    toast(err.message);
  }
});

// ================= SURAT SAKIT =================
async function loadSakit() {
  const q = document.getElementById('sakit-search').value;
  const rows = await api(`/api/surat-sakit?q=${encodeURIComponent(q)}`);
  state.sakitList = rows;
  const tbody = document.getElementById('sakit-table-body');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted);">Belum ada data surat sakit.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((r, i) => `
    <tr>
      <td class="mono">${r.no_urut || (rows.length - i)}</td>
      <td class="mono" style="font-size:12px;">${esc(r.nomor_surat || '-')}</td>
      <td>
        <div class="cell-main">${esc(r.nama)}</div>
        <div class="cell-sub">${esc(r.pekerjaan || '-')} • ${esc(umurTampil(r))}${r.diagnosa ? ` • Dx: <b>${esc(r.diagnosa)}</b>` : ''}</div>
      </td>
      <td>${formatDateID(r.tanggal_mulai)} s/d ${formatDateID(r.tanggal_sampai)}</td>
      <td><span class="badge badge-warn">${r.lama_hari} (${esc(r.terbilang)}) Hari</span></td>
      <td class="actions-cell">
        <button class="btn btn-accent btn-sm" onclick="printSuratSakit(${r.id})">Lihat Sakit</button>
        <button class="btn btn-outline btn-sm" onclick="cloneSakit(${r.id})" title="Buat surat sakit baru dengan identitas pasien ini">Clone</button>
        <button class="btn btn-outline btn-sm" onclick="editSakit(${r.id})">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="deleteSakit(${r.id})">Hapus</button>
      </td>
    </tr>
  `).join('');
}

document.getElementById('sakit-search').addEventListener('input', loadSakit);

function updateSakitDays() {
  const f = document.getElementById('form-sakit');
  const d1 = f.elements.tanggal_mulai.value;
  const d2 = f.elements.tanggal_sampai.value;
  if (d1 && d2) {
    const diff = Math.round((new Date(d2) - new Date(d1)) / 86400000) + 1;
    const days = Math.max(1, diff);
    f.elements.lama_hari.value = days;
    f.elements.terbilang.value = terbilang(days);
  }
}

document.getElementById('form-sakit').elements.tanggal_mulai.addEventListener('change', updateSakitDays);
document.getElementById('form-sakit').elements.tanggal_sampai.addEventListener('change', updateSakitDays);
document.getElementById('form-sakit').elements.lama_hari.addEventListener('input', (e) => {
  document.getElementById('form-sakit').elements.terbilang.value = terbilang(e.target.value);
});

document.getElementById('btn-add-sakit').addEventListener('click', async () => {
  const form = document.getElementById('form-sakit');
  form.reset();
  form.elements.id.value = '';
  const tgl = todayISO();
  form.elements.tanggal_mulai.value = tgl;
  form.elements.tanggal_sampai.value = tgl;
  form.elements.lama_hari.value = 1;
  form.elements.terbilang.value = 'Satu';
  document.getElementById('modal-sakit-title').textContent = 'Input Surat Keterangan Sakit';
  openModal('modal-sakit');
  try {
    const next = await api(`/api/surat-sakit/next-number?tanggal=${tgl}`);
    form.elements.nomor_surat.value = next.nomor_surat;
  } catch (_) {}
});

window.cloneSakit = async (id) => {
  const r = state.sakitList.find((x) => x.id === id);
  if (!r) return;
  const form = document.getElementById('form-sakit');
  form.reset();
  form.elements.id.value = '';
  const tgl = todayISO();
  form.elements.nama.value = r.nama || '';
  form.elements.tempat_tanggal_lahir.value = r.tempat_tanggal_lahir || '';
  form.elements.umur.value = r.umur || '';
  form.elements.alamat.value = r.alamat || '';
  form.elements.pekerjaan.value = r.pekerjaan || '';
  form.elements.tanggal_mulai.value = tgl;
  form.elements.tanggal_sampai.value = tgl;
  form.elements.lama_hari.value = 1;
  form.elements.terbilang.value = 'Satu';
  document.getElementById('modal-sakit-title').textContent = `Clone Surat Sakit — ${r.nama}`;
  openModal('modal-sakit');
  try {
    const next = await api(`/api/surat-sakit/next-number?tanggal=${tgl}`);
    form.elements.nomor_surat.value = next.nomor_surat;
  } catch (_) {}
  toast('Identitas pasien disalin! Tinggal isi diagnosa & tanggal istirahat.');
};

window.editSakit = (id) => {
  const r = state.sakitList.find((x) => x.id === id);
  if (!r) return;
  const form = document.getElementById('form-sakit');
  form.reset();
  for (const [k, v] of Object.entries(r)) {
    if (form.elements[k]) form.elements[k].value = v ?? '';
  }
  document.getElementById('modal-sakit-title').textContent = `Edit Surat Sakit — ${r.nama}`;
  openModal('modal-sakit');
};

window.deleteSakit = async (id) => {
  if (!confirm('Hapus data surat sakit ini?')) return;
  await api(`/api/surat-sakit/${id}`, { method: 'DELETE' });
  toast('Data surat sakit dihapus');
  loadSakit();
  loadDashboard();
};

document.getElementById('form-sakit').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const id = payload.id;
  delete payload.id;
  try {
    if (id) {
      await api(`/api/surat-sakit/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Surat Sakit diperbarui');
    } else {
      await api('/api/surat-sakit', { method: 'POST', body: JSON.stringify(payload) });
      toast('Surat Sakit disimpan');
    }
    closeModal('modal-sakit');
    loadSakit();
    loadDashboard();
  } catch (err) {
    toast(err.message);
  }
});

// ================= REKAP ALAT =================
let activeAlatJenis = '';

function buildAlatQueryParams() {
  const params = new URLSearchParams();
  if (activeAlatJenis) params.set('jenis', activeAlatJenis);
  const bulan = document.getElementById('alat-filter-bulan')?.value || '';
  const dari = document.getElementById('alat-filter-dari')?.value || '';
  const sampai = document.getElementById('alat-filter-sampai')?.value || '';
  if (bulan) {
    params.set('bulan', bulan);
  } else {
    if (dari) params.set('dari', dari);
    if (sampai) params.set('sampai', sampai);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

async function loadAlat() {
  const qs = buildAlatQueryParams();
  const data = await api(`/api/rekap-alat${qs}`);
  state.alatList = data.items;
  const label = activeAlatJenis ? `Sisa Stok (${activeAlatJenis})` : 'Total Persediaan';
  document.getElementById('alat-saldo-pill').textContent = `${label}: ${data.saldo_akhir} Alat`;
  document.getElementById('tab-alat-all').textContent = data.saldo_total ?? data.saldo_akhir;
  document.getElementById('tab-alat-regular').textContent = data.saldo_regular ?? 0;
  document.getElementById('tab-alat-0rp').textContent = data.saldo_0_rupiah ?? 0;

  // Render Log Pemakaian per Tanggal
  const daily = data.rekap_harian || [];
  document.getElementById('alat-daily-count').textContent = `${daily.length} Tanggal`;
  const dailyBody = document.getElementById('alat-daily-body');
  if (!daily.length) {
    dailyBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:22px; color:var(--text-muted);">Belum ada log pemakaian pada rentang tanggal ini.</td></tr>';
  } else {
    dailyBody.innerHTML = daily.map((d) => `
      <tr>
        <td class="cell-main">${formatDateID(d.tanggal)}</td>
        <td class="mono">${d.penambahan ? `<span class="badge badge-ok">+${d.penambahan}</span>` : '-'}</td>
        <td class="mono">${d.pemakaian ? `<span class="badge badge-danger">-${d.pemakaian}</span>` : '-'}</td>
        <td class="mono" style="font-size:12px;">
          <span class="badge badge-info">Regular: ${d.pakai_regular}</span>
          <span class="badge badge-warn">0 Rupiah: ${d.pakai_0_rupiah}</span>
        </td>
        <td class="mono" style="font-weight:700;">${d.saldo_akhir}</td>
      </tr>
    `).join('');
  }

  if (!data.items.length) {
    document.getElementById('alat-table-body').innerHTML = '<tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">Belum ada catatan mutasi alat untuk kategori ini.</td></tr>';
    return;
  }

  document.getElementById('alat-table-body').innerHTML = data.items.map((r) => `
    <tr>
      <td>${formatDateID(r.tanggal)}</td>
      <td>${renderJenisBadge(r.jenis_alat || 'Regular')}</td>
      <td class="mono">${r.penambahan ? `<span class="badge badge-ok">+${r.penambahan}</span>` : '-'}</td>
      <td class="mono">${r.pemakaian ? `<span class="badge badge-danger">-${r.pemakaian}</span>` : '-'}</td>
      <td class="mono" style="font-weight:700;">${r.saldo}</td>
      <td>${esc(r.keterangan || '-')}</td>
      <td><button class="btn btn-danger btn-sm" onclick="deleteAlat(${r.id})">Hapus</button></td>
    </tr>
  `).join('');
}

document.querySelectorAll('[data-alat-jenis]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-alat-jenis]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeAlatJenis = btn.dataset.alatJenis;
    loadAlat();
  });
});

document.getElementById('alat-filter-bulan')?.addEventListener('change', () => {
  if (document.getElementById('alat-filter-bulan').value) {
    document.getElementById('alat-filter-dari').value = '';
    document.getElementById('alat-filter-sampai').value = '';
  }
  loadAlat();
});

['alat-filter-dari', 'alat-filter-sampai'].forEach((id) => {
  document.getElementById(id)?.addEventListener('change', () => {
    if (document.getElementById(id).value) {
      document.getElementById('alat-filter-bulan').value = '';
    }
    loadAlat();
  });
});

document.getElementById('btn-alat-reset-tgl')?.addEventListener('click', () => {
  document.getElementById('alat-filter-bulan').value = '';
  document.getElementById('alat-filter-dari').value = '';
  document.getElementById('alat-filter-sampai').value = '';
  loadAlat();
});

document.getElementById('btn-export-alat-filtered').addEventListener('click', () => {
  window.location.href = `/api/export/rekap-alat${buildAlatQueryParams()}`;
});

function exportAlatPdf(paper) {
  const qs = buildAlatQueryParams();
  const sep = qs ? '&' : '?';
  window.location.href = `/api/export/rekap-alat/pdf${qs}${sep}paper=${paper}`;
}
document.getElementById('btn-export-alat-pdf-a4')?.addEventListener('click', () => exportAlatPdf('A4'));
document.getElementById('btn-export-alat-pdf-f4')?.addEventListener('click', () => exportAlatPdf('F4'));

document.getElementById('btn-add-alat').addEventListener('click', () => {
  const f = document.getElementById('form-alat');
  f.reset();
  f.elements.tanggal.value = todayISO();
  if (activeAlatJenis) f.elements.jenis_alat.value = activeAlatJenis;
  openModal('modal-alat');
});

window.deleteAlat = async (id) => {
  if (!confirm('Hapus catatan mutasi alat ini?')) return;
  await api(`/api/rekap-alat/${id}`, { method: 'DELETE' });
  toast('Mutasi alat dihapus');
  loadAlat();
  loadDashboard();
};

document.getElementById('form-alat').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api('/api/rekap-alat', { method: 'POST', body: JSON.stringify(payload) });
    toast('Mutasi stok alat disimpan');
    closeModal('modal-alat');
    loadAlat();
    loadDashboard();
  } catch (err) {
    toast(err.message);
  }
});

// ================= DAFTAR LAYANAN SKHPN =================
function buildLayananQueryParams() {
  const params = new URLSearchParams();
  const bulan = document.getElementById('layanan-filter-bulan')?.value || '';
  const jenis = document.getElementById('layanan-filter-jenis')?.value || '';
  const petugas = document.getElementById('layanan-filter-petugas')?.value || '';
  if (bulan) params.set('bulan', bulan);
  if (jenis) params.set('jenis', jenis);
  if (petugas) params.set('petugas', petugas);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function resetLayananForm() {
  const f = document.getElementById('form-layanan');
  if (!f) return;
  f.reset();
  document.getElementById('layanan-edit-id').value = '';
  document.getElementById('layanan-input-tgl').value = todayISO();
  document.getElementById('layanan-input-jumlah').value = '1';
  document.getElementById('layanan-form-title').textContent = 'Catat Daftar Layanan SKHPN';
  document.getElementById('btn-layanan-submit').textContent = 'Simpan';
  document.getElementById('btn-layanan-cancel').style.display = 'none';
}

async function loadLayanan() {
  const tglInput = document.getElementById('layanan-input-tgl');
  if (tglInput && !tglInput.value) tglInput.value = todayISO();

  const data = await api(`/api/daftar-layanan${buildLayananQueryParams()}`);
  state.layananList = data.items || [];
  const petugasList = data.petugas_list || ['YUDI', 'YAZIR', 'IWAN'];

  const pSelect = document.getElementById('layanan-filter-petugas');
  const currentPetugas = pSelect.value;
  pSelect.innerHTML = '<option value="">Semua Petugas</option>' +
    petugasList.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  pSelect.value = currentPetugas;

  const dl = document.getElementById('petugas-datalist');
  if (dl) {
    dl.innerHTML = petugasList.map((p) => `<option value="${esc(p)}"></option>`).join('');
  }

  document.getElementById('layanan-total-pill').textContent = `Total Layanan: ${data.total_layanan || 0}`;
  document.getElementById('layanan-table-total').textContent = data.total_layanan || 0;

  const tbody = document.getElementById('layanan-table-body');
  if (!state.layananList.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:26px; color:var(--text-muted);">Belum ada catatan Daftar Layanan SKHPN pada periode ini. Klik <strong>Sinkron dari SKHPN</strong> untuk mengambil otomatis dari Database SKHPN.</td></tr>';
    return;
  }

  tbody.innerHTML = state.layananList.map((r, idx) => {
    const val = (r.nama_petugas || '').trim().toUpperCase();
    const isEmpty = !val;
    const opts = Array.from(new Set([...petugasList, ...(val ? [val] : [])]));
    const selectStyle = isEmpty
      ? 'min-width:155px; border-color:#f59e0b; background:#fffbeb; color:#92400e; font-weight:600;'
      : 'min-width:155px; font-weight:600;';
    return `
      <tr>
        <td style="text-align:center;" class="mono">${idx + 1}</td>
        <td class="cell-main">${formatDateID(r.tanggal)}</td>
        <td>
          <select class="select" style="${selectStyle}" onchange="quickSetPetugas(${r.id}, this, '${esc(r.tanggal)}')">
            <option value="" ${isEmpty ? 'selected' : ''}>-- Pilih Petugas --</option>
            ${opts.map((p) => `<option value="${esc(p)}" ${p === val ? 'selected' : ''}>${esc(p)}</option>`).join('')}
            <option value="__NEW__">+ Tambah Petugas Baru...</option>
          </select>
        </td>
        <td style="text-align:center; font-weight:700;" class="mono">${r.jumlah_layanan}</td>
        <td>${renderJenisBadge(r.jenis_layanan || 'Regular')}</td>
        <td>${esc(r.keterangan || '-')}</td>
        <td>
          <div class="btn-group">
            <button class="btn btn-outline btn-sm" onclick="editLayanan(${r.id})">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="deleteLayanan(${r.id})">Hapus</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.quickSetPetugas = async (id, sel, tanggal) => {
  let chosen = sel.value;
  if (chosen === '__NEW__') {
    const input = prompt('Masukkan Nama Petugas Tes Urine baru:');
    if (!input || !input.trim()) {
      loadLayanan();
      return;
    }
    chosen = input.trim().toUpperCase();
  }
  try {
    await api(`/api/daftar-layanan/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ nama_petugas: chosen }),
    });
    toast(chosen ? `Petugas ${formatDateID(tanggal)} diset ke ${chosen}` : `Petugas ${formatDateID(tanggal)} dikosongkan`);
    loadLayanan();
  } catch (err) {
    toast(err.message);
    loadLayanan();
  }
};

window.editLayanan = (id) => {
  const item = state.layananList.find((x) => x.id === id);
  if (!item) return;
  document.getElementById('layanan-edit-id').value = item.id;
  document.getElementById('layanan-input-tgl').value = item.tanggal || todayISO();
  document.getElementById('layanan-input-petugas').value = item.nama_petugas || '';
  document.getElementById('layanan-input-jumlah').value = item.jumlah_layanan || 1;
  document.getElementById('layanan-input-jenis').value = item.jenis_layanan || 'Regular';
  document.getElementById('layanan-input-ket').value = item.keterangan || '';
  document.getElementById('layanan-form-title').textContent = 'Edit Catatan Layanan SKHPN';
  document.getElementById('btn-layanan-submit').textContent = 'Update';
  document.getElementById('btn-layanan-cancel').style.display = 'inline-flex';
  document.getElementById('layanan-input-petugas').focus();
};

window.deleteLayanan = async (id) => {
  if (!confirm('Hapus catatan daftar layanan ini?')) return;
  await api(`/api/daftar-layanan/${id}`, { method: 'DELETE' });
  toast('Catatan layanan dihapus');
  loadLayanan();
};

document.getElementById('btn-layanan-cancel')?.addEventListener('click', resetLayananForm);

document.getElementById('form-layanan')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const editId = payload.id;
  delete payload.id;
  try {
    if (editId) {
      await api(`/api/daftar-layanan/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Daftar layanan diperbarui');
    } else {
      await api('/api/daftar-layanan', { method: 'POST', body: JSON.stringify(payload) });
      toast('Daftar layanan ditambahkan');
    }
    resetLayananForm();
    loadLayanan();
  } catch (err) {
    toast(err.message);
  }
});

['layanan-filter-bulan', 'layanan-filter-jenis', 'layanan-filter-petugas'].forEach((id) => {
  document.getElementById(id)?.addEventListener('change', loadLayanan);
});

document.getElementById('btn-layanan-reset')?.addEventListener('click', () => {
  document.getElementById('layanan-filter-bulan').value = '';
  document.getElementById('layanan-filter-jenis').value = '';
  document.getElementById('layanan-filter-petugas').value = '';
  loadLayanan();
});

document.getElementById('btn-layanan-sync')?.addEventListener('click', async () => {
  const bulan = document.getElementById('layanan-filter-bulan').value || '';
  const jenis = document.getElementById('layanan-filter-jenis').value || '';
  try {
    const res = await api('/api/daftar-layanan/sync-skhpn', {
      method: 'POST',
      body: JSON.stringify({ bulan, jenis }),
    });
    const parts = [];
    if (res.inserted) parts.push(`${res.inserted} tanggal baru`);
    if (res.updated) parts.push(`${res.updated} jumlah diperbarui`);
    const info = parts.length ? parts.join(', ') : 'semua tanggal sudah sinkron';
    toast(`Sinkron SKHPN selesai (${info}). Silakan pilih petugas di tabel.`);
    loadLayanan();
  } catch (err) {
    toast(err.message);
  }
});

function exportLayananPdf(paper) {
  const qs = buildLayananQueryParams();
  const sep = qs ? '&' : '?';
  window.location.href = `/api/export/daftar-layanan/pdf${qs}${sep}paper=${paper}`;
}
document.getElementById('btn-export-layanan-pdf-a4')?.addEventListener('click', () => exportLayananPdf('A4'));
document.getElementById('btn-export-layanan-pdf-f4')?.addEventListener('click', () => exportLayananPdf('F4'));

document.getElementById('btn-export-layanan-excel')?.addEventListener('click', () => {
  window.location.href = `/api/export/daftar-layanan${buildLayananQueryParams()}`;
});

// ================= DATA MASTER PENANDATANGAN =================
function resetMasterForm() {
  const f = document.getElementById('form-master');
  if (!f) return;
  f.reset();
  document.getElementById('master-edit-id').value = '';
  document.getElementById('master-input-aktif').checked = true;
  document.getElementById('master-form-title').textContent = 'Tambah / Edit Data Master Penandatangan';
  document.getElementById('btn-master-submit').textContent = 'Simpan';
  document.getElementById('btn-master-cancel').style.display = 'none';
}

async function loadMaster() {
  const rows = await api('/api/master-penandatangan');
  state.masterList = (rows || []).filter((r) => r.peran !== 'Admin');
  await loadSettings();

  const activeDokter = state.masterList.find((r) => r.aktif);
  document.getElementById('master-active-dokter-nama').textContent = activeDokter?.nama || state.settings.dokter_nama || '-';
  document.getElementById('master-active-dokter-jabatan').textContent = activeDokter?.jabatan || state.settings.dokter_jabatan || 'Dokter Pemeriksa';
  document.getElementById('master-active-dokter-sipp').textContent = activeDokter?.no_sipp || state.settings.dokter_sip || '(Belum diisi)';

  const tbody = document.getElementById('master-table-body');
  if (!state.masterList.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">Belum ada data master dokter penandatangan.</td></tr>';
    return;
  }

  tbody.innerHTML = state.masterList.map((r) => {
    const statusBadge = r.aktif
      ? '<span class="badge badge-ok">Aktif</span>'
      : '<span class="badge" style="background:var(--bg-subtle); color:var(--text-muted);">Cadangan</span>';
    return `
      <tr>
        <td class="cell-main">${esc(r.nama)}</td>
        <td>${esc(r.jabatan || 'Dokter Pemeriksa')}</td>
        <td class="mono" style="font-size:12px;">${esc(r.no_sipp || '-')}</td>
        <td>${statusBadge}</td>
        <td>
          <div class="btn-group">
            ${r.aktif ? '' : `<button class="btn btn-primary btn-sm" onclick="setActiveMaster(${r.id})">Jadikan Aktif</button>`}
            <button class="btn btn-outline btn-sm" onclick="editMaster(${r.id})">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="deleteMaster(${r.id})">Hapus</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.editMaster = (id) => {
  const item = state.masterList.find((x) => x.id === id);
  if (!item) return;
  document.getElementById('master-edit-id').value = item.id;
  document.getElementById('master-input-peran').value = item.peran || 'Dokter';
  document.getElementById('master-input-nama').value = item.nama || '';
  document.getElementById('master-input-jabatan').value = item.jabatan || '';
  document.getElementById('master-input-sipp').value = item.no_sipp || '';
  document.getElementById('master-input-aktif').checked = !!item.aktif;
  document.getElementById('master-form-title').textContent = `Edit ${item.peran}: ${item.nama}`;
  document.getElementById('btn-master-submit').textContent = 'Update';
  document.getElementById('btn-master-cancel').style.display = 'inline-flex';
  document.getElementById('master-input-nama').focus();
};

window.setActiveMaster = async (id) => {
  await api(`/api/master-penandatangan/${id}/aktif`, { method: 'POST' });
  toast('Penandatangan aktif diperbarui untuk semua PDF & Surat');
  loadMaster();
};

window.deleteMaster = async (id) => {
  if (!confirm('Hapus data penandatangan ini dari Data Master?')) return;
  await api(`/api/master-penandatangan/${id}`, { method: 'DELETE' });
  toast('Data penandatangan dihapus');
  loadMaster();
};

document.getElementById('btn-master-cancel')?.addEventListener('click', resetMasterForm);

document.getElementById('form-master')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const editId = document.getElementById('master-edit-id').value;
  const payload = {
    peran: document.getElementById('master-input-peran').value,
    nama: document.getElementById('master-input-nama').value,
    jabatan: document.getElementById('master-input-jabatan').value,
    no_sipp: document.getElementById('master-input-sipp').value,
    aktif: document.getElementById('master-input-aktif').checked ? 1 : 0,
  };
  try {
    if (editId) {
      await api(`/api/master-penandatangan/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Data penandatangan diperbarui');
    } else {
      await api('/api/master-penandatangan', { method: 'POST', body: JSON.stringify(payload) });
      toast('Data penandatangan ditambahkan');
    }
    resetMasterForm();
    loadMaster();
  } catch (err) {
    toast(err.message);
  }
});

// ================= PEMERIKSAAN LAB =================
async function loadLab() {
  const q = document.getElementById('lab-search').value;
  const rows = await api(`/api/pemeriksaan?q=${encodeURIComponent(q)}`);
  state.labList = rows;
  document.getElementById('lab-table-body').innerHTML = rows.map((r) => `
    <tr>
      <td>${formatDateID(r.tanggal)}</td>
      <td class="cell-main">${esc(r.nama)}</td>
      <td class="mono">${esc(r.gds || '-')}</td>
      <td class="mono">${esc(r.kolesterol || '-')}</td>
      <td class="mono">${esc(r.asam_urat || '-')}</td>
      <td>${esc(r.keterangan || '-')}</td>
      <td><button class="btn btn-danger btn-sm" onclick="deleteLab(${r.id})">Hapus</button></td>
    </tr>
  `).join('');
}

document.getElementById('lab-search').addEventListener('input', loadLab);

document.getElementById('btn-add-lab').addEventListener('click', () => {
  const f = document.getElementById('form-lab');
  f.reset();
  f.elements.tanggal.value = todayISO();
  openModal('modal-lab');
});

window.deleteLab = async (id) => {
  if (!confirm('Hapus data pemeriksaan lab ini?')) return;
  await api(`/api/pemeriksaan/${id}`, { method: 'DELETE' });
  toast('Data pemeriksaan dihapus');
  loadLab();
  loadDashboard();
};

document.getElementById('form-lab').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api('/api/pemeriksaan', { method: 'POST', body: JSON.stringify(payload) });
    toast('Pemeriksaan lab disimpan');
    closeModal('modal-lab');
    loadLab();
    loadDashboard();
  } catch (err) {
    toast(err.message);
  }
});

// ================= LAPORAN & SETTINGS =================
async function loadSettings() {
  const s = await api('/api/settings');
  state.settings = s;
  const form = document.getElementById('form-settings');
  for (const [k, v] of Object.entries(s)) {
    if (form.elements[k]) form.elements[k].value = v ?? '';
  }
}

document.getElementById('form-settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  await api('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
  state.settings = payload;
  toast('Pengaturan Kop Surat & Dokter disimpan');
  loadDashboard();
});

document.querySelectorAll('[data-laporan-jenis]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-laporan-jenis]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const val = btn.dataset.laporanJenis;
    document.getElementById('export-jenis-select').value = val;
    const modeLabel = val ? `Laporan ${val}` : 'Semua Jenis (Gabungan)';
    document.getElementById('laporan-mode-hint').innerHTML = `Mode aktif: <b>${modeLabel}</b> • Kolom: <b>Tanggal, No. SKHPN, Nama, Kategori Keperluan</b>.`;
  });
});

window.downloadLaporan = (periode, format) => {
  const tahun = (document.getElementById('export-tahun-input')?.value || '').trim();
  const jenis = (document.getElementById('export-jenis-select')?.value || '').trim();
  const params = new URLSearchParams({ periode });
  if (tahun) params.set('tahun', tahun);
  if (jenis) params.set('jenis', jenis);
  const endpoint = format === 'pdf' ? '/api/export/skhpn/pdf' : '/api/export/skhpn';
  window.location.href = `${endpoint}?${params.toString()}`;
};

document.getElementById('btn-download-laporan-skhpn').addEventListener('click', () => {
  const bulan = document.getElementById('export-bulan-select').value;
  const tahun = (document.getElementById('export-tahun-input')?.value || '').trim();
  const jenis = (document.getElementById('export-jenis-select')?.value || '').trim();
  const params = new URLSearchParams();
  if (bulan) params.set('bulan', bulan);
  else params.set('periode', 'tahunan');
  if (tahun) params.set('tahun', tahun);
  if (jenis) params.set('jenis', jenis);
  window.location.href = `/api/export/skhpn?${params.toString()}`;
});

document.getElementById('btn-download-laporan-skhpn-pdf').addEventListener('click', () => {
  const bulan = document.getElementById('export-bulan-select').value;
  const tahun = (document.getElementById('export-tahun-input')?.value || '').trim();
  const jenis = (document.getElementById('export-jenis-select')?.value || '').trim();
  const params = new URLSearchParams();
  if (bulan) params.set('bulan', bulan);
  else params.set('periode', 'tahunan');
  if (tahun) params.set('tahun', tahun);
  if (jenis) params.set('jenis', jenis);
  window.location.href = `/api/export/skhpn/pdf?${params.toString()}`;
});

document.getElementById('form-import-excel').addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = document.getElementById('import-file-input').files[0];
  if (!file) return toast('Pilih file Excel terlebih dahulu');
  const fd = new FormData();
  fd.append('file', file);
  fd.append('replace', document.getElementById('import-replace-check').checked);
  try {
    toast('Sedang mengimpor file Excel...');
    const res = await api('/api/import-excel', { method: 'POST', body: fd });
    const s = res.summary;
    toast(`Import sukses! SKHPN: ${s.skhpn}, Sehat: ${s.surat_sehat}, Sakit: ${s.surat_sakit}, Alat: ${s.rekap_alat}`);
    loadDashboard();
  } catch (err) {
    toast(err.message);
  }
});

// ================= PRINT TEMPLATES (A4 / F4 PRESISI) =================
let currentPrintPaper = localStorage.getItem('skhpn_paper') || 'A4';
let currentPdfBaseUrl = '';

function ensurePageStyleEl() {
  let el = document.getElementById('dynamic-print-page-size');
  if (!el) {
    el = document.createElement('style');
    el.id = 'dynamic-print-page-size';
    document.head.appendChild(el);
  }
  return el;
}

window.setPrintPaper = (paper) => {
  currentPrintPaper = paper === 'F4' ? 'F4' : 'A4';
  localStorage.setItem('skhpn_paper', currentPrintPaper);
  document.querySelectorAll('[data-paper-size]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.paperSize === currentPrintPaper);
  });
  const sheet = document.querySelector('#print-content-area .print-paper');
  if (sheet) {
    sheet.classList.toggle('paper-f4', currentPrintPaper === 'F4');
  }
  const pdfBtn = document.getElementById('btn-download-doc-pdf');
  if (pdfBtn && currentPdfBaseUrl) {
    pdfBtn.href = currentPdfBaseUrl + (currentPdfBaseUrl.includes('?') ? '&paper=' : '?paper=') + currentPrintPaper;
  }

  ensurePageStyleEl().textContent = currentPrintPaper === 'F4'
    ? '@media print { @page { size: 215mm 330mm; margin: 10mm; } }'
    : '@media print { @page { size: 210mm 297mm; margin: 10mm; } }';
};

function buildKopSurat() {
  const s = state.settings;
  return `
    <div class="kop-surat">
      <img src="/assets/logo-bnn.png" alt="Logo BNN" />
      <div class="kop-center">
        <div class="kop-kicker">${esc(s.sub_instansi || 'BADAN NARKOTIKA NASIONAL KABUPATEN CIAMIS')}</div>
        <div class="kop-title">${esc(s.nama_instansi || 'KLINIK PRATAMA "BNNK CIAMIS"')}</div>
        <div class="kop-sub">${esc(s.alamat || 'Jalan Mr. Iwa Kusumasumantri Blok. 12 Kertasari Ciamis 46213')}</div>
        <div class="kop-sub">Telepon/Fax : ${esc(s.telepon || '(0265) 771899 / Faximili : (0265) 775093')}${s.whatsapp ? ' / WA : ' + esc(s.whatsapp) : ''}</div>
        <div class="kop-sub">e-mail : ${esc(s.email || 'klinikpratamabnnkciamis@gmail.com')}</div>
      </div>
      <img src="/assets/logo-klinik.png" alt="Logo Klinik Pratama" />
    </div>
  `;
}

function wrapOfficialPaper(innerHtml) {
  const s = state.settings;
  return `
    <div class="print-paper ${currentPrintPaper === 'F4' ? 'paper-f4' : ''}">
      <div class="paper-frame">
        <div class="paper-frame-inner">
          <div class="paper-ribbon"></div>
          ${innerHtml}
          <div class="paper-bottom-footer">
            ${esc(s.nama_instansi || 'Klinik Pratama BNNK Ciamis')} &nbsp;•&nbsp; Dokumen Resmi Pemeriksaan Kesehatan
          </div>
        </div>
      </div>
    </div>
  `;
}

function showPrintModal(title, html, pdfUrl = '') {
  currentPdfBaseUrl = pdfUrl || '';
  document.getElementById('print-modal-title').textContent = title;
  document.getElementById('print-content-area').innerHTML = wrapOfficialPaper(html);
  const pdfBtn = document.getElementById('btn-download-doc-pdf');
  if (pdfBtn) pdfBtn.onclick = null;
  if (pdfBtn) {
    if (pdfUrl) {
      pdfBtn.href = pdfUrl + (pdfUrl.includes('?') ? '&paper=' : '?paper=') + currentPrintPaper;
      pdfBtn.style.display = 'inline-flex';
    } else {
      pdfBtn.style.display = 'none';
    }
  }
  setPrintPaper(currentPrintPaper);
  openModal('modal-print');
}

// 1. Formulir Registrasi SKHPN (matching CETAK REGISTRASI)
function buildFormulirSkhpnV9Html(r, opts = {}) {
  // Formulir SKHPN v9 mengikuti contoh Word: semua dalam tabel bergaris, 1 lembar A4/F4
  const s = state.settings;
  const isL = /^l/i.test(String(r.jenis_kelamin || ''));
  const isP = /^p/i.test(String(r.jenis_kelamin || ''));
  const cb = (on) => (on ? '☑' : '☐');
  const td = 'border:1px solid #334155;padding:4px 7px;vertical-align:top;';
  const tbl = 'width:100%;border-collapse:collapse;table-layout:fixed;';
  const sec = (t) => '<table style="' + tbl + 'margin-top:8px;"><tr><td style="' + td + 'background:#0b2545;color:#fff;font-weight:700;font-family:Inter,sans-serif;font-size:11.5px;letter-spacing:.4px;">' + t + '</td></tr></table>';
  const chk = (label) => '<span style="display:inline-block;margin-right:14px;white-space:nowrap;">☐ ' + label + '</span>';
  const noLine = opts.registrasiAwal
    ? '<div style="text-align:right;margin:4px 0 2px;">No Registrasi _______________________</div>'
    : '<div style="text-align:right;margin:4px 0 2px;">NO. ' + esc(r.no_urut || '________') + ' &nbsp;|&nbsp; NO. REG : ' + esc(r.nomor_registrasi || '-') + '</div>';
  const html = buildKopSurat() +
    '<div style="font-size:12.5px;line-height:1.5;">' + noLine +
    '<div style="text-align:center;font-weight:700;font-size:15px;line-height:1.35;margin:2px 0 4px;">FORMULIR<br/>SURAT KETERANGAN HASIL PEMERIKSAAN NARKOTIKA</div>' +
    sec('I. IDENTITAS DIRI &amp; PERNYATAAN KESEDIAAN') +
    '<table style="' + tbl + '">' +
    '<tr><td style="' + td + 'width:55%;">Nama : <b>' + esc(r.nama || '-') + '</b></td><td style="' + td + '">Jenis Kelamin : ' + cb(isL) + ' Laki-laki &nbsp;&nbsp; ' + cb(isP) + ' Perempuan</td></tr>' +
    '<tr><td style="' + td + '">Tempat, Tanggal Lahir : ' + esc(r.tempat_tanggal_lahir || '-') + '</td><td style="' + td + '">Pekerjaan : ' + esc(r.pekerjaan || '-') + '</td></tr>' +
    '<tr><td style="' + td + '" rowspan="2">Alamat : ' + esc(r.alamat || '-') + '</td><td style="' + td + '">No. Telepon : ' + esc(r.no_ponsel || '-') + '</td></tr>' +
    '<tr><td style="' + td + '">Email : ' + esc(r.email || '-') + '</td></tr>' +
    '<tr><td style="' + td + '" colspan="2">Keperluan : ' + esc(r.keperluan || '-') + '</td></tr></table>' +
    '<table style="' + tbl + '"><tr>' +
    '<td style="' + td + 'width:62%;text-align:justify;">Dengan ini saya menyatakan bersedia diambil urine saya untuk dilakukan pemeriksaan terhadap Zat Psikoaktif (Narkotika, Psikotropika dan Zat Adiktif Lainnya) dan bersedia memberikan keterangan yang diperlukan dengan sebenar-benarnya.</td>' +
    '<td style="' + td + 'text-align:center;"><div>' + esc(s.kota || 'Ciamis') + ', ' + formatDateID(r.tanggal_registrasi) + '</div><div>Yang Menyatakan,</div><div style="height:38px;"></div><div><b>( ' + esc(r.nama || '................................') + ' )</b></div></td></tr></table>' +
    sec('PETUGAS PEMERIKSA') +
    '<table style="' + tbl + '">' +
    '<tr><td style="' + td + 'width:55%;">1. Nama : ........................................</td><td style="' + td + '">No. Identitas : ................................</td></tr>' +
    '<tr><td style="' + td + '">2. Nama : ........................................</td><td style="' + td + '">No. Identitas : ................................</td></tr></table>' +
    sec('II. ANAMNESA (Lingkari/Centang salah satu)') +
    '<table style="' + tbl + '">' +
    '<tr><td style="' + td + '">1. Apakah Saudara pernah berobat ke dokter dalam 1 minggu terakhir ini? &nbsp; ' + chk('Pernah') + chk('Tidak Pernah') + '<br/>&nbsp;&nbsp;&nbsp;Terakhir berobat tanggal : ........................ &nbsp;&nbsp; Bukti resep : ' + chk('Ada') + chk('Tidak Ada') + '<br/>&nbsp;&nbsp;&nbsp;Diagnosa penyakit : ........................................................................................................<br/>&nbsp;&nbsp;&nbsp;Obat yang diberikan : &nbsp; 1. ........................ &nbsp;&nbsp; 2. ........................ &nbsp;&nbsp; 3. ........................</td></tr>' +
    '<tr><td style="' + td + '">2. Apakah Saudara pernah menggunakan narkoba? &nbsp; ' + chk('Pernah') + chk('Tidak Pernah') + '<br/>&nbsp;&nbsp;&nbsp;Jenis narkoba : &nbsp; ' + chk('a. Ganja') + chk('b. Shabu') + chk('c. Ekstasi') + chk('d. Heroin') + '<br/>&nbsp;&nbsp;&nbsp;<span style="display:inline-block;width:102px;"></span>' + chk('e. Kokain') + chk('f. Morfin') + chk('g. Benzodiazepin') + chk('h. Lainnya : ................') + '<br/>&nbsp;&nbsp;&nbsp;Terakhir kali menggunakan : ........................................................................</td></tr>' +
    '<tr><td style="' + td + '">3. Apakah Saudara pernah menjalani rehabilitasi narkoba? &nbsp; ' + chk('Pernah') + chk('Tidak Pernah') + '<br/>&nbsp;&nbsp;&nbsp;Terakhir berobat / rehabilitasi : ................................................................</td></tr></table>' +
    sec('III. PEMERIKSAAN FISIK &amp; PSIKIATRIS (Diisi Oleh Dokter)') +
    '<table style="' + tbl + 'text-align:center;"><tr>' +
    '<td style="' + td + '">TD<br/>......../........ mmHg</td><td style="' + td + '">N/P<br/>........ x/mnt</td><td style="' + td + '">R<br/>........ x/mnt</td><td style="' + td + '">S<br/>........ °C</td><td style="' + td + '">BB<br/>........ kg</td><td style="' + td + '">TB<br/>........ cm</td></tr></table>' +
    '<table style="' + tbl + '"><tr>' +
    '<td style="' + td + 'width:55%;"><div style="font-weight:700;text-align:center;margin-bottom:4px;">PEMERIKSAAN FISIK</div>' +
    '<table style="width:100%;border-collapse:collapse;line-height:1.45;"><colgroup><col style="width:108px;"/><col style="width:10px;"/><col/></colgroup>' +
    '<tr><td style="padding:2px 0;vertical-align:top;white-space:nowrap;">Keadaan Umum</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Baik') + chk('Sedang') + chk('Buruk') + '</td></tr>' +
    '<tr><td style="padding:2px 0;vertical-align:top;white-space:nowrap;">Kesadaran</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Compos Mentis') + chk('Lainnya : ................') + '</td></tr>' +
    '<tr><td style="padding:2px 0;vertical-align:top;white-space:nowrap;">Penampilan</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Rapi') + chk('Tidak Rapi') + '</td></tr>' +
    '<tr><td style="padding:2px 0;vertical-align:top;white-space:nowrap;">Cara Berjalan</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Normal') + chk('Tidak Normal') + '</td></tr>' +
    '<tr><td style="padding:2px 0;vertical-align:top;white-space:nowrap;">Cara Bicara</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Lancar') + chk('Tidak Lancar') + '</td></tr>' +
    '<tr><td colspan="3" style="padding:6px 0 2px;font-weight:700;">Mata</td></tr>' +
    '<tr><td style="padding:2px 0 2px 14px;vertical-align:top;white-space:nowrap;">Konjungtiva</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Tidak Anemis') + chk('Anemis') + '</td></tr>' +
    '<tr><td style="padding:2px 0 2px 14px;vertical-align:top;white-space:nowrap;">Sklera</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Tidak Ikterik') + chk('Ikterik') + '</td></tr>' +
    '<tr><td style="padding:2px 0 2px 14px;vertical-align:top;white-space:nowrap;">Pupil</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Isokor') + chk('Anisokor') + '</td></tr>' +
    '<tr><td colspan="3" style="padding:6px 0 2px;font-weight:700;">Ekstremitas</td></tr>' +
    '<tr><td style="padding:2px 0 2px 14px;vertical-align:top;white-space:nowrap;">Needle Track</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Tidak Ada') + chk('Ada') + '</td></tr>' +
    '<tr><td style="padding:2px 0 2px 14px;vertical-align:top;white-space:nowrap;">Tremor</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">' + chk('Tidak Ada') + chk('Ada') + '</td></tr>' +
    '<tr><td style="padding:2px 0;vertical-align:top;white-space:nowrap;">Lainnya</td><td style="padding:2px 0;vertical-align:top;">:</td><td style="padding:2px 0 2px 4px;vertical-align:top;">................................................</td></tr></table></td>' +
    '<td style="' + td + '"><div style="font-weight:700;text-align:center;margin-bottom:4px;">PEMERIKSAAN PSIKIATRIS</div>' +
    'Alur Pembicaraan : ' + chk('Koheren') + chk('Inkoheren') + '<br/>Waham : ' + chk('Ada') + chk('Tidak Ada') + '<br/>Halusinasi : ' + chk('Ada') + chk('Tidak Ada') + '<br/>Lainnya : ................................................' +
    '<div style="text-align:center;margin-top:8px;"><div>' + esc(s.kota || 'Ciamis') + ', ' + formatDateID(r.tanggal_registrasi) + '</div><div>Dokter Pemeriksa,</div><div style="height:40px;"></div><div><b>' + esc(s.dokter_nama || 'dr. Irfan Aktori Abdillah') + '</b></div><div style="font-size:11px;color:#475569;">' + esc(s.dokter_sip || '') + '</div></div></td></tr></table>' +
    '</div>';
  return html;
}

window.printSkhpnForm = async (id) => {
  const r = await api('/api/skhpn/' + id);
  currentPrintPaper = 'A4';
  showPrintModal('Formulir Registrasi SKHPN — ' + r.nama, buildFormulirSkhpnV9Html(r), '/api/pdf/skhpn-form/' + r.id);
};

// 2. Lembar Hasil SKHPN
window.printSkhpnCert = async (id) => {
  const r = await api(`/api/skhpn/${id}`);
  const s = state.settings;
  const isNeg = String(r.terindikasi || 'Tidak Terindikasi').toLowerCase().includes('tidak');
  const html = `
    ${buildKopSurat()}
    <div class="doc-heading">
      <h2>SURAT KETERANGAN HASIL PEMERIKSAAN NARKOTIKA</h2>
      <div class="doc-heading-bar"></div>
      <div class="doc-no">Nomor : ${esc(r.nomor_skhpn || '-')}</div>
    </div>
    <p style="text-align:justify; margin:0 0 8px;">Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada ${esc(s.nama_instansi || 'Klinik Pratama BNNK Ciamis')}, menerangkan bahwa telah dilakukan pemeriksaan fisik, wawancara skrining (DAST-10), dan tes urine terhadap :</p>
    <div class="doc-id-card">
      <table class="doc-table">
        <tr><td style="width:175px;">Nama Lengkap</td><td style="width:12px;">:</td><td><b>${esc(r.nama)}</b></td></tr>
        <tr><td>NIK</td><td>:</td><td>${esc(r.nik || '-')}</td></tr>
        <tr><td>Tempat, Tanggal Lahir</td><td>:</td><td>${esc(r.tempat_tanggal_lahir || '-')} (${esc(umurTampil(r))})</td></tr>
        <tr><td>Jenis Kelamin</td><td>:</td><td>${esc(r.jenis_kelamin || '-')}</td></tr>
        <tr><td>Pekerjaan</td><td>:</td><td>${esc(r.pekerjaan || '-')}</td></tr>
        <tr><td>Alamat</td><td>:</td><td>${esc(r.alamat || '-')}</td></tr>
        <tr><td>Keperluan</td><td>:</td><td>${esc(r.keperluan || '-')}</td></tr>
      </table>
    </div>
    <p style="margin:0 0 8px;">Berdasarkan hasil pemeriksaan yang telah dilakukan pada tanggal ${formatDateID(r.tanggal_registrasi)}, yang bersangkutan dinyatakan :</p>
    <div class="doc-result-box ${isNeg ? '' : 'danger'}">
      ${esc((r.terindikasi || 'TIDAK TERINDIKASI').toUpperCase())} MENGGUNAKAN NARKOTIKA
    </div>
    <p style="font-size:12.5px; margin:0 0 8px;"><b style="color:#0b2545;">Hasil Skrining DAST-10 :</b> ${esc(r.skrining_dast10 || 'Tidak Ditemukan Indikasi Masalah')}</p>
    <p style="margin:0; color:#334155;">Demikian Surat Keterangan Hasil Pemeriksaan Narkotika ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.</p>
    <div class="doc-footer-grid">
      <div class="doc-sign">
        <div>${esc(s.kota || 'Ciamis')}, ${formatDateID(r.tanggal_terbit || r.tanggal_registrasi)}</div>
        <div>Dokter Pemeriksa,</div>
        <div class="doc-sign-space"></div>
        <div class="doc-sign-name">${esc(s.dokter_nama || 'dr. Irfan Aktori Abdillah')}</div>
        <div class="doc-sign-meta">${esc(s.dokter_sip || '')}</div>
        <div class="doc-sign-meta">${esc(s.dokter_nip || '')}</div>
      </div>
    </div>
  `;
  showPrintModal(`Cetak SKHPN — ${r.nama}`, html, `/api/pdf/skhpn-cert/${r.id}`);
};

// 3. Surat Keterangan Sehat
window.printSuratSehat = (id) => {
  const r = state.sehatList.find((x) => x.id === id);
  if (!r) return;
  const s = state.settings;
  const isSehat = !String(r.status_sehat || 'SEHAT').toUpperCase().includes('TIDAK');
  const html = `
    ${buildKopSurat()}
    <div class="doc-heading">
      <h2>SURAT KETERANGAN SEHAT</h2>
      <div class="doc-heading-bar"></div>
      <div class="doc-no">Nomor : ${esc(r.nomor_surat || '-')}</div>
    </div>
    <p style="text-align:justify; margin:0 0 8px;">Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada Klinik Pratama BNN Kabupaten Ciamis, dengan ini menerangkan bahwa :</p>
    <div class="doc-id-card">
      <table class="doc-table">
        <tr><td style="width:175px;">Nama Lengkap</td><td style="width:12px;">:</td><td><b>${esc(r.nama)}</b></td></tr>
        <tr><td>Tempat, Tanggal Lahir</td><td>:</td><td>${esc(r.tempat_tanggal_lahir || '-')}</td></tr>
        <tr><td>Umur</td><td>:</td><td>${esc(umurTampil(r))}</td></tr>
        <tr><td>Pekerjaan</td><td>:</td><td>${esc(r.pekerjaan || '-')}</td></tr>
        <tr><td>Alamat</td><td>:</td><td>${esc(r.alamat || '-')}</td></tr>
      </table>
    </div>
    <div class="doc-section-kicker">Hasil Pemeriksaan Fisik / Tanda Vital</div>
    <table class="doc-vitals-grid">
      <tr>
        <td style="width:24%;">Berat Badan</td><td style="width:26%;"><b>: ${esc(r.bb || '-')} Kg</b></td>
        <td style="width:24%;">Tinggi Badan</td><td style="width:26%;"><b>: ${esc(r.tb || '-')} Cm</b></td>
      </tr>
      <tr>
        <td>Tekanan Darah (TD)</td><td><b>: ${esc(r.td || '-')} mmHg</b></td>
        <td>Denyut Nadi</td><td><b>: ${esc(r.nadi || '-')} x/menit</b></td>
      </tr>
      <tr>
        <td>Respirasi</td><td><b>: ${esc(r.respirasi || '-')} x/menit</b></td>
        <td>Suhu Tubuh</td><td><b>: ${esc(r.suhu || '-')} °C</b></td>
      </tr>
    </table>
    <p style="margin:0 0 8px;">Berdasarkan hasil pemeriksaan fisik pada hari ini, yang bersangkutan dinyatakan dalam keadaan :</p>
    <div class="doc-result-box ${isSehat ? '' : 'danger'}">${esc((r.status_sehat || 'SEHAT').toUpperCase())}</div>
    <p style="margin:0 0 8px;"><b style="color:#0b2545;">Untuk Keperluan :</b> ${esc(r.keperluan || '-')}</p>
    <p style="margin:0; color:#334155;">Demikian Surat Keterangan Sehat ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.</p>
    <div class="doc-footer-grid">
      <div class="doc-sign">
        <div>${esc(s.kota || 'Ciamis')}, ${formatDateID(r.tanggal)}</div>
        <div>Dokter Pemeriksa,</div>
        <div class="doc-sign-space"></div>
        <div class="doc-sign-name">${esc(s.dokter_nama || 'dr. Irfan Aktori Abdillah')}</div>
        <div class="doc-sign-meta">${esc(s.dokter_sip || '')}</div>
      </div>
    </div>
  `;
  showPrintModal(`Surat Keterangan Sehat — ${r.nama}`, html, `/api/pdf/surat-sehat/${r.id}`);
};

// 4. Surat Keterangan Hasil Buta Warna
window.printButaWarna = (id) => {
  const r = state.bwList.find((x) => x.id === id);
  if (!r) return;
  const s = state.settings;
  const isNormal = String(r.status_buta_warna || 'TIDAK BUTA WARNA').toUpperCase().includes('TIDAK');
  const html = `
    ${buildKopSurat()}
    <div class="doc-heading">
      <h2>SURAT KETERANGAN HASIL TES BUTA WARNA</h2>
      <div class="doc-heading-bar"></div>
      <div class="doc-no">Nomor : ${esc(r.nomor_surat || '-')}</div>
    </div>
    <p style="text-align:justify; margin:0 0 10px;">Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada Klinik Pratama BNN Kabupaten Ciamis, dengan ini menerangkan bahwa :</p>
    <div class="doc-id-card">
      <table class="doc-table">
        <tr><td style="width:175px;">Nama Lengkap</td><td style="width:12px;">:</td><td><b>${esc(r.nama)}</b></td></tr>
        <tr><td>Tempat, Tanggal Lahir</td><td>:</td><td>${esc(r.tempat_tanggal_lahir || '-')}</td></tr>
        <tr><td>Umur</td><td>:</td><td>${esc(umurTampil(r))}</td></tr>
        <tr><td>Pekerjaan</td><td>:</td><td>${esc(r.pekerjaan || '-')}</td></tr>
        <tr><td>Alamat</td><td>:</td><td>${esc(r.alamat || '-')}</td></tr>
      </table>
    </div>
    <p style="text-align:justify; margin:0 0 10px;">Berdasarkan pemeriksaan tes buta warna (Ishihara) yang telah dilakukan pada hari ini, yang bersangkutan dinyatakan :</p>
    <div class="doc-result-box ${isNormal ? '' : 'danger'}">${esc((r.status_buta_warna || 'TIDAK BUTA WARNA').toUpperCase())}</div>
    <p style="margin:0 0 10px;"><b style="color:#0b2545;">Untuk Keperluan :</b> ${esc(r.keperluan || '-')}</p>
    <p style="margin:0; color:#334155;">Demikian Surat Keterangan Hasil Tes Buta Warna ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.</p>
    <div class="doc-footer-grid">
      <div class="doc-sign">
        <div>${esc(s.kota || 'Ciamis')}, ${formatDateID(r.tanggal)}</div>
        <div>Dokter Pemeriksa,</div>
        <div class="doc-sign-space"></div>
        <div class="doc-sign-name">${esc(s.dokter_nama || 'dr. Irfan Aktori Abdillah')}</div>
        <div class="doc-sign-meta">${esc(s.dokter_sip || '')}</div>
      </div>
    </div>
  `;
  showPrintModal(`Surat Buta Warna — ${r.nama}`, html, `/api/pdf/surat-buta-warna/${r.id}`);
};

// 5. Surat Keterangan Sakit
window.printSuratSakit = (id) => {
  const r = state.sakitList.find((x) => x.id === id);
  if (!r) return;
  const s = state.settings;
  const html = `
    ${buildKopSurat()}
    <div class="doc-heading">
      <h2>SURAT KETERANGAN SAKIT</h2>
      <div class="doc-heading-bar"></div>
      <div class="doc-no">Nomor : ${esc(r.nomor_surat || '-')}</div>
    </div>
    <p style="text-align:justify; margin:0 0 10px;">Yang bertanda tangan di bawah ini, Dokter Pemeriksa pada Klinik Pratama BNN Kabupaten Ciamis, menerangkan bahwa berdasarkan hasil pemeriksaan medis kepada pasien :</p>
    <div class="doc-id-card">
      <table class="doc-table">
        <tr><td style="width:175px;">Nama Lengkap</td><td style="width:12px;">:</td><td><b>${esc(r.nama)}</b></td></tr>
        <tr><td>Tempat, Tanggal Lahir</td><td>:</td><td>${esc(r.tempat_tanggal_lahir || '-')}</td></tr>
        <tr><td>Umur</td><td>:</td><td>${esc(umurTampil(r))}</td></tr>
        <tr><td>Pekerjaan</td><td>:</td><td>${esc(r.pekerjaan || '-')}</td></tr>
        <tr><td>Alamat</td><td>:</td><td>${esc(r.alamat || '-')}</td></tr>
      </table>
    </div>
    <div class="doc-diagnosa-card">
      <div class="doc-diagnosa-title">Keterangan Medis &amp; Anjuran Istirahat</div>
      <table class="doc-table">
        <tr><td style="width:175px; font-weight:700; color:#0f172a;">Diagnosa Dokter</td><td style="width:12px;">:</td><td style="font-weight:700; color:#92400e;">${esc(r.diagnosa || '-')}</td></tr>
        <tr><td style="font-weight:700; color:#0f172a;">Istirahat Sakit</td><td>:</td><td><b>${esc(r.lama_hari)} (${esc(r.terbilang)}) hari</b>, terhitung mulai tanggal <b>${formatDateID(r.tanggal_mulai)}</b> s/d <b>${formatDateID(r.tanggal_sampai)}</b></td></tr>
      </table>
    </div>
    <p style="text-align:justify; margin:0 0 8px;">Oleh karena itu yang bersangkutan perlu diberikan istirahat sakit agar dapat menjalani pemulihan kesehatan dengan optimal.</p>
    <p style="margin:0; color:#334155;">Demikian surat keterangan sakit ini diberikan untuk diketahui dan dipergunakan sebagaimana mestinya.</p>
    <div class="doc-footer-grid">
      <div class="doc-sign">
        <div>${esc(s.kota || 'Ciamis')}, ${formatDateID(r.tanggal_mulai)}</div>
        <div>Dokter Pemeriksa,</div>
        <div class="doc-sign-space"></div>
        <div class="doc-sign-name">${esc(s.dokter_nama || 'dr. Irfan Aktori Abdillah')}</div>
        <div class="doc-sign-meta">${esc(s.dokter_sip || '')}</div>
      </div>
    </div>
  `;
  showPrintModal(`Surat Keterangan Sakit — ${r.nama}`, html, `/api/pdf/surat-sakit/${r.id}`);
};

// ================= PASTE CEPAT BOSS BNN =================
function parseBossRawText(raw) {
  const lines = String(raw || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const getAfter = (labelRx) => {
    for (let i = 0; i < lines.length; i++) {
      if (labelRx.test(lines[i])) {
        const inline = lines[i].replace(labelRx, '').replace(/^[:\s]+/, '').trim();
        if (inline && !/^lihat dokumen/i.test(inline)) return inline;
        if (lines[i + 1]) return lines[i + 1];
      }
    }
    return '';
  };
  const nikRaw = getAfter(/^Nomor Identitas\s*\(NIK\)/i);
  const nikMatch = nikRaw.match(/\d{12,20}/);
  const tglRaw = getAfter(/^Tanggal Kunjungan/i);
  let tglISO = '';
  const tm = tglRaw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (tm) tglISO = `${tm[3]}-${tm[2].padStart(2, '0')}-${tm[1].padStart(2, '0')}`;

  const rawJenis = getAfter(/^Jenis Permohonan/i).toLowerCase();
  const jenis = (rawJenis.includes('0') || rawJenis.includes('nol') || rawJenis.includes('gratis')) ? '0 Rupiah' : 'Regular';

  return {
    nama: getAfter(/^Nama$/i),
    tempat_tanggal_lahir: getAfter(/^Tempat,\s*Tanggal Lahir$/i),
    jenis_kelamin: getAfter(/^Jenis Kelamin$/i) || 'Laki-laki',
    alamat: getAfter(/^Alamat$/i),
    pekerjaan: getAfter(/^Pekerjaan$/i),
    nik: nikMatch ? nikMatch[0] : nikRaw.replace(/Lihat Dokumen/gi, '').trim(),
    no_ponsel: getAfter(/^Nomor Telepon$/i),
    email: getAfter(/^Email$/i),
    jenis_pemohon: jenis,
    nomor_registrasi: getAfter(/^Nomor Registrasi$/i),
    keperluan: getAfter(/^Keperluan$/i),
    nomor_skhpn: getAfter(/^Nomor SKHPN$/i),
    tanggal_registrasi: tglISO,
    skrining_dast10: getAfter(/^Hasil Wawancara Klinis Menggunakan DAST-10/i) || 'Tidak Ditemukan Indikasi Masalah',
  };
}

document.getElementById('btn-parse-boss-paste')?.addEventListener('click', () => {
  const txt = document.getElementById('boss-paste-textarea').value;
  if (!txt.trim()) return toast('Paste teks dari BOSS BNN terlebih dahulu');
  const parsed = parseBossRawText(txt);
  const form = document.getElementById('form-skhpn');
  for (const [k, v] of Object.entries(parsed)) {
    if (v && form.elements[k]) form.elements[k].value = v;
  }
  if (parsed.tanggal_registrasi) form.elements.tanggal_terbit.value = parsed.tanggal_registrasi;
  if (parsed.tempat_tanggal_lahir) form.elements.umur.value = calcAgeFromTTL(parsed.tempat_tanggal_lahir);
  document.getElementById('boss-paste-box').open = false;
  toast('Form SKHPN terisi otomatis dari teks BOSS BNN!');
});

// ================= MODAL ARSIP DOKUMEN =================
window.openArsipModal = async (skhpnId, nama) => {
  document.getElementById('arsip-skhpn-id').value = skhpnId;
  document.getElementById('modal-arsip-title').textContent = `Arsip Dokumen — ${nama}`;
  openModal('modal-arsip');
  await refreshArsipList(skhpnId);
};

async function refreshArsipList(skhpnId) {
  const wrap = document.getElementById('arsip-list-wrap');
  wrap.innerHTML = '<div style="color:var(--text-muted); font-size:13px;">Memuat arsip...</div>';
  const rows = await api(`/api/skhpn/${skhpnId}/arsip`);
  if (!rows.length) {
    wrap.innerHTML = '<div style="padding:18px; text-align:center; background:var(--bg-surface-subtle); border-radius:10px; color:var(--text-muted); font-size:13px;">Belum ada dokumen arsip tersimpan. Kirim lewat Extension BOSS BNN atau upload manual di bawah.</div>';
    return;
  }
  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Jenis Dokumen</th>
          <th>Nama File</th>
          <th style="text-align:right;">Aksi</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((a) => `
          <tr>
            <td><b>${esc(a.jenis_dokumen)}</b></td>
            <td class="mono" style="font-size:12px;">${esc(a.nama_file)}</td>
            <td style="text-align:right; white-space:nowrap;">
              <a class="btn btn-accent btn-sm" href="/api/arsip/${a.id}/file" target="_blank">Buka / Download</a>
              <button class="btn btn-danger btn-sm" onclick="deleteArsip(${a.id}, ${skhpnId})">Hapus</button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

window.deleteArsip = async (arsipId, skhpnId) => {
  if (!confirm('Hapus file arsip ini?')) return;
  await api(`/api/arsip/${arsipId}`, { method: 'DELETE' });
  toast('Arsip dihapus');
  await refreshArsipList(skhpnId);
  if (state.currentView === 'skhpn') loadSkhpn();
};

document.getElementById('form-upload-arsip')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const skhpnId = document.getElementById('arsip-skhpn-id').value;
  const file = document.getElementById('arsip-file-input').files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('jenis_dokumen', document.getElementById('arsip-jenis-input').value);
  fd.append('file', file);
  try {
    await api(`/api/skhpn/${skhpnId}/arsip`, { method: 'POST', body: fd });
    document.getElementById('arsip-file-input').value = '';
    toast('Dokumen arsip berhasil diupload!');
    await refreshArsipList(skhpnId);
    if (state.currentView === 'skhpn') loadSkhpn();
  } catch (err) {
    toast(err.message);
  }
});

// ================= REGISTRASI AWAL (localStorage) =================
const REGISTRASI_AWAL_KEY = 'skhpn_registrasi_awal';

function getRegistrasiAwal() {
  try {
    const rows = JSON.parse(localStorage.getItem(REGISTRASI_AWAL_KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

function saveRegistrasiAwal(rows) {
  localStorage.setItem(REGISTRASI_AWAL_KEY, JSON.stringify(rows));
}

function loadRegistrasiAwal() {
  const tgl = document.getElementById('reg-tanggal');
  if (tgl && !tgl.value) tgl.value = todayISO();
  renderRegistrasiAwal();
}

function renderRegistrasiAwal() {
  const rows = getRegistrasiAwal();
  const badge = document.getElementById('badge-registrasi');
  if (badge) badge.textContent = rows.length;
  const tbody = document.getElementById('registrasi-awal-body');
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:18px;">Belum ada registrasi awal.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((item) =>
    '<tr>' +
    '<td>' + esc(formatDateID(item.tanggal_registrasi)) + '</td>' +
    '<td><b>' + esc(item.nama) + '</b></td>' +
    '<td class="mono">' + esc(item.nik) + '</td>' +
    '<td>' + esc(item.no_hp) + '</td>' +
    '<td>' + esc(item.kategori_keperluan) + '</td>' +
    '<td style="white-space:nowrap;">' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="cetakRegistrasiAwal(' + item.id + ')">Cetak</button> ' +
      '<button type="button" class="btn btn-danger btn-sm" onclick="hapusRegistrasiAwal(' + item.id + ')">Hapus</button>' +
    '</td></tr>'
  ).join('');
}

window.hapusRegistrasiAwal = (id) => {
  if (!confirm('Hapus registrasi awal ini?')) return;
  saveRegistrasiAwal(getRegistrasiAwal().filter((item) => item.id !== id));
  renderRegistrasiAwal();
  toast('Registrasi awal dihapus');
};

window.lanjutRegistrasiAwal = async (id) => {
  const item = getRegistrasiAwal().find((row) => row.id === id);
  if (!item) return;
  await openNewSkhpnModal();
  const form = document.getElementById('form-skhpn');
  if (!form) return;
  const setField = (name, value) => { const el = form.elements[name]; if (el) el.value = value || ''; };
  setField('nama', item.nama);
  setField('nik', item.nik);
  setField('no_ponsel', item.no_hp);
  setField('no_hp', item.no_hp);
  setField('kategori_pekerjaan', item.kategori_keperluan);
  setField('keperluan', item.kategori_keperluan);
  setField('tanggal_registrasi', item.tanggal_registrasi);
};

document.getElementById('form-registrasi-awal')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const rows = getRegistrasiAwal();
  rows.unshift({
    id: Date.now(),
    nama: document.getElementById('reg-nama').value.trim(),
    nik: document.getElementById('reg-nik').value.trim(),
    no_hp: document.getElementById('reg-no-hp').value.trim(),
    kategori_keperluan: document.getElementById('reg-kategori').value,
    tanggal_registrasi: document.getElementById('reg-tanggal').value || todayISO(),
  });
  saveRegistrasiAwal(rows);
  e.target.reset();
  document.getElementById('reg-tanggal').value = todayISO();
  renderRegistrasiAwal();
  toast('Registrasi awal berhasil disimpan!');
});

window.cetakRegistrasiAwal = (id) => {
  const item = getRegistrasiAwal().find((row) => row.id === id);
  if (!item) return;
  const r = {
    nama: item.nama,
    nik: item.nik,
    no_ponsel: item.no_hp,
    keperluan: item.kategori_keperluan,
    tanggal_registrasi: item.tanggal_registrasi,
  };
  // Pilihan kertas A4/F4 ada di header modal pratinjau (toggle Kertas);
  // tombol Print dan Simpan PDF mengikuti ukuran yang dipilih.
  // Print = dialog print kertas (window.print). Simpan PDF = unduh file PDF
  // langsung dari server (tanpa dialog print), ukuran & nama file sesuai kertas.
  const pdfUrl = '/api/pdf/registrasi-awal/0?nama=' + encodeURIComponent(item.nama || '') +
    '&nik=' + encodeURIComponent(item.nik || '') +
    '&no_hp=' + encodeURIComponent(item.no_hp || '') +
    '&kategori=' + encodeURIComponent(item.kategori_keperluan || '') +
    '&tanggal=' + encodeURIComponent(item.tanggal_registrasi || '');
  showPrintModal('Formulir Registrasi Awal — ' + item.nama, buildFormulirSkhpnV9Html(r, { registrasiAwal: true }), pdfUrl);
  // Khusus Registrasi Awal: tanpa footer biru dokumen resmi
  document.querySelector('#print-content-area .paper-bottom-footer')?.remove();
};

loadRegistrasiAwal();

// ================= INIT =================
(async function init() {
  applyTheme(localStorage.getItem('skhpn_theme') || 'executive');
  await loadSettings();
  await loadDashboard();
})();
