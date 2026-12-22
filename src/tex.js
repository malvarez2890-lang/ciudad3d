/* Texturas procedurales (yeso, ladrillo, asfalto, baldosas, pasto, tejas...) teñidas con el color de cada material.
 * El patrón se calcula una vez por tipo y se tiñe por color; se hornea el color en la textura para que los exportadores
 * (DAE/OBJ/GLB) la usen tal cual. Solo navegador. */
(function (root) {
  'use strict';
  const N = 256, cache = {};
  const hx = h => { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
  let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  function lattice(cx, cy) { const a = new Float32Array(cx * cy); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; }
  const sm = t => t * t * (3 - 2 * t);
  function vnoise(cx, cy) { // ruido de valores periodico (se repite sin costuras)
    const L = lattice(cx, cy), out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) { const fy = y / N * cy, y0 = Math.floor(fy), ty = sm(fy - y0), y1 = (y0 + 1) % cy; for (let x = 0; x < N; x++) { const fx = x / N * cx, x0 = Math.floor(fx), tx = sm(fx - x0), x1 = (x0 + 1) % cx;
      const a = L[y0 * cx + x0], b = L[y0 * cx + x1], c = L[y1 * cx + x0], d = L[y1 * cx + x1]; out[y * N + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty; } }
    return out;
  }
  const mix = (arr, ...terms) => { for (let i = 0; i < N * N; i++) { let v = 0; for (const [f, w] of terms) v += (f[i] - 0.5) * w; arr[i] = v; } return arr; };
  const PAT = {
    yeso() { seed = 11; const p = new Float32Array(N * N), a = vnoise(64, 64), b = vnoise(8, 8), c = vnoise(24, 3), d = vnoise(128, 128); return mix(p, [a, 0.08], [b, 0.09], [c, 0.05], [d, 0.04]).map(v => 1.07 + v); },
    ladrillo() { seed = 21; const p = new Float32Array(N * N), t = vnoise(16, 16), g = vnoise(96, 96), rows = 10, bw = 32, bh = N / rows;
      for (let y = 0; y < N; y++) { const r = Math.floor(y / bh), yy = y - r * bh; for (let x = 0; x < N; x++) { const xo = (x + (r % 2) * bw / 2 + N) % N, xx = xo % bw, br = Math.floor(xo / bw), mortar = yy < 2 || xx < 2;
        const tone = 0.85 + 0.3 * ((Math.sin(br * 12.9 + r * 78.2) * 43758.5) % 1 + 1) % 1 * 0.5 + (t[y * N + x] - 0.5) * 0.15; p[y * N + x] = mortar ? 1.18 + (g[y * N + x] - 0.5) * 0.1 : tone + (g[y * N + x] - 0.5) * 0.12; } } return p; },
    asfalto() { seed = 31; const p = new Float32Array(N * N), a = vnoise(128, 128), b = vnoise(20, 20), c = vnoise(6, 6); return mix(p, [a, 0.20], [b, 0.14], [c, 0.14]).map(v => 1 + v); },
    vereda() { seed = 41; const p = new Float32Array(N * N), a = vnoise(128, 128), b = vnoise(10, 10), s = N / 2;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const gx = x % s, gy = y % s, line = gx < 2 || gy < 2, sl = (Math.floor(x / s) + Math.floor(y / s) * 2) * 0.037, tone = 1 + ((Math.sin(sl * 91.7) * 1000) % 1) * 0.06; p[y * N + x] = (line ? 0.78 : tone) + (a[y * N + x] - 0.5) * 0.12 + (b[y * N + x] - 0.5) * 0.08; } return p; },
    cesped() { seed = 51; const p = new Float32Array(N * N), a = vnoise(128, 128), b = vnoise(40, 40), c = vnoise(10, 10); return mix(p, [a, 0.34], [b, 0.30], [c, 0.30]).map(v => 1 + v); },
    suelo() { seed = 61; const p = new Float32Array(N * N), a = vnoise(128, 128), b = vnoise(14, 14); return mix(p, [a, 0.18], [b, 0.2]).map(v => 1 + v); },
    teja() { seed = 71; const p = new Float32Array(N * N), t = vnoise(12, 12), a = vnoise(96, 96), rows = 12, bh = N / rows;
      for (let y = 0; y < N; y++) { const r = Math.floor(y / bh), yy = (y % bh) / bh; for (let x = 0; x < N; x++) { const xo = (x + (r % 2) * 8) % N, wave = Math.sin(xo / 16 * Math.PI * 2) * 0.05, edge = yy > 0.85 ? 0.78 : 1; p[y * N + x] = edge * (1 + wave) + (t[y * N + x] - 0.5) * 0.22 + (a[y * N + x] - 0.5) * 0.08; } } return p; },
    follaje() { seed = 91; const p = new Float32Array(N * N), a = vnoise(64, 64), b = vnoise(24, 24), c = vnoise(8, 8), d = vnoise(128, 128); return mix(p, [a, 0.34], [b, 0.36], [c, 0.22], [d, 0.2]).map(v => 1 + v); },
    aguja() { seed = 93; const p = new Float32Array(N * N), a = vnoise(110, 90), b = vnoise(30, 26), c = vnoise(6, 6); return mix(p, [a, 0.4], [b, 0.3], [c, 0.2]).map(v => 1 + v); },
    corteza() { seed = 95; const p = new Float32Array(N * N), a = vnoise(36, 3), b = vnoise(90, 8), c = vnoise(12, 12); return mix(p, [a, 0.5], [b, 0.3], [c, 0.2]).map(v => 1 + v); },
    anillos() { seed = 97; const p = new Float32Array(N * N), a = vnoise(40, 4), b = vnoise(100, 100); for (let y = 0; y < N; y++) { const ring = 0.84 + 0.16 * Math.abs(Math.sin(y / N * Math.PI * 16)); for (let x = 0; x < N; x++) p[y * N + x] = ring + (a[y * N + x] - 0.5) * 0.25 + (b[y * N + x] - 0.5) * 0.12; } return p; },
    techo() { seed = 81; const p = new Float32Array(N * N), a = vnoise(128, 128), b = vnoise(18, 18), c = vnoise(5, 5); return mix(p, [a, 0.16], [b, 0.16], [c, 0.14]).map(v => 1 + v); },
  };
  const pattern = k => cache[k] || (cache[k] = PAT[k]());
  function make(kind, hex) {
    const pat = pattern(kind), [r, g, b] = hx(hex), cv = document.createElement('canvas'); cv.width = cv.height = N;
    const cx = cv.getContext('2d'), im = cx.createImageData(N, N), d = im.data;
    for (let i = 0; i < N * N; i++) { const v = pat[i]; d[i * 4] = Math.max(0, Math.min(255, r * v)); d[i * 4 + 1] = Math.max(0, Math.min(255, g * v)); d[i * 4 + 2] = Math.max(0, Math.min(255, b * v)); d[i * 4 + 3] = 255; }
    cx.putImageData(im, 0, 0); return cv;
  }
  function attach(model) { // crea los lienzos de las texturas procedurales que el generador marco en model.proc
    for (const k in (model.proc || {})) { const pr = model.proc[k]; if (model.tex[k]) continue; model.tex[k] = { canvas: make(pr.kind, model.mats[k][0]), baked: true, repeat: true }; }
  }
  async function ensureJpg(model) {
    const ks = Object.keys(model.tex || {}).filter(k => !model.tex[k].jpg && model.tex[k].canvas);
    await Promise.all(ks.map(k => new Promise(res => model.tex[k].canvas.toBlob(async b => { model.tex[k].jpg = new Uint8Array(await b.arrayBuffer()); res(); }, 'image/jpeg', 0.88))));
  }
  root.CiudadTex = { attach, ensureJpg, make };
})(typeof globalThis !== 'undefined' ? globalThis : this);
