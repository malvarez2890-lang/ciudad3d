/* Relieve (AWS Terrain Tiles, Terrarium, datos abiertos) e imagen aerea (Esri World Imagery) para la zona elegida.
 * Solo navegador. Devuelve objetos que el generador entiende: {h(x,y)} y {tex, rgb(x,y)}. */
(function (root) {
  'use strict';
  const proj = sel => { const lat0 = (sel.s + sel.n) / 2, lon0 = (sel.w + sel.e) / 2, KX = 111320 * Math.cos(lat0 * Math.PI / 180), KY = 110574; return { lat0, lon0, KX, KY, ll: (x, y) => [lat0 + y / KY, lon0 + x / KX], dims: [(sel.w - lon0) * KX, (sel.s - lat0) * KY, (sel.e - lon0) * KX, (sel.n - lat0) * KY] }; };
  const pix = (lat, lon, z) => { const n = 256 * Math.pow(2, z), s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
  async function loadTile(url, tries = 2) {
    let err; for (let i = 0; i < tries; i++) { try { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000); let r; try { r = await fetch(url, { signal: ac.signal }); } finally { clearTimeout(tm); } if (!r.ok) throw new Error('HTTP ' + r.status); return await createImageBitmap(await r.blob()); } catch (e) { err = e; await new Promise(r => setTimeout(r, 400 * (i + 1))); } }
    throw err;
  }
  async function pool(list, n, fn) { const q = list.slice(); await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }

  // ---- relieve
  async function terreno(sel, onProg) {
    const P = proj(sel), z = 14, pad = 60;
    const lo = pix(P.ll(P.dims[0] - pad, P.dims[3] + pad)[0], P.ll(P.dims[0] - pad, P.dims[3] + pad)[1], z), hi = pix(P.ll(P.dims[2] + pad, P.dims[1] - pad)[0], P.ll(P.dims[2] + pad, P.dims[1] - pad)[1], z);
    const tx0 = Math.floor(lo[0] / 256), tx1 = Math.floor(hi[0] / 256), ty0 = Math.floor(lo[1] / 256), ty1 = Math.floor(hi[1] / 256);
    const W = (tx1 - tx0 + 1) * 256, H = (ty1 - ty0 + 1) * 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', { willReadFrequently: true });
    const jobs = []; for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) jobs.push([x, y]); let n = 0;
    await pool(jobs, 4, async ([x, y]) => { const b = await loadTile('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + z + '/' + x + '/' + y + '.png'); cx.drawImage(b, (x - tx0) * 256, (y - ty0) * 256); if (onProg) onProg(++n / jobs.length); });
    const d = cx.getImageData(0, 0, W, H).data, E = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) E[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    const at = (px, py) => { px = Math.max(0, Math.min(W - 1.001, px)); py = Math.max(0, Math.min(H - 1.001, py)); const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0; return (E[y0 * W + x0] * (1 - fx) + E[y0 * W + x0 + 1] * fx) * (1 - fy) + (E[(y0 + 1) * W + x0] * (1 - fx) + E[(y0 + 1) * W + x0 + 1] * fx) * fy; };
    const raw = (x, y) => { const ll = P.ll(x, y), q = pix(ll[0], ll[1], z); return at(q[0] - tx0 * 256, q[1] - ty0 * 256); };
    const h = (x, y) => (raw(x, y) * 2 + raw(x + 8, y) + raw(x - 8, y) + raw(x, y + 8) + raw(x, y - 8)) / 6; // suaviza el ruido de pixel
    const e0 = h(0, 0), rel = (x, y) => h(x, y) - e0;
    return { h: rel, elevCentro: e0 };
  }

  // ---- imagen aerea
  async function imagen(sel, onProg) {
    const P = proj(sel), W0 = P.dims[2] - P.dims[0], H0 = P.dims[3] - P.dims[1];
    let z = 19; const span = zz => { const a = pix(sel.n, sel.w, zz), b = pix(sel.s, sel.e, zz); return [b[0] - a[0], b[1] - a[1]]; };
    while (z > 15 && Math.max(...span(z)) > 3072) z--;
    const a = pix(sel.n, sel.w, z), b = pix(sel.s, sel.e, z), w = Math.round(b[0] - a[0]), h = Math.round(b[1] - a[1]);
    const tx0 = Math.floor(a[0] / 256), tx1 = Math.floor(b[0] / 256), ty0 = Math.floor(a[1] / 256), ty1 = Math.floor(b[1] / 256);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d');
    const jobs = []; for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) jobs.push([x, y]); let n = 0, fail = 0;
    await pool(jobs, 6, async ([x, y]) => { try { const bm = await loadTile('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + z + '/' + y + '/' + x); cx.drawImage(bm, x * 256 - a[0], y * 256 - a[1]); } catch (e) { fail++; } if (onProg) onProg(++n / jobs.length); });
    if (fail > jobs.length * 0.2) throw new Error('No se pudo descargar la imagen aérea (' + fail + ' de ' + jobs.length + ' teselas).');
    const jpg = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.88)).then(bl => bl.arrayBuffer()).then(ab => new Uint8Array(ab));
    const sm = document.createElement('canvas'), sc = Math.min(1, 1200 / Math.max(w, h)); sm.width = Math.round(w * sc); sm.height = Math.round(h * sc); sm.getContext('2d').drawImage(cv, 0, 0, sm.width, sm.height);
    const D = sm.getContext('2d').getImageData(0, 0, sm.width, sm.height).data;
    const rgb = (x, y) => { const px = Math.floor((x - P.dims[0]) / W0 * sm.width), py = Math.floor((P.dims[3] - y) / H0 * sm.height); if (px < 0 || py < 0 || px >= sm.width || py >= sm.height) return null; const i = (py * sm.width + px) * 4; return [D[i], D[i + 1], D[i + 2]]; };
    return { tex: { canvas: cv, jpg }, rgb, zoom: z, px: w + '×' + h };
  }
  root.CiudadGeo = { terreno, imagen };
})(typeof globalThis !== 'undefined' ? globalThis : this);
