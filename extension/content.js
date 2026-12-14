// Content script untuk https://boss.bnn.go.id/admin_skhpn/detail_permohonan_skhpn/*
(function () {
  if (window.__simSkhpnInjected) return;
  window.__simSkhpnInjected = true;

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  // Ambil nilai field berdasarkan teks label di halaman Detail Permohonan BOSS BNN
  function getFieldByLabel(labelPatterns) {
    const labels = Array.from(document.querySelectorAll('label, strong, b, p, div, span, th, h6'));
    for (const pattern of labelPatterns) {
      const rx = pattern instanceof RegExp ? pattern : new RegExp(`^${pattern}$`, 'i');
      for (const el of labels) {
        if (el.children.length > 2) continue;
        const txt = cleanText(el.textContent);
        if (!rx.test(txt)) continue;

        // 1. Cek sibling input / textarea / select / .form-control di dalam parent
        const container = el.closest('.form-group, .mb-3, .col, [class*="col-"], tr') || el.parentElement;
        if (container) {
          const input = container.querySelector('input, textarea, select');
          if (input && cleanText(input.value)) return cleanText(input.value);

          // Jika bukan input (misal div/span/p readonly seperti tampilan BOSS BNN)
          const candidates = Array.from(container.querySelectorAll('.form-control, .form-control-plaintext, p, div, span, td'));
          for (const c of candidates) {
            if (c === el || c.contains(el) || el.contains(c)) continue;
            if (c.querySelector('a') && c.children.length === 1) continue;
            const clone = c.cloneNode(true);
            clone.querySelectorAll('a, button, svg, i').forEach((n) => n.remove());
            const v = cleanText(clone.textContent);
            if (v && !rx.test(v)) return v;
          }
        }

        // 2. Cek nextElementSibling
        let sib = el.nextElementSibling;
        if (sib) {
          if (sib.value) return cleanText(sib.value);
          const clone = sib.cloneNode(true);
          clone.querySelectorAll('a, button, svg, i').forEach((n) => n.remove());
          const v = cleanText(clone.textContent);
          if (v && !rx.test(v)) return v;
        }
      }
    }
    return '';
  }

  function extractNikFromDom() {
    const els = Array.from(document.querySelectorAll('label, strong, b, p, div, span, th, h6'));
    for (const el of els) {
      if (el.children.length > 2) continue;
      if (!/Nomor Identitas\s*\(NIK\)/i.test(cleanText(el.textContent))) continue;
      const box = el.closest('.form-group, .mb-3, .col, [class*="col-"], tr') || el.parentElement;
      if (box) {
        const m = cleanText(box.textContent).match(/\b\d{14,20}\b/);
        if (m) return m[0];
      }
      if (el.nextElementSibling) {
        const m = cleanText(el.nextElementSibling.textContent).match(/\b\d{14,20}\b/);
        if (m) return m[0];
      }
    }
    return '';
  }

  function extractBossData() {
    const nik = extractNikFromDom();

    let noReg = getFieldByLabel([/^Nomor Registrasi$/i]);
    if (!noReg) {
      const mUrl = location.pathname.match(/detail_permohonan_skhpn\/([^/?#]+)/i);
      if (mUrl) noReg = mUrl[1];
    }

    const dast = getFieldByLabel([/Hasil Wawancara Klinis Menggunakan DAST-10/i, /DAST-10/i])
      || 'Tidak ada masalah yang dilaporkan';

    const indikasi = getFieldByLabel([/Indikasi Penggunaan Narkotika/i]) || 'Tidak Terindikasi';

    return {
      nama: getFieldByLabel([/^Nama$/i]),
      tempat_tanggal_lahir: getFieldByLabel([/^Tempat,\s*Tanggal Lahir$/i, /^Tempat Tanggal Lahir$/i]),
      jenis_kelamin: getFieldByLabel([/^Jenis Kelamin$/i]) || 'Laki-laki',
      alamat: getFieldByLabel([/^Alamat$/i]),
      pekerjaan: getFieldByLabel([/^Pekerjaan$/i]),
      nik,
      no_ponsel: getFieldByLabel([/^Nomor Telepon$/i, /^No\.?\s*Telepon$/i, /^No\.?\s*HP$/i]),
      email: getFieldByLabel([/^Email$/i]),
      jenis_permohonan: getFieldByLabel([/^Jenis Permohonan$/i]) || 'Regular',
      nomor_registrasi: noReg,
      keperluan: getFieldByLabel([/^Keperluan$/i]),
      nomor_skhpn: getFieldByLabel([/^Nomor SKHPN$/i]),
      tanggal_kunjungan: getFieldByLabel([/^Tanggal Kunjungan$/i]),
      skrining_dast10: dast,
      terindikasi: indikasi,
    };
  }

  function extractDocumentLinks() {
    const docs = [];
    const seen = new Set();
    const links = Array.from(document.querySelectorAll('a[href]'));
    for (const a of links) {
      const href = a.href;
      if (!href || href.startsWith('javascript:') || href === location.href || seen.has(href)) continue;
      const text = cleanText(a.textContent);
      const lowText = text.toLowerCase();
      const lowHref = href.toLowerCase();

      let jenis = '';
      if (lowText.includes('lihat dokumen') || lowHref.includes('file_identitas')) {
        jenis = 'KTP_Identitas';
      } else if (lowText.includes('billing')) {
        jenis = 'Dokumen_Billing';
      } else if (lowText.includes('bukti transfer') || lowText.includes('bukti bayar')) {
        jenis = 'Dokumen_Bukti_Transfer';
      } else if (lowText.includes('teskit') || lowText.includes('testkit')) {
        jenis = 'Dokumen_Teskit';
      } else if (lowText.includes('dokumen pemeriksaan') || lowText.includes('pemeriksaan')) {
        jenis = 'Dokumen_Pemeriksaan';
      } else if (lowHref.includes('assets_skhpn') || lowHref.endsWith('.pdf')) {
        jenis = text || 'Dokumen_Pendukung';
      }

      if (jenis) {
        seen.add(href);
        const urlPath = new URL(href).pathname;
        const extMatch = urlPath.match(/\.(pdf|jpe?g|png|webp)$/i);
        const ext = extMatch ? extMatch[0].toLowerCase() : '.pdf';
        docs.push({
          jenis_dokumen: jenis.replace(/_/g, ' '),
          nama_file: `${jenis}${ext}`,
          url: href,
        });
      }
    }
    return docs;
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function runSync({ includeArsip = true } = {}) {
    const payload = extractBossData();
    if (!payload.nama) {
      showNotice('Gagal membaca Nama pemohon dari halaman ini.', true);
      return { ok: false, error: 'Nama tidak ditemukan' };
    }

    showNotice(`Mengirim data ${payload.nama} ke SIM-SKHPN...`);
    const syncRes = await chrome.runtime.sendMessage({ type: 'SYNC_SKHPN', payload });
    if (!syncRes || !syncRes.ok) {
      const errMsg = syncRes?.error || 'Server SIM-SKHPN (localhost:8884) tidak merespons';
      showNotice(`Gagal: ${errMsg}`, true);
      return { ok: false, error: errMsg };
    }

    const record = syncRes.data.record;
    const statusLabel = syncRes.data.status === 'updated' ? 'diperbarui' : 'disimpan';

    let arsipOk = 0;
    let savedFolder = '';
    const docs = includeArsip ? extractDocumentLinks() : [];

    if (includeArsip && docs.length > 0) {
      showNotice(`Data ${statusLabel}! Menyimpan ${docs.length} dokumen ke folder Arsip_SKHPN...`);
      for (const d of docs) {
        try {
          // 1. Opsional: salin ke Downloads PC jika dicentang di popup
          await chrome.runtime.sendMessage({
            type: 'DOWNLOAD_LOCAL_ARSIP',
            url: d.url,
            nama: payload.nama,
            noReg: payload.nomor_registrasi,
            nama_file: d.nama_file,
          });

          // 2. Fetch blob dengan sesi login BOSS BNN lalu simpan ke <folder run.bat>/Arsip_SKHPN/001 - Nama/
          const resp = await fetch(d.url, { credentials: 'include' });
          if (resp.ok) {
            const blob = await resp.blob();
            const base64 = await blobToBase64(blob);
            const up = await chrome.runtime.sendMessage({
              type: 'UPLOAD_ARSIP',
              skhpnId: record.id,
              doc: {
                jenis_dokumen: d.jenis_dokumen,
                nama_file: d.nama_file,
                mime_type: blob.type || 'application/pdf',
                base64,
                source_url: d.url,
              },
            });
            if (up && up.ok) {
              arsipOk++;
              if (up.data && up.data.folder_name) savedFolder = up.data.folder_name;
            }
          }
        } catch (_) {}
      }
    }

    const folderInfo = savedFolder ? ` → Arsip_SKHPN\\${savedFolder}` : '';
    const finalMsg = includeArsip
      ? `✓ ${payload.nama} (${record.jenis_pemohon}) ${statusLabel}! Arsip: ${arsipOk}/${docs.length} file${folderInfo}`
      : `✓ ${payload.nama} (${record.jenis_pemohon}) berhasil ${statusLabel} ke SIM-SKHPN!`;

    showNotice(finalMsg, false);
    return { ok: true, record, arsipOk, totalDocs: docs.length, savedFolder };
  }

  // Floating Action Bar
  const bar = document.createElement('div');
  bar.id = 'sim-skhpn-floating-bar';
  bar.style.cssText = [
    'position:fixed', 'bottom:20px', 'right:76px', 'z-index:999999',
    'display:flex', 'flex-direction:column', 'align-items:flex-end', 'gap:8px',
    'font-family:Inter,system-ui,sans-serif'
  ].join(';');

  const notice = document.createElement('div');
  notice.style.cssText = [
    'display:none', 'background:#0b223d', 'color:#fff', 'padding:10px 14px',
    'border-radius:10px', 'font-size:12.5px', 'font-weight:500',
    'box-shadow:0 10px 25px rgba(0,0,0,0.25)', 'max-width:340px'
  ].join(';');

  function showNotice(text, isErr = false) {
    notice.style.display = 'block';
    notice.style.background = isErr ? '#b91c1c' : '#0b223d';
    notice.textContent = text;
    clearTimeout(notice._t);
    notice._t = setTimeout(() => { notice.style.display = 'none'; }, 6000);
  }

  const btnWrap = document.createElement('div');
  btnWrap.style.cssText = 'display:flex; gap:8px; background:#fff; padding:6px; border-radius:12px; box-shadow:0 8px 28px rgba(11,34,61,0.22); border:1px solid #cbd5e1;';

  const btnDataOnly = document.createElement('button');
  btnDataOnly.textContent = 'Kirim Data Saja';
  btnDataOnly.style.cssText = 'border:1px solid #cbd5e1; background:#f8fafc; color:#0f172a; padding:8px 12px; border-radius:8px; font-size:12.5px; font-weight:600; cursor:pointer;';
  btnDataOnly.onclick = () => runSync({ includeArsip: false });

  const btnFull = document.createElement('button');
  btnFull.textContent = '⚡ Kirim ke SIM-SKHPN + Arsip';
  btnFull.style.cssText = 'border:none; background:#0f8b6d; color:#fff; padding:8px 14px; border-radius:8px; font-size:12.5px; font-weight:700; cursor:pointer;';
  btnFull.onclick = () => runSync({ includeArsip: true });

  btnWrap.appendChild(btnDataOnly);
  btnWrap.appendChild(btnFull);
  bar.appendChild(notice);
  bar.appendChild(btnWrap);
  document.body.appendChild(bar);

  // Terima perintah dari popup.js
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'TRIGGER_SYNC_FROM_POPUP') {
      runSync({ includeArsip: msg.includeArsip !== false }).then(sendResponse);
      return true;
    }
  });
})();
