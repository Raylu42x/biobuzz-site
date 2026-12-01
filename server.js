// BIOBUZZ team site server. Zero dependencies: node server.js
// Server holds the one true match/event state and pushes it to every
// connected device over SSE; clients correct for clock skew via /api/time.
// Also saves shot logs to ./logs and match scores to ./data/scores.json so they land in this repo, and camera
// shot calls to ./data/cam (shots.json + one clip per shot in clips/, calib.json for the rim corners).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = Number(process.env.PORT) || 8420;
const PIN = process.env.PIN || ''; // optional: require X-Pin for control actions
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const LOGS_DIR = path.join(__dirname, 'logs');
const STATE_FILE = path.join(DATA_DIR, 'timer.json');
const SCORES_FILE = path.join(DATA_DIR, 'scores.json');
const SOUNDS_DIR = path.join(__dirname, 'sounds');
const CAM_DIR = path.join(DATA_DIR, 'cam');
const CLIPS_DIR = path.join(CAM_DIR, 'clips');
const CAM_SHOTS = path.join(CAM_DIR, 'shots.json');
const CAM_CALIB = path.join(CAM_DIR, 'calib.json');
const ID_RE = /^[a-z0-9]{6,20}$/;
const SOUND_RE = /^(start|tick|trans|teleop|endgame|done|abort)\.(wav|mp3|ogg)$/;
const LOG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(csv|json|txt)$/;
const PAGES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/timer': 'timer.html',
  '/shot-tracker': 'shot_tracker.html',
  '/shot-tracker-v2': 'shot_tracker_v2.html',
  '/score': 'score.html',
  '/cam': 'cam.html',
  '/cam-review': 'cam_review.html',
  '/split': 'split.html',
  '/data': 'data.html',
};
const ASSETS = { '/common.css': 'text/css; charset=utf-8', '/sync.js': 'text/javascript; charset=utf-8', '/cell.js': 'text/javascript; charset=utf-8' };

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(LOGS_DIR, { recursive: true });
fs.mkdirSync(CLIPS_DIR, { recursive: true });

const MODES = ['full', 'auto', 'teleop'];

const state = {
  v: 0,
  team: 'BIOBUZZ',
  mode: 'full',      // full = auto + transition + teleop
  status: 'idle',    // idle | running | paused | aborted
  base: 0,           // ms elapsed before the current run segment
  since: null,       // server epoch ms the current run segment began
  events: [],        // [{ id, name, at }] at = ISO string
};

function load() {
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (typeof saved.team === 'string' && saved.team) state.team = saved.team;
    if (MODES.includes(saved.mode)) state.mode = saved.mode;
    if (Array.isArray(saved.events)) state.events = saved.events;
  } catch {}
}

function save() {
  const { team, mode, events } = state;
  fs.writeFile(STATE_FILE, JSON.stringify({ team, mode, events }, null, 2), () => {});
}

function readScores() {
  try { return JSON.parse(fs.readFileSync(SCORES_FILE, 'utf8')); } catch { return []; }
}

function writeScores(list) {
  fs.writeFileSync(SCORES_FILE, JSON.stringify(list, null, 2));
}

function readCamShots() {
  try { return JSON.parse(fs.readFileSync(CAM_SHOTS, 'utf8')); } catch { return []; }
}

function writeCamShots(list) {
  fs.writeFileSync(CAM_SHOTS, JSON.stringify(list, null, 1));
}

// ---- getting the data off this computer ------------------------------------------------------------------------
// Everything worth keeping lives in logs/ and data/. Two ways out:
//   1. /api/export.zip: one zip of both folders, downloadable from any device on the network (the /data page).
//   2. a backup folder (BACKUP_DIR env, or set on the /data page from this computer): after every save the server
//      copies logs/ and data/ into <folder>/BIOBUZZ data/. Point it at a OneDrive / Google Drive / Dropbox folder
//      and the logs reach the cloud with nobody doing anything. It only adds and overwrites, never deletes.
const BACKUP_FILE = path.join(DATA_DIR, 'backup.json');
const zlib = require('zlib');

// every file in logs/ and data/, relative to this folder, with / separators
function listDataFiles(withClips) {
  const out = [];
  const walk = (dir) => {
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      const full = path.join(dir, d.name);
      if (d.name.startsWith('.')) continue;
      if (d.isDirectory()) { if (withClips || full !== CLIPS_DIR) walk(full); continue; }
      if (full === BACKUP_FILE) continue; // that's this computer's setting, not data
      const st = fs.statSync(full);
      out.push({ path: path.relative(__dirname, full).split(path.sep).join('/'), full, size: st.size, modified: st.mtimeMs });
    }
  };
  walk(LOGS_DIR);
  walk(DATA_DIR);
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// a plain zip (deflate), no dependencies; fine for the few MB of logs we have
function makeZip(files) {
  const parts = [], central = [];
  let offset = 0;
  const d = new Date();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const data = fs.readFileSync(f.full);
    const packed = zlib.deflateRawSync(data);
    const name = Buffer.from(f.path, 'utf8');
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(dosTime, 10); head.writeUInt16LE(dosDate, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosTime, 12); cen.writeUInt16LE(dosDate, 14); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(packed.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(offset, 42);
    parts.push(head, name, packed);
    central.push(cen, name);
    offset += head.length + name.length + packed.length;
  }
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cenBuf, end]);
}

function readBackupCfg() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8')); } catch {}
  if (process.env.BACKUP_DIR) cfg.dir = process.env.BACKUP_DIR;
  return { dir: cfg.dir || '', clips: !!cfg.clips, fromEnv: !!process.env.BACKUP_DIR };
}
const backupStatus = { last: null, error: null, files: 0 };
function backupNow() {
  const cfg = readBackupCfg();
  if (!cfg.dir) return backupStatus;
  try {
    if (!fs.existsSync(cfg.dir)) throw new Error(`folder not found: ${cfg.dir} (unplugged drive?)`);
    const dest = path.join(cfg.dir, 'BIOBUZZ data');
    const files = listDataFiles(cfg.clips);
    for (const f of files) {
      const to = path.join(dest, ...f.path.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      let same = false;
      try { const st = fs.statSync(to); same = st.size === f.size && st.mtimeMs >= f.modified; } catch {}
      if (!same) fs.copyFileSync(f.full, to);
    }
    Object.assign(backupStatus, { last: Date.now(), error: null, files: files.length });
  } catch (e) {
    Object.assign(backupStatus, { error: e.message });
  }
  notify('backup', backupStatus);
  return backupStatus;
}
let backupTimer = null;
// called after anything is saved: copy a few seconds later, so a burst of saves is one copy
function scheduleBackup() {
  clearTimeout(backupTimer);
  backupTimer = setTimeout(backupNow, 3000);
}
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

// what a review can change on a camera shot
const CAM_EDITABLE = ['outcome', 'miss', 'reviewed', 'deleted', 'spot', 'label', 'note'];

const clients = new Set();

function publicState() {
  return { ...state, now: Date.now() };
}

function broadcast() {
  state.v++;
  const msg = `data: ${JSON.stringify(publicState())}\n\n`;
  for (const res of clients) res.write(msg);
}

// Named events for things other than the timer, so pages can refresh lists live.
function notify(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

function act(a) {
  const now = Date.now();
  switch (a.type) {
    case 'start':
      if (state.status === 'idle' || state.status === 'paused') {
        state.status = 'running';
        state.since = now;
      }
      break;
    case 'pause':
      if (state.status === 'running') {
        state.base += now - state.since;
        state.since = null;
        state.status = 'paused';
      }
      break;
    case 'abort':
      if (state.status === 'running' || state.status === 'paused') {
        if (state.since) state.base += now - state.since;
        state.since = null;
        state.status = 'aborted';
      }
      break;
    case 'reset':
      state.status = 'idle';
      state.base = 0;
      state.since = null;
      break;
    case 'mode':
      if (state.status !== 'idle' || !MODES.includes(a.mode)) return false;
      state.mode = a.mode;
      save();
      break;
    case 'addEvent': {
      const name = String(a.name || '').trim().slice(0, 60);
      const at = new Date(a.at);
      if (!name || isNaN(at)) return false;
      state.events.push({ id: Math.random().toString(36).slice(2, 9), name, at: at.toISOString() });
      state.events.sort((x, y) => new Date(x.at) - new Date(y.at));
      save();
      break;
    }
    case 'removeEvent':
      state.events = state.events.filter((e) => e.id !== a.id);
      save();
      break;
    default:
      return false;
  }
  broadcast();
  return true;
}

function sendJSON(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req, limit, cb) {
  let body = '';
  req.on('data', (c) => {
    body += c;
    if (body.length > limit) req.destroy();
  });
  req.on('end', () => {
    let j;
    try { j = JSON.parse(body); } catch { return cb(null); }
    cb(j);
  });
}

const pinOk = (req) => !PIN || req.headers['x-pin'] === PIN;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');

  if (req.method === 'GET' && PAGES[url.pathname]) {
    fs.readFile(path.join(PUBLIC_DIR, PAGES[url.pathname]), (err, buf) => {
      if (err) return sendJSON(res, 500, { error: 'page missing' });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
    return;
  }

  if (req.method === 'GET' && ASSETS[url.pathname]) {
    fs.readFile(path.join(PUBLIC_DIR, url.pathname.slice(1)), (err, buf) => {
      if (err) return sendJSON(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': ASSETS[url.pathname], 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
    return;
  }

  // Optional real match sounds: drop start/tick/trans/teleop/endgame/done/abort.(wav|mp3|ogg) in ./sounds
  if (req.method === 'GET' && url.pathname === '/api/sounds') {
    fs.readdir(SOUNDS_DIR, (err, names) => sendJSON(res, 200, (names || []).filter((n) => SOUND_RE.test(n))));
    return;
  }
  const snd = req.method === 'GET' && url.pathname.match(/^\/sounds\/([a-z]+\.(wav|mp3|ogg))$/);
  if (snd) {
    fs.readFile(path.join(SOUNDS_DIR, snd[1]), (err, buf) => {
      if (err) return sendJSON(res, 404, { error: 'no such sound' });
      res.writeHead(200, { 'Content-Type': { wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg' }[snd[2]], 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
    return;
  }

  if (url.pathname === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === 'GET' && url.pathname === '/api/time') {
    return sendJSON(res, 200, { now: Date.now() });
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    return sendJSON(res, 200, publicState());
  }

  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 1000\ndata: ${JSON.stringify(publicState())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/action') {
    if (!pinOk(req)) return sendJSON(res, 403, { error: 'bad pin' });
    readBody(req, 10000, (a) => {
      if (!a) return sendJSON(res, 400, { error: 'bad json' });
      const ok = act(a);
      sendJSON(res, ok ? 200 : 400, { ok });
    });
    return;
  }

  // ---- logs: files in ./logs ------------------------------------------------
  if (req.method === 'GET' && url.pathname === '/api/logs') {
    fs.readdir(LOGS_DIR, (err, names) => {
      const list = (names || []).filter((n) => LOG_RE.test(n)).map((name) => {
        const st = fs.statSync(path.join(LOGS_DIR, name));
        return { name, size: st.size, modified: st.mtimeMs };
      });
      sendJSON(res, 200, list.sort((a, b) => b.modified - a.modified));
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/logs') {
    readBody(req, 5 * 1024 * 1024, (j) => {
      if (!j || !LOG_RE.test(j.name || '') || typeof j.content !== 'string') return sendJSON(res, 400, { error: 'need name (.csv/.json/.txt) and content' });
      fs.writeFile(path.join(LOGS_DIR, j.name), j.content, (err) => {
        if (err) return sendJSON(res, 500, { error: 'could not write' });
        scheduleBackup();
        notify('logs', { name: j.name });
        sendJSON(res, 200, { ok: true, path: 'logs/' + j.name });
      });
    });
    return;
  }

  const logFile = req.method === 'GET' && url.pathname.match(/^\/logs\/(.+)$/);
  if (logFile) {
    const name = decodeURIComponent(logFile[1]);
    if (!LOG_RE.test(name)) return sendJSON(res, 404, { error: 'not found' });
    fs.readFile(path.join(LOGS_DIR, name), (err, buf) => {
      if (err) return sendJSON(res, 404, { error: 'not found' });
      res.writeHead(200, {
        'Content-Type': name.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}"`,
      });
      res.end(buf);
    });
    return;
  }

  // ---- scores: ./data/scores.json -------------------------------------------
  if (req.method === 'GET' && url.pathname === '/api/scores') {
    return sendJSON(res, 200, readScores());
  }

  if (req.method === 'POST' && url.pathname === '/api/scores') {
    readBody(req, 100000, (entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return sendJSON(res, 400, { error: 'bad json' });
      entry.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      entry.savedAt = new Date().toISOString();
      const list = readScores();
      list.push(entry);
      writeScores(list);
      scheduleBackup();
      notify('scores', { count: list.length });
      sendJSON(res, 200, entry);
    });
    return;
  }

  const delScore = req.method === 'DELETE' && url.pathname.match(/^\/api\/scores\/([a-z0-9]+)$/);
  if (delScore) {
    if (!pinOk(req)) return sendJSON(res, 403, { error: 'bad pin' });
    const list = readScores().filter((s) => s.id !== delScore[1]);
    writeScores(list);
    scheduleBackup();
    notify('scores', { count: list.length });
    return sendJSON(res, 200, { ok: true });
  }

  // ---- camera shots: ./data/cam ---------------------------------------------
  if (req.method === 'GET' && url.pathname === '/api/cam/shots') {
    return sendJSON(res, 200, readCamShots());
  }

  if (req.method === 'POST' && url.pathname === '/api/cam/shots') {
    readBody(req, 20 * 1024 * 1024, (j) => {
      if (!j || typeof j.shot !== 'object' || !j.shot) return sendJSON(res, 400, { error: 'need shot' });
      const shot = { ...j.shot, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), savedAt: Date.now() };
      shot.hasClip = !!(j.clip && Array.isArray(j.clip.frames) && j.clip.frames.length);
      const done = () => {
        const list = readCamShots();
        list.push(shot);
        writeCamShots(list);
        scheduleBackup();
        notify('cam', { id: shot.id });
        sendJSON(res, 200, shot);
      };
      if (!shot.hasClip) return done();
      fs.writeFile(path.join(CLIPS_DIR, shot.id + '.json'), JSON.stringify(j.clip), (err) => {
        if (err) shot.hasClip = false;
        done();
      });
    });
    return;
  }

  const camShot = url.pathname.match(/^\/api\/cam\/shots\/([a-z0-9]+)$/);
  if (camShot && req.method === 'PATCH') {
    readBody(req, 10000, (j) => {
      if (!j) return sendJSON(res, 400, { error: 'bad json' });
      const list = readCamShots();
      const shot = list.find((s) => s.id === camShot[1]);
      if (!shot) return sendJSON(res, 404, { error: 'no such shot' });
      for (const k of CAM_EDITABLE) if (k in j) shot[k] = j[k];
      writeCamShots(list);
      scheduleBackup();
      notify('cam', { id: shot.id });
      sendJSON(res, 200, shot);
    });
    return;
  }
  if (camShot && req.method === 'DELETE') {
    if (!pinOk(req)) return sendJSON(res, 403, { error: 'bad pin' });
    writeCamShots(readCamShots().filter((s) => s.id !== camShot[1]));
    fs.unlink(path.join(CLIPS_DIR, camShot[1] + '.json'), () => {});
    scheduleBackup();
    notify('cam', { id: camShot[1] });
    return sendJSON(res, 200, { ok: true });
  }

  const clip = req.method === 'GET' && url.pathname.match(/^\/api\/cam\/clips\/([a-z0-9]+)$/);
  if (clip) {
    if (!ID_RE.test(clip[1])) return sendJSON(res, 404, { error: 'not found' });
    fs.readFile(path.join(CLIPS_DIR, clip[1] + '.json'), (err, buf) => {
      if (err) return sendJSON(res, 404, { error: 'no clip' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' });
      res.end(buf);
    });
    return;
  }

  if (url.pathname === '/api/cam/calib') {
    if (req.method === 'GET') {
      fs.readFile(CAM_CALIB, 'utf8', (err, txt) => sendJSON(res, 200, err ? null : JSON.parse(txt)));
      return;
    }
    if (req.method === 'POST') {
      readBody(req, 100000, (j) => {
        if (!j || !Array.isArray(j.corners) || j.corners.length !== 5) return sendJSON(res, 400, { error: 'need 5 corners' });
        fs.writeFile(CAM_CALIB, JSON.stringify(j, null, 2), () => { scheduleBackup(); sendJSON(res, 200, { ok: true }); });
      });
      return;
    }
  }

  // ---- data export + backup (the /data page) ----------------------------------------------------------------------
  if (req.method === 'GET' && url.pathname === '/api/files') {
    const files = listDataFiles(true).map(({ path: p, size, modified }) => ({ path: p, size, modified }));
    return sendJSON(res, 200, { files, backup: { ...readBackupCfg(), ...backupStatus }, local: isLocal(req) });
  }

  if (req.method === 'GET' && url.pathname === '/api/export.zip') {
    let zip;
    try { zip = makeZip(listDataFiles(url.searchParams.get('clips') === '1')); } catch (e) { return sendJSON(res, 500, { error: e.message }); }
    const day = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': zip.length, 'Cache-Control': 'no-store',
                         'Content-Disposition': `attachment; filename="biobuzz-data-${day}.zip"` });
    return res.end(zip);
  }

  const dataFile = req.method === 'GET' && url.pathname.match(/^\/files\/((?:logs|data)\/[A-Za-z0-9._\/-]+)$/);
  if (dataFile) {
    const f = listDataFiles(true).find((x) => x.path === dataFile[1]);
    if (!f) return sendJSON(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${path.basename(f.full)}"` });
    return fs.createReadStream(f.full).pipe(res);
  }

  if (url.pathname === '/api/backup' && req.method === 'POST') {
    // the folder is on this computer, so only this computer may change it (or press Back up now)
    if (!isLocal(req)) return sendJSON(res, 403, { error: 'change the backup folder on the computer running the site' });
    readBody(req, 10000, (j) => {
      if (!j) return sendJSON(res, 400, { error: 'bad json' });
      if ('dir' in j || 'clips' in j) {
        const cur = readBackupCfg();
        const dir = 'dir' in j ? String(j.dir || '').trim() : cur.dir;
        if (dir && !fs.existsSync(dir)) return sendJSON(res, 400, { error: `no such folder: ${dir}` });
        fs.writeFileSync(BACKUP_FILE, JSON.stringify({ dir, clips: 'clips' in j ? !!j.clips : cur.clips }, null, 2));
      }
      sendJSON(res, 200, { ...readBackupCfg(), ...backupNow() });
    });
    return;
  }

  sendJSON(res, 404, { error: 'not found' });
});

setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 15000);

load();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`BIOBUZZ team site running on port ${PORT}`);
  console.log(`  http://localhost:${PORT}   (this computer)`);
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/^(docker|br-|veth|lo)/.test(name)) continue;
    for (const a of addrs) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:${PORT}   (${name}, other devices)`);
    }
  }
  if (PIN) console.log('  control actions require PIN');
  const b = readBackupCfg();
  if (b.dir) { console.log(`  backing up logs/ and data/ to ${path.join(b.dir, "BIOBUZZ data")}`); backupNow(); }
});
