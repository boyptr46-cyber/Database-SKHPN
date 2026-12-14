const DEFAULT_SERVER = 'http://localhost:8884';

async function getConfig() {
  const cfg = await chrome.storage.local.get({
    serverUrl: DEFAULT_SERVER,
    downloadLocal: false,
  });
  let url = (cfg.serverUrl || DEFAULT_SERVER).replace(/\/+$/, '');
  if (url === 'http://localhost:3000' || url === 'http://127.0.0.1:3000') {
    url = DEFAULT_SERVER;
    await chrome.storage.local.set({ serverUrl: DEFAULT_SERVER });
  }
  return {
    serverUrl: url,
    downloadLocal: cfg.downloadLocal === true,
  };
}

function sanitizeSeg(s) {
  return String(s || 'file').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'file';
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const { serverUrl, downloadLocal } = await getConfig();

    if (msg.type === 'PING_SERVER') {
      try {
        const res = await fetch(`${serverUrl}/api/settings`);
        sendResponse({ ok: res.ok, serverUrl });
      } catch (err) {
        sendResponse({ ok: false, serverUrl, error: err.message });
      }
      return;
    }

    if (msg.type === 'SYNC_SKHPN') {
      try {
        const res = await fetch(`${serverUrl}/api/skhpn/sync-boss`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(msg.payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal menyimpan ke SIM-SKHPN');
        sendResponse({ ok: true, data });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return;
    }

    if (msg.type === 'UPLOAD_ARSIP') {
      try {
        const { skhpnId, doc } = msg;
        const res = await fetch(`${serverUrl}/api/skhpn/${skhpnId}/arsip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jenis_dokumen: doc.jenis_dokumen,
            nama_file: doc.nama_file,
            mime_type: doc.mime_type,
            base64: doc.base64,
            source_url: doc.source_url,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal upload arsip');
        sendResponse({ ok: true, data });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return;
    }

    if (msg.type === 'DOWNLOAD_LOCAL_ARSIP') {
      if (!downloadLocal) {
        sendResponse({ ok: true, skipped: true });
        return;
      }
      try {
        const folder = sanitizeSeg(`${msg.nama}_${msg.noReg || 'SKHPN'}`);
        const filename = `Arsip_SKHPN/${folder}/${sanitizeSeg(msg.nama_file)}`;
        await chrome.downloads.download({
          url: msg.url,
          filename,
          conflictAction: 'overwrite',
          saveAs: false,
        });
        sendResponse({ ok: true, filename });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return;
    }
  })();

  return true;
});
