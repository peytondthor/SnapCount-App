// Minimal Firebase Realtime Database emulator for sync tests.
// Speaks just enough of the REST + SSE dialect SnapCount's sync engine uses:
//   GET  /path.json                (read value)
//   GET  /path.json  (SSE accept)  (stream: initial full "put" then live puts/patches)
//   PUT  /path.json                (set value)
//   POST /path.json                (push child with generated id)
//   PATCH /path.json               (merge children; null deletes)
// Plus two test-only switches:
//   POST /__down   drop all SSE clients and 503 every request (dead Wi-Fi)
//   POST /__up     restore service
const http = require('http');

function createFakeRtdb() {
  const db = {};
  let clients = []; // {segs, res}
  let seq = 0;
  let down = false;

  const segsOf = (url) => url.replace(/\.json.*$/, '').split('/').filter(Boolean);
  const getAt = (segs) => segs.reduce((n, s) => (n && typeof n === 'object' ? n[s] : undefined), db);
  function setAt(segs, val) {
    if (!segs.length) return;
    let n = db;
    for (let i = 0; i < segs.length - 1; i++) {
      if (typeof n[segs[i]] !== 'object' || n[segs[i]] === null) n[segs[i]] = {};
      n = n[segs[i]];
    }
    if (val === null) delete n[segs[segs.length - 1]];
    else n[segs[segs.length - 1]] = val;
  }
  function relPath(watchSegs, changedSegs) {
    if (changedSegs.length < watchSegs.length) return null; // change above watch point: resend all
    for (let i = 0; i < watchSegs.length; i++) if (watchSegs[i] !== changedSegs[i]) return null;
    const rest = changedSegs.slice(watchSegs.length);
    return '/' + rest.join('');
  }
  function broadcast(evt, changedSegs, data) {
    clients = clients.filter((c) => !c.res.writableEnded);
    for (const c of clients) {
      const rel = relPath(c.segs, changedSegs);
      let path, payload;
      if (rel === null) { path = '/'; payload = getAt(c.segs) ?? null; }
      else {
        path = '/' + changedSegs.slice(c.segs.length).join('/');
        if (path === '/') payload = data;
        else payload = data;
      }
      try {
        c.res.write('event: ' + evt + '\n' + 'data: ' + JSON.stringify({ path, data: payload }) + '\n\n');
      } catch (e) {}
    }
  }

  const server = http.createServer((req, res) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,PUT,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.url === '/__down' && req.method === 'POST') {
      down = true;
      for (const c of clients) { try { c.res.destroy(); } catch (e) {} }
      clients = [];
      res.writeHead(200, cors); res.end('down'); return;
    }
    if (req.url === '/__up' && req.method === 'POST') { down = false; res.writeHead(200, cors); res.end('up'); return; }
    if (req.url === '/__tree' && req.method === 'GET') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(db)); return; }
    if (down) { res.writeHead(503, cors); res.end(); return; }

    const segs = segsOf(req.url);
    if (req.method === 'GET' && (req.headers.accept || '').includes('text/event-stream')) {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('retry: 1200\n\n');
      res.write('event: put\ndata: ' + JSON.stringify({ path: '/', data: getAt(segs) ?? null }) + '\n\n');
      clients.push({ segs, res });
      req.on('close', () => { clients = clients.filter((c) => c.res !== res); });
      return;
    }

    let body = '';
    req.on('data', (ch) => { body += ch; });
    req.on('end', () => {
      let parsed = null;
      if (body) { try { parsed = JSON.parse(body); } catch (e) { res.writeHead(400, cors); res.end(); return; } }
      if (req.method === 'GET') {
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify(getAt(segs) ?? null)); return;
      }
      if (req.method === 'PUT') {
        setAt(segs, parsed);
        broadcast('put', segs, parsed);
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(parsed)); return;
      }
      if (req.method === 'POST') {
        const id = '-N' + String(++seq).padStart(6, '0');
        setAt(segs.concat(id), parsed);
        broadcast('put', segs.concat(id), parsed);
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ name: id })); return;
      }
      if (req.method === 'PATCH') {
        for (const [k, v] of Object.entries(parsed || {})) setAt(segs.concat(k), v);
        broadcast('patch', segs, parsed);
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(parsed)); return;
      }
      res.writeHead(405, cors); res.end();
    });
  });
  return server;
}

module.exports = { createFakeRtdb };

if (require.main === module) {
  const port = Number(process.argv[2] || 9871);
  createFakeRtdb().listen(port, '127.0.0.1', () => console.log('fake rtdb on ' + port));
}
