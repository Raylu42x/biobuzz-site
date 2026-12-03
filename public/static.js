// Online (static) version of the site, for GitHub Pages: there is no server, so this file stands in for it inside the
// browser. It answers the pages' /api calls and /events stream from this browser's own storage, so the pages run
// unchanged. Only scripts/build-pages.js adds it to the pages; the real server never loads it.
//   - Everything stays in this browser (localStorage; camera clips in IndexedDB). Nothing is uploaded anywhere.
//   - Getting data out is downloads only: each page's CSV export, and one zip of everything on the Logs & data page.
//   - The timer and lists stay in step between tabs and the two sides of the split screen on this device
//     (BroadcastChannel), but not between devices: that needs the real server.
'use strict';
(function () {
  window.BIOBUZZ_STATIC = true;
  document.documentElement.classList.add('static');
  const style = document.createElement('style');
  style.textContent = '.static .server-only { display: none !important; }';
  document.head.appendChild(style);

  const realFetch = window.fetch.bind(window);
  const RealEventSource = window.EventSource;
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('biobuzz') : null;
  const K = { state: 'bb:state', scores: 'bb:scores', shots: 'bb:camshots', calib: 'bb:calib', logs: 'bb:logs' };
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('storage full?', e); } };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ---- camera clips: too big for localStorage, so IndexedDB --------------------------------------------------------
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('biobuzz', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('clips');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const idb = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('clips', mode), req = fn(tx.objectStore('clips'));
      tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error);
    });
  };
  const clipGet = (id) => idb('readonly', (s) => s.get(id));
  const clipPut = (id, text) => idb('readwrite', (s) => s.put(text, id));
  const clipDel = (id) => idb('readwrite', (s) => s.delete(id));
  const clipAll = async () => {
    const keys = (await idb('readonly', (s) => s.getAllKeys())) || [];
    const out = [];
    for (const k of keys) out.push([k, await clipGet(k)]);
    return out;
  };

  // ---- the match timer (same rules as server.js act()) -------------------------------------------------------------
  const MODES = ['full', 'auto', 'teleop'];
  const blank = { v: 0, team: 'BIOBUZZ', mode: 'full', status: 'idle', base: 0, since: null, events: [] };
  const timerState = () => ({ ...blank, ...get(K.state, {}) });
  function act(a) {
    const s = timerState(), now = Date.now();
    switch (a.type) {
      case 'start': if (s.status === 'idle' || s.status === 'paused') { s.status = 'running'; s.since = now; } break;
      case 'pause': if (s.status === 'running') { s.base += now - s.since; s.since = null; s.status = 'paused'; } break;
      case 'abort':
        if (s.status === 'running' || s.status === 'paused') { if (s.since) s.base += now - s.since; s.since = null; s.status = 'aborted'; }
        break;
      case 'reset': s.status = 'idle'; s.base = 0; s.since = null; break;
      case 'mode': if (s.status !== 'idle' || !MODES.includes(a.mode)) return false; s.mode = a.mode; break;
      case 'addEvent': {
        const name = String(a.name || '').trim().slice(0, 60), at = new Date(a.at);
        if (!name || isNaN(at)) return false;
        s.events.push({ id: Math.random().toString(36).slice(2, 9), name, at: at.toISOString() });
        s.events.sort((x, y) => new Date(x.at) - new Date(y.at));
        break;
      }
      case 'removeEvent': s.events = s.events.filter((e) => e.id !== a.id); break;
      default: return false;
    }
    s.v++;
    put(K.state, s);
    emit('message', { ...s, now: Date.now() });
    return true;
  }

  // ---- /events: a stand-in EventSource, fed locally and from other tabs/frames on this device -----------------------
  const sources = new Set();
  function deliver(type, data) {
    for (const es of sources) es._fire(type, new MessageEvent(type, { data: JSON.stringify(data) }));
  }
  function emit(type, data) {
    deliver(type, data);
    if (chan) chan.postMessage({ type, data });
  }
  if (chan) chan.onmessage = (m) => deliver(m.data.type, m.data.data);

  class LocalEventSource extends EventTarget {
    constructor(url) {
      super();
      this.url = url; this.readyState = 0; this.onopen = this.onmessage = this.onerror = null;
      sources.add(this);
      setTimeout(() => {
        if (this.readyState === 2) return;
        this.readyState = 1;
        this._fire('open', new Event('open'));
        this._fire('message', new MessageEvent('message', { data: JSON.stringify({ ...timerState(), now: Date.now() }) }));
      }, 0);
    }
    _fire(type, ev) {
      if (this.readyState === 2) return;
      this.dispatchEvent(ev);
      const h = this['on' + type];
      if (typeof h === 'function') h.call(this, ev);
    }
    close() { this.readyState = 2; sources.delete(this); }
  }
  window.EventSource = function (url, opts) {
    const u = new URL(url, location.href);
    if (u.origin === location.origin && u.pathname === '/events') return new LocalEventSource(url);
    return new RealEventSource(url, opts);
  };

  // ---- the data, as the files the real server would have in logs/ and data/ ------------------------------------------
  const enc = new TextEncoder();
  async function dataFiles(withClips) {
    const files = [];
    const add = (path, text, modified) => files.push({ path, text, size: enc.encode(text).length, modified: modified || Date.now() });
    for (const [name, f] of Object.entries(get(K.logs, {}))) add('logs/' + name, f.content, f.modified);
    const scores = get(K.scores, []);
    if (scores.length) add('data/scores.json', JSON.stringify(scores, null, 2));
    const shots = get(K.shots, []);
    if (shots.length) add('data/cam/shots.json', JSON.stringify(shots, null, 1));
    const calib = get(K.calib, null);
    if (calib) add('data/cam/calib.json', JSON.stringify(calib, null, 2));
    for (const [id, text] of await clipAll()) {
      if (withClips) add('data/cam/clips/' + id + '.json', text);
      else files.push({ path: 'data/cam/clips/' + id + '.json', size: text.length, modified: Date.now(), skip: true });
    }
    return files;
  }

  // a plain zip (stored, not compressed): small, no libraries
  const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function makeZip(files) {
    const parts = [], central = [];
    let offset = 0;
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const data = enc.encode(f.text), name = enc.encode(f.path), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      parts.push(h, name, data); central.push(c, name);
      offset += 30 + name.length + data.length;
    }
    const cenSize = central.reduce((t, p) => t + p.byteLength, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cenSize, true); e.setUint32(16, offset, true);
    return new Blob([...parts, ...central, e], { type: 'application/zip' });
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  // links to the server's download URLs (Download all, the file list) download from this browser instead
  async function downloadPath(u) {
    if (u.pathname === '/api/export.zip') {
      const files = (await dataFiles(u.searchParams.get('clips') === '1')).filter((f) => !f.skip);
      return download(makeZip(files), `biobuzz-data-${new Date().toISOString().slice(0, 10)}.zip`);
    }
    const m = u.pathname.match(/^\/(?:files\/)?((?:logs|data)\/.+)$/);
    const f = m && (await dataFiles(true)).find((x) => x.path === decodeURIComponent(m[1]));
    if (f) download(new Blob([f.text], { type: 'application/octet-stream' }), f.path.split('/').pop());
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || !/^\/(api\/export\.zip|files\/|logs\/)/.test(u.pathname)) return;
    e.preventDefault();
    downloadPath(u);
  }, true);

  // ---- the /api calls -------------------------------------------------------------------------------------------------
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const EDITABLE = ['outcome', 'miss', 'reviewed', 'deleted', 'spot', 'label', 'note'];
  const LOG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(csv|json|txt)$/;

  async function api(method, u, body) {
    const p = u.pathname;
    if (p === '/api/time') return json({ now: Date.now() });
    if (p === '/api/state') return json({ ...timerState(), now: Date.now() });
    if (p === '/api/action' && method === 'POST') { const ok = act(body || {}); return json({ ok }, ok ? 200 : 400); }
    if (p === '/api/sounds') return json([]);

    if (p === '/api/logs') {
      const logs = get(K.logs, {});
      if (method === 'GET') return json(Object.entries(logs).map(([name, f]) => ({ name, size: enc.encode(f.content).length, modified: f.modified })).sort((a, b) => b.modified - a.modified));
      if (!body || !LOG_RE.test(body.name || '') || typeof body.content !== 'string') return json({ error: 'need name and content' }, 400);
      logs[body.name] = { content: body.content, modified: Date.now() };
      put(K.logs, logs); emit('logs', { name: body.name });
      return json({ ok: true, path: 'logs/' + body.name });
    }

    if (p === '/api/scores') {
      const list = get(K.scores, []);
      if (method === 'GET') return json(list);
      const entry = { ...body, id: newId(), savedAt: new Date().toISOString() };
      list.push(entry); put(K.scores, list); emit('scores', { count: list.length });
      return json(entry);
    }
    let m = p.match(/^\/api\/scores\/([a-z0-9]+)$/);
    if (m && method === 'DELETE') {
      const list = get(K.scores, []).filter((s) => s.id !== m[1]);
      put(K.scores, list); emit('scores', { count: list.length });
      return json({ ok: true });
    }

    if (p === '/api/cam/shots') {
      const list = get(K.shots, []);
      if (method === 'GET') return json(list);
      if (!body || !body.shot) return json({ error: 'need shot' }, 400);
      const shot = { ...body.shot, id: newId(), savedAt: Date.now() };
      shot.hasClip = !!(body.clip && Array.isArray(body.clip.frames) && body.clip.frames.length);
      if (shot.hasClip) { try { await clipPut(shot.id, JSON.stringify(body.clip)); } catch { shot.hasClip = false; } }
      list.push(shot); put(K.shots, list); emit('cam', { id: shot.id });
      return json(shot);
    }
    m = p.match(/^\/api\/cam\/shots\/([a-z0-9]+)$/);
    if (m) {
      let list = get(K.shots, []);
      if (method === 'PATCH') {
        const shot = list.find((s) => s.id === m[1]);
        if (!shot) return json({ error: 'no such shot' }, 404);
        for (const k of EDITABLE) if (body && k in body) shot[k] = body[k];
        put(K.shots, list); emit('cam', { id: shot.id });
        return json(shot);
      }
      if (method === 'DELETE') {
        list = list.filter((s) => s.id !== m[1]); put(K.shots, list); clipDel(m[1]).catch(() => {}); emit('cam', { id: m[1] });
        return json({ ok: true });
      }
    }
    m = p.match(/^\/api\/cam\/clips\/([a-z0-9]+)$/);
    if (m) { const t = await clipGet(m[1]).catch(() => null); return t ? new Response(t, { headers: { 'Content-Type': 'application/json' } }) : json({ error: 'no clip' }, 404); }
    if (p === '/api/cam/calib') {
      if (method === 'GET') return json(get(K.calib, null));
      if (!body || !Array.isArray(body.corners) || body.corners.length !== 5) return json({ error: 'need 5 corners' }, 400);
      put(K.calib, body); return json({ ok: true });
    }

    if (p === '/api/files') {
      const files = (await dataFiles(false)).map(({ path, size, modified }) => ({ path, size, modified }));
      return json({ files, backup: { dir: '', clips: false, fromEnv: false }, local: false });
    }
    if (p === '/api/backup') return json({ error: 'no backup folder in the online version: use Download all' }, 400);
    return json({ error: 'not found' }, 404);
  }

  window.fetch = async function (input, init = {}) {
    const u = new URL(typeof input === 'string' ? input : input.url, location.href);
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (u.origin === location.origin && u.pathname.startsWith('/api/')) {
      let body = null;
      if (init.body) { try { body = JSON.parse(init.body); } catch {} }
      return api(method, u, body);
    }
    if (u.origin === location.origin && u.pathname.startsWith('/sounds/')) return json({ error: 'no sounds online' }, 404);
    return realFetch(input, init);
  };
})();
