// Tombol Update: menarik versi terbaru dari GitHub tanpa menghapus data lokal.
// Jalur utama: git pull --ff-only (bila folder aplikasi adalah repo git).
// Jalur cadangan: unduh ZIP branch main dari GitHub lalu salin menimpa kode,
// dengan folder data/uploads/Arsip_SKHPN/node_modules/.git dan run.bat dilindungi.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFile, spawn } = require('child_process');

const REPO_ZIP_URL = 'https://github.com/boyptr46-cyber/Database-SKHPN/archive/refs/heads/main.zip';
const PROTECTED = new Set(['data', 'uploads', 'Arsip_SKHPN', 'node_modules', '.git', 'run.bat']);

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 180000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        return reject(err);
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function isLoopback(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || '');
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

async function gitPull(rootDir) {
  if (!fs.existsSync(path.join(rootDir, '.git'))) return null;
  try {
    const { stdout } = await run('git', ['pull', '--ff-only', 'origin', 'main'], { cwd: rootDir });
    return { changed: !/already up[ -]to[ -]date/i.test(stdout) };
  } catch {
    return null; // git tidak ada / pull gagal -> jalur ZIP
  }
}

function download(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'SIM-SKHPN-Updater' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume();
        return resolve(download(res.headers.location, dest, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Unduhan gagal (HTTP ${res.statusCode})`));
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => file.close(resolve));
      file.on('error', reject);
    }).on('error', reject);
  });
}

async function zipUpdate(rootDir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skhpn-upd-'));
  try {
    const zipPath = path.join(tmp, 'main.zip');
    await download(REPO_ZIP_URL, zipPath);
    if (process.platform === 'win32') {
      await run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
        'Expand-Archive -LiteralPath $env:SKHPN_ZIP -DestinationPath $env:SKHPN_TMP -Force'],
        { env: { ...process.env, SKHPN_ZIP: zipPath, SKHPN_TMP: tmp } });
    } else {
      await run('unzip', ['-o', '-q', zipPath, '-d', tmp]);
    }
    const srcDir = path.join(tmp, 'Database-SKHPN-main');
    if (!fs.existsSync(srcDir)) throw new Error('Isi unduhan tidak dikenali');
    for (const entry of fs.readdirSync(srcDir)) {
      if (PROTECTED.has(entry)) continue;
      fs.cpSync(path.join(srcDir, entry), path.join(rootDir, entry), { recursive: true, force: true });
    }
    return { changed: true };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function ensureDeps(rootDir) {
  let deps = {};
  try {
    deps = require(path.join(rootDir, 'package.json')).dependencies || {};
  } catch { return; }
  const missing = Object.keys(deps).some((d) => {
    try { require.resolve(d, { paths: [rootDir] }); return false; } catch { return true; }
  });
  if (!missing) return;
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  await run(npm, ['install', '--no-audit', '--no-fund'], { cwd: rootDir, timeout: 600000, shell: process.platform === 'win32' });
}

function restartServer(rootDir) {
  // Helper lepas: tunggu server lama mati, lalu jalankan server baru.
  const script = `setTimeout(() => {
    const { spawn } = require('child_process');
    const child = spawn(process.execPath, [${JSON.stringify(path.join(rootDir, 'src', 'server.js'))}], {
      cwd: ${JSON.stringify(rootDir)}, detached: true, stdio: 'ignore', windowsHide: true, env: process.env,
    });
    child.unref();
  }, 1500);`;
  const helper = spawn(process.execPath, ['-e', script], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
  helper.unref();
  setTimeout(() => process.exit(0), 400);
}

function registerUpdateRoute(app, rootDir) {
  let updating = false;
  app.get('/api/update/check', async (req, res) => {
    if (!isLoopback(req)) return res.status(403).json({ error: 'Update hanya bisa dari komputer ini.' });
    let available = true;
    try {
      if (fs.existsSync(path.join(rootDir, '.git'))) {
        await run('git', ['fetch', 'origin', 'main'], { cwd: rootDir });
        const local = (await run('git', ['rev-parse', 'HEAD'], { cwd: rootDir })).stdout.trim();
        const remote = (await run('git', ['rev-parse', 'origin/main'], { cwd: rootDir })).stdout.trim();
        available = local !== remote;
      }
    } catch { available = true; }
    res.json({ available });
  });

  app.post('/api/update', async (req, res) => {
    if (!isLoopback(req)) {
      return res.status(403).json({ ok: false, message: 'Update hanya bisa dijalankan dari komputer server ini.' });
    }
    if (updating) {
      return res.status(409).json({ ok: false, message: 'Update sedang berjalan, mohon tunggu.' });
    }
    updating = true;
    try {
      const result = (await gitPull(rootDir)) || (await zipUpdate(rootDir));
      if (!result.changed) {
        updating = false;
        return res.json({ ok: true, changed: false, restarting: false, message: 'Versi sudah Terbaru' });
      }
      await ensureDeps(rootDir);
      res.json({ ok: true, changed: true, restarting: true, message: 'Update berhasil dipasang. Aplikasi memuat ulang...' });
      restartServer(rootDir);
    } catch (err) {
      updating = false;
      res.status(500).json({ ok: false, message: `Update gagal: ${err.message}. Periksa koneksi internet lalu coba lagi. Data Anda aman, tidak ada yang dihapus.` });
    }
  });
}

module.exports = { registerUpdateRoute };
