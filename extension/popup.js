const urlInput = document.getElementById('server-url');
const dlCheck = document.getElementById('download-local');
const statusEl = document.getElementById('server-status');
const msgEl = document.getElementById('popup-msg');

async function checkServer() {
  const res = await chrome.runtime.sendMessage({ type: 'PING_SERVER' });
  if (res && res.ok) {
    statusEl.className = 'status ok';
    statusEl.textContent = `● Terhubung (${res.serverUrl})`;
  } else {
    statusEl.className = 'status err';
    statusEl.textContent = '● Server SIM-SKHPN belum aktif';
  }
}

async function init() {
  const cfg = await chrome.storage.local.get({
    serverUrl: 'http://localhost:8884',
    downloadLocal: false,
  });
  let url = cfg.serverUrl || 'http://localhost:8884';
  if (url === 'http://localhost:3000' || url === 'http://127.0.0.1:3000') {
    url = 'http://localhost:8884';
    await chrome.storage.local.set({ serverUrl: url });
  }
  urlInput.value = url;
  dlCheck.checked = cfg.downloadLocal === true;
  checkServer();
}

document.getElementById('btn-save-cfg').addEventListener('click', async () => {
  await chrome.storage.local.set({
    serverUrl: urlInput.value.trim() || 'http://localhost:8884',
    downloadLocal: dlCheck.checked,
  });
  msgEl.textContent = 'Pengaturan disimpan.';
  checkServer();
});

document.getElementById('btn-sync-now').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.includes('boss.bnn.go.id/admin_skhpn/detail_permohonan_skhpn')) {
    msgEl.textContent = 'Buka halaman Detail Permohonan SKHPN di boss.bnn.go.id terlebih dahulu.';
    return;
  }
  msgEl.textContent = 'Sedang mengambil data & menyimpan ke Arsip_SKHPN...';
  try {
    let res;
    try {
      res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_SYNC_FROM_POPUP', includeArsip: true });
    } catch (_) {
      // Jika tab dibuka sebelum extension di-reload, suntikkan content.js otomatis lalu ulangi
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      await new Promise((r) => setTimeout(r, 200));
      res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_SYNC_FROM_POPUP', includeArsip: true });
    }
    if (res && res.ok) {
      const st = (res.record?.status_proses || 'Selesai') === 'Registrasi'
        ? '[Registrasi — Siap Cetak Formulir]'
        : '[Selesai — SKHPN Terbit]';
      const fld = res.savedFolder ? ` → Arsip_SKHPN\\${res.savedFolder}` : '';
      msgEl.textContent = `✓ Berhasil ${st} ${res.record.nama} (${res.arsipOk}/${res.totalDocs} arsip${fld}).`;
    } else {
      msgEl.textContent = 'Gagal: ' + (res?.error || 'Periksa halaman BOSS BNN & server.');
    }
  } catch (err) {
    msgEl.textContent = 'Gagal membaca halaman BOSS BNN. Reload extension di edge://extensions lalu coba lagi.';
  }
});

init();
