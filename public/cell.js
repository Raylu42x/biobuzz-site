// CELL geometry shared by the camera pages (/cam, /cam-review).
// The rim is the manual's fig 9-11 "house": flat side 20 in, straight sides 7.61 in, point 14 in from the flat side.
// Coordinates are inches in the opening, centred, y DOWN (SVG style): point at the top = the far rim, flat side at the
// bottom = the near rim (the side the robot shoots from).
// Also: a homography that maps camera pixels to those inches, fitted from the 5 rim corners clicked on the video.
'use strict';
(function () {
  const W = 20, SIDE = 7.61, DEPTH = 14;
  const BALL_R = 2.8;
  const CLOSE_IN = 3, OFF_IN = 9; // past the rim: < 3 in close (probably clipped it), < 9 in off, else way off
  // corners in the order they're clicked during calibration
  const CORNER_NAMES = ['near-left corner', 'near-right corner', 'right shoulder', 'far point', 'left shoulder'];
  const h = W / 2, top = -DEPTH / 2, bot = DEPTH / 2;
  const POLY = [[-h, bot], [h, bot], [h, bot - SIDE], [0, top], [-h, bot - SIDE]];

  const centroid = (p) => p.reduce(([a, b], [x, y]) => [a + x / p.length, b + y / p.length], [0, 0]);
  // each edge: outward normal, offset, and which rim it is
  function edges(p) {
    const [cx, cy] = centroid(p);
    return p.map((a, i) => {
      const b = p[(i + 1) % p.length];
      let nx = b[1] - a[1], ny = a[0] - b[0];
      const len = Math.hypot(nx, ny); nx /= len; ny /= len;
      if (nx * (a[0] - cx) + ny * (a[1] - cy) < 0) { nx = -nx; ny = -ny; }
      const rim = ny < -0.3 ? 'over' : ny > 0.3 ? 'under' : nx < 0 ? 'left' : 'right';
      return { nx, ny, c: nx * a[0] + ny * a[1], rim };
    });
  }
  const EDGES = edges(POLY);
  // inches past the rim (negative = inside) and the nearest rim
  function where(x, y) {
    let d = -Infinity, rim = 'over';
    for (const e of EDGES) { const v = e.nx * x + e.ny * y - e.c; if (v > d) { d = v; rim = e.rim; } }
    return { d, rim };
  }
  const missSize = (d) => (d < CLOSE_IN ? 'close' : d < OFF_IN ? 'off' : 'far');
  // the rim pushed out by k inches
  function grow(k, p = POLY) {
    const e = edges(p);
    return e.map((A, i) => {
      const B = e[(i + e.length - 1) % e.length], ca = A.c + k, cb = B.c + k, det = A.nx * B.ny - A.ny * B.nx;
      return [(ca * B.ny - cb * A.ny) / det, (A.nx * cb - B.nx * ca) / det];
    });
  }
  const pts = (p) => p.map((q) => q.map((v) => v.toFixed(2)).join(',')).join(' ');

  // ---- homography --------------------------------------------------------------------------------------------------
  const mul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  function inv3(m) {
    const [a, b, c] = m[0], [d, e, f] = m[1], [g, hh, i] = m[2];
    const A = e * i - f * hh, B = -(d * i - f * g), C = d * hh - e * g, det = a * A + b * B + c * C;
    return [[A / det, -(b * i - c * hh) / det, (b * f - c * e) / det],
            [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
            [C / det, -(a * hh - b * g) / det, (a * e - b * d) / det]];
  }
  // move the points to mean 0, mean distance sqrt(2): keeps the least-squares fit well conditioned
  function normalizer(P) {
    const [mx, my] = centroid(P);
    const s = Math.SQRT2 / (P.reduce((t, [x, y]) => t + Math.hypot(x - mx, y - my), 0) / P.length || 1);
    return [[s, 0, -s * mx], [0, s, -s * my], [0, 0, 1]];
  }
  const apply = (H, x, y) => {
    const w = H[2][0] * x + H[2][1] * y + H[2][2];
    return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w];
  };
  // least-squares H with H(src[i]) ~ dst[i], 4+ point pairs
  function fitHomography(src, dst) {
    const Ts = normalizer(src), Td = normalizer(dst);
    const s = src.map(([x, y]) => apply(Ts, x, y)), d = dst.map(([x, y]) => apply(Td, x, y));
    const N = Array.from({ length: 8 }, () => new Array(9).fill(0)); // normal equations [A^T A | A^T b]
    const add = (row, rhs) => { for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) N[i][j] += row[i] * row[j]; N[i][8] += row[i] * rhs; } };
    s.forEach(([x, y], k) => {
      const [u, v] = d[k];
      add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
      add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
    });
    for (let c = 0; c < 8; c++) { // Gauss-Jordan with partial pivoting
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(N[r][c]) > Math.abs(N[p][c])) p = r;
      [N[c], N[p]] = [N[p], N[c]];
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = N[r][c] / N[c][c];
        for (let k = c; k < 9; k++) N[r][k] -= f * N[c][k];
      }
    }
    const hv = N.map((r, i) => r[8] / r[i]);
    const Hn = [[hv[0], hv[1], hv[2]], [hv[3], hv[4], hv[5]], [hv[6], hv[7], 1]];
    return mul(inv3(Td), mul(Hn, Ts));
  }
  // camera pixels <-> inches, from the 5 clicked corners (pixels in the same order as POLY)
  function calibration(cornersPx) {
    const toCell = fitHomography(cornersPx, POLY);
    const toPx = inv3(toCell);
    // worst corner error in inches: big = corners clicked in the wrong order or the wrong place
    const err = Math.max(...cornersPx.map(([x, y], i) => { const [u, v] = apply(toCell, x, y); return Math.hypot(u - POLY[i][0], v - POLY[i][1]); }));
    const a = apply(toPx, -h, bot), b = apply(toPx, h, bot);
    return { toCell, toPx, err, pxPerIn: Math.hypot(a[0] - b[0], a[1] - b[1]) / W,
             cell: (x, y) => apply(toCell, x, y), px: (x, y) => apply(toPx, x, y) };
  }

  window.Cell = { W, SIDE, DEPTH, BALL_R, CLOSE_IN, OFF_IN, POLY, CORNER_NAMES, EDGES, where, missSize, grow, pts, calibration };
})();
