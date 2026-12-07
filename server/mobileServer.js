const http = require('http');
const fs = require('fs');
const path = require('path');
const { GoguLobbyServer, getLocalLanAddresses, fetchPublicIp } = require('./lobbyServer');

const WWW_DIR = path.join(__dirname, '..', 'www');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

function startMobileServer(port = 4785, options = {}) {
  let publicWebUrl = options.publicWebUrl || process.env.GOGU_PUBLIC_URL || null;
  return new Promise((resolve, reject) => {
    const httpServer = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      if (cleanUrl === '/api/network-info') {
        const forceRefresh = (req.url || '').includes('refresh=1');
        const actualPort = httpServer.address() ? httpServer.address().port : port;
        const lanIps = getLocalLanAddresses();
        const primaryLanIp = lanIps[0] || null;
        fetchPublicIp(2400, forceRefresh).then((publicIp) => {
          const cleanPubWeb = publicWebUrl ? String(publicWebUrl).replace(/\/$/, '') : null;
          const publicWebWsUrl = cleanPubWeb
            ? cleanPubWeb.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
            : null;
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({
            ok: true,
            port: actualPort,
            lanIps,
            primaryLanIp,
            publicIp,
            lanWsUrl: primaryLanIp ? `ws://${primaryLanIp}:${actualPort}` : null,
            publicWsUrl: publicIp ? `ws://${publicIp}:${actualPort}` : null,
            publicWebUrl: cleanPubWeb,
            publicWebWsUrl,
          }));
        });
        return;
      }
      if (cleanUrl === '/api/rejoinable-lobbies') {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        const tokens = (u.searchParams.get('tokens') || '').split(',').map((s) => s.trim()).filter(Boolean);
        const name = u.searchParams.get('name') || '';
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, rooms: lobby.listRejoinableRooms({ tokens, playerName: name }) }));
        return;
      }
      if (cleanUrl === '/api/public-lobbies') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, lobbies: lobby.listPublicLobbies() }));
        return;
      }
      if (cleanUrl === '/api/legal') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          ok: true,
          supportEmail: 'CLIsoftworks@gmail.com',
          termsPath: '/terms.html',
          privacyPath: '/privacy.html',
          deleteDataPath: '/delete-data.html',
          deleteAccountPath: '/delete-account.html',
          termsUrl: 'https://playgogu.web.app/terms.html',
          privacyUrl: 'https://playgogu.web.app/privacy.html',
          deleteDataUrl: 'https://playgogu.web.app/delete-data.html',
          deleteAccountUrl: 'https://playgogu.web.app/delete-account.html',
        }));
        return;
      }
      const legalAliases = {
        '/terms': '/terms.html',
        '/tos': '/terms.html',
        '/privacy': '/privacy.html',
        '/delete-data': '/delete-data.html',
        '/delete-account': '/delete-account.html',
      };
      const relPath = cleanUrl === '/' ? '/index.html' : (legalAliases[cleanUrl] || cleanUrl);
      const fullPath = path.normalize(path.join(WWW_DIR, relPath));
      if (!fullPath.startsWith(WWW_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      fs.readFile(fullPath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });

    const lobby = new GoguLobbyServer();
    lobby.attachToHttpServer(httpServer);

    httpServer.once('error', reject);
    httpServer.listen(port, '0.0.0.0', () => {
      const actualPort = httpServer.address().port;
      resolve({
        httpServer,
        lobby,
        port: actualPort,
        lanIps: getLocalLanAddresses(),
        setPublicWebUrl: (url) => { publicWebUrl = url ? String(url).replace(/\/$/, '') : null; },
        getPublicWebUrl: () => publicWebUrl,
        close: () => lobby.close().then(() => new Promise((r) => httpServer.close(r))),
      });
    });
  });
}

if (require.main === module) {
  const port = parseInt(process.env.GOGU_MOBILE_PORT || '4785', 10);
  startMobileServer(port).then(({ port: p, lanIps }) => {
    console.log(`[Gogu Android / Mobile Server] Local: http://127.0.0.1:${p}`);
    for (const ip of lanIps) {
      console.log(`[Gogu Android / Mobile Server] Open on your Android phone: http://${ip}:${p}`);
    }
  });
}

module.exports = { startMobileServer };
