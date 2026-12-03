// Shared helpers: the site nav bar and the server clock.
// Sync.now() is the server's clock (the computer running server.js), corrected for this device's clock skew,
// so stamps made on a phone line up with stamps made on the Mac.
'use strict';
(function () {
  const LINKS = [['/timer', 'Timer'], ['/shot-tracker', 'Shot tracker'], ['/shot-tracker-v2', 'Tracker v2'], ['/score', 'Score'], ['/cam', 'Camera'], ['/cam-review', 'Cam review'], ['/split', 'Split screen'], ['/data', 'Logs & data']];
  // inside the split screen (/split shows two pages in frames): no nav bar, and fullscreen is the split page's job
  let embedded = false;
  try { embedded = window.self !== window.top && /^\/split(\.html)?$/.test(window.parent.location.pathname); } catch {}
  if (embedded) document.documentElement.classList.add('embed');
  else {
    const nav = document.createElement('div');
    nav.className = 'sitenav';
    nav.innerHTML = '<a class="home" href="/">BIOBUZZ</a>' + LINKS.map(([href, name]) =>
      `<a href="${href}"${location.pathname === href ? ' aria-current="page"' : ''}>${name}</a>`).join('');
    document.body.prepend(nav);
  }
  // fullscreen this page, or in the split screen the whole split (a click in a frame counts as a click on the split page)
  function toggleFullscreen() {
    if (embedded) return window.parent.postMessage({ biobuzz: 'fullscreen' }, location.origin);
    const r = document.documentElement;
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
      else (r.requestFullscreen || r.webkitRequestFullscreen).call(r)?.catch?.(() => {});
    } catch {}
  }

  let offset = 0;     // serverTime - localTime
  let synced = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function sync() {
    let best = null;
    for (let i = 0; i < 6; i++) {
      try {
        const t0 = performance.now(), w0 = Date.now();
        const j = await (await fetch('/api/time', { cache: 'no-store' })).json();
        const rtt = performance.now() - t0;
        const off = j.now - (w0 + rtt / 2);
        if (!best || rtt < best.rtt) best = { rtt, off };
      } catch {}
      await sleep(120);
    }
    if (best) { offset = Math.round(best.off); synced = true; }   // whole ms: stamps stay integers for join_shots.py
    document.dispatchEvent(new CustomEvent('clocksync', { detail: { offset, synced } }));
  }

  // Opened as a file (no server): fall back to this device's clock.
  if (location.protocol !== 'file:') {
    sync();
    setInterval(sync, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  }

  window.Sync = {
    embedded,
    toggleFullscreen,
    now: () => Date.now() + offset,
    get offset() { return offset; },
    get synced() { return synced; },
  };
})();
