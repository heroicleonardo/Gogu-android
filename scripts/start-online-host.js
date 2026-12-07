const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');
const { startMobileServer } = require('../server/mobileServer');

const ROOT = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(ROOT, 'tools');
const CLOUDFLARED_PATH = path.join(TOOLS_DIR, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
const LIVE_URL_FILE = path.join(TOOLS_DIR, 'live-url.txt');
const PORT = parseInt(process.env.GOGU_MOBILE_PORT || '4785', 10);

function downloadFile(url, destPath, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Gogu-Online-Host/1.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        return downloadFile(res.headers.location, destPath, redirectsLeft - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
      }
      const tmp = `${destPath}.tmp`;
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => {
        out.close(() => {
          fs.renameSync(tmp, destPath);
          if (process.platform !== 'win32') {
            try { fs.chmodSync(destPath, 0o755); } catch (_) {}
          }
          resolve(destPath);
        });
      });
      out.on('error', reject);
    });
    req.on('error', reject);
  });
}

async function ensureCloudflared() {
  fs.mkdirSync(TOOLS_DIR, { recursive: true });
  if (fs.existsSync(CLOUDFLARED_PATH) && fs.statSync(CLOUDFLARED_PATH).size > 1000000) {
    return CLOUDFLARED_PATH;
  }
  const asset = process.platform === 'win32'
    ? 'cloudflared-windows-amd64.exe'
    : (process.platform === 'darwin' ? 'cloudflared-darwin-amd64.tgz' : 'cloudflared-linux-amd64');
  if (asset.endsWith('.tgz')) return null; // macOS users can run brew install cloudflared or fallback to ssh
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`;
  console.log('[Gogu Online Host] Downloading Cloudflare Quick Tunnel helper (one-time)...');
  await downloadFile(url, CLOUDFLARED_PATH);
  return CLOUDFLARED_PATH;
}

function startCloudflaredTunnel(localPort, onUrl) {
  return new Promise((resolve, reject) => {
    const bin = CLOUDFLARED_PATH;
    const child = spawn(bin, ['--no-autoupdate', 'tunnel', '--url', `http://127.0.0.1:${localPort}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let found = false;
    const scan = (chunk) => {
      const text = String(chunk);
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match && !found) {
        found = true;
        onUrl(match[0]);
        resolve({ child, url: match[0], provider: 'Cloudflare Quick Tunnel' });
      }
    };
    child.stdout.on('data', scan);
    child.stderr.on('data', scan);
    child.on('error', (err) => { if (!found) reject(err); });
    child.on('exit', (code) => {
      if (!found) reject(new Error(`cloudflared exited with code ${code}`));
    });
    setTimeout(() => {
      if (!found) reject(new Error('Timed out waiting for Cloudflare tunnel URL'));
    }, 25000);
  });
}

function startSshFallbackTunnel(localPort, onUrl) {
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', [
      '-T',
      '-o', 'StrictHostKeyChecking=no',
      '-o', 'ServerAliveInterval=30',
      '-R', `80:127.0.0.1:${localPort}`,
      'nokey@localhost.run',
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let found = false;
    let lastUrl = null;
    const scan = (chunk) => {
      const text = String(chunk);
      const match = text.match(/https:\/\/[a-z0-9.-]+\.lhr\.life/i);
      if (match) {
        const nextUrl = match[0];
        if (nextUrl !== lastUrl) {
          lastUrl = nextUrl;
          onUrl(nextUrl);
        }
        if (!found) {
          found = true;
          resolve({ child, url: nextUrl, provider: 'localhost.run SSH Tunnel' });
        }
      }
    };
    child.stdout.on('data', scan);
    child.stderr.on('data', scan);
    child.on('error', (err) => { if (!found) reject(err); });
    child.on('exit', (code) => { if (!found) reject(new Error(`ssh tunnel exited with code ${code}`)); });
    setTimeout(() => {
      if (!found) reject(new Error('Timed out waiting for SSH tunnel URL'));
    }, 25000);
  });
}

async function main() {
  const srv = await startMobileServer(PORT);
  console.log(`[Gogu Online Host] Android Web Server listening on http://127.0.0.1:${srv.port}`);
  for (const ip of srv.lanIps) {
    console.log(`[Gogu Online Host] Same Wi-Fi link: http://${ip}:${srv.port}`);
  }

  let tunnel = null;
  const handleUrl = (url) => {
    srv.setPublicWebUrl(url);
    fs.mkdirSync(TOOLS_DIR, { recursive: true });
    fs.writeFileSync(LIVE_URL_FILE, url, 'utf8');
    console.log('');
    console.log('==============================================================');
    console.log('  GOGU ONLINE WEB HOST IS LIVE! (Android Web Version)');
    console.log(`  Send this link to your friend:  ${url}`);
    console.log('  1) Open this link on your PC or phone, tap Multiplayer -> Create Lobby.');
    console.log('  2) Tap "Copy Friend Web Link" and send it to your friend!');
    console.log('  3) Keep this window open while playing.');
    console.log('==============================================================');
    console.log('');
  };

  try {
    const cf = await ensureCloudflared();
    if (cf) {
      tunnel = await startCloudflaredTunnel(srv.port, handleUrl);
    }
  } catch (err) {
    console.warn(`[Gogu Online Host] Cloudflare tunnel unavailable (${err.message}); trying SSH fallback...`);
  }

  if (!tunnel) {
    tunnel = await startSshFallbackTunnel(srv.port, handleUrl);
  }

  const cleanup = async () => {
    if (tunnel && tunnel.child) {
      try { tunnel.child.kill(); } catch (_) {}
    }
    await srv.close();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

main().catch((err) => {
  console.error('[Gogu Online Host] Failed:', err.message || err);
  process.exit(1);
});
