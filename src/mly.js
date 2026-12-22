/* Mapillary: descarga de imagenes y objetos del mapa, camara (proyeccion), eleccion de la mejor foto por fachada,
 * rectificacion de fachadas (textura) y color de muro. Navegador (usa fetch, canvas). Z arriba, metros, origen = centro de la zona. */
(function (root) {
  'use strict';
  const API = 'https://graph.mapillary.com';
  let token = '';
  const CAM_H = 2.1; // altura supuesta de la camara sobre el suelo (m)
  const IMG_FIELDS = 'id,computed_compass_angle,compass_angle,captured_at,is_pano,computed_geometry,geometry,camera_type,camera_parameters,width,height,computed_rotation,thumb_1024_url,thumb_2048_url,sequence';

  function setToken(t) { token = (t || '').trim().replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ''); }
  const tokenOk = () => /^MLY\|\d+\|[A-Za-z0-9]+$/.test(token);
  function qs(o) { const p = new URLSearchParams(o); if (token) p.set('access_token', token); return p.toString(); }
  async function getJSON(u, tries = 3) {
    let err;
    for (let i = 0; i < tries; i++) {
      try {
        const r = await fetch(u);
        if (r.ok) return await r.json();
        const t = await r.text(); if (/Invalid OAuth|"code"\s*:\s*190|access token/i.test(t)) throw new Error('TOKEN_INVALIDO'); err = new Error('Mapillary ' + r.status + ': ' + t.slice(0, 200));
        if (r.status === 400 || r.status === 401 || r.status === 403) throw err;
      } catch (e) { err = e; if (/Mapillary 40[013]|TOKEN_INVALIDO/.test(e.message)) throw e; }
      await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
    throw err;
  }
  async function pool(items, n, fn) { let i = 0; const w = []; for (let k = 0; k < n; k++) w.push((async () => { while (i < items.length) { const it = items[i++]; await fn(it); } })()); await Promise.all(w); }

  // ---- imagenes y objetos
  function tiles(b, step) { const out = []; for (let la = b.s; la < b.n; la += step) for (let lo = b.w; lo < b.e; lo += step) out.push({ s: la, n: Math.min(la + step, b.n), w: lo, e: Math.min(lo + step, b.e) }); return out; }
  async function fetchImages(bbox, progress) {
    const out = new Map(); let done = 0, total = 0;
    const one = async (t, depth) => {
      const d = await getJSON(API + '/images?' + qs({ bbox: [t.w, t.s, t.e, t.n].map(v => v.toFixed(6)).join(','), fields: IMG_FIELDS, limit: 2000 }));
      const arr = d.data || [];
      if (arr.length >= 1990 && depth < 3) { const mx = (t.w + t.e) / 2, my = (t.s + t.n) / 2; for (const q of [{ s: t.s, n: my, w: t.w, e: mx }, { s: t.s, n: my, w: mx, e: t.e }, { s: my, n: t.n, w: t.w, e: mx }, { s: my, n: t.n, w: mx, e: t.e }]) await one(q, depth + 1); return; }
      for (const x of arr) out.set(x.id, x);
    };
    const ts = tiles(bbox, 0.004); total = ts.length;
    await pool(ts, 3, async t => { await one(t, 0); done++; progress && progress(done / total); });
    return [...out.values()];
  }
  const FEAT = [
    [/^object--street-light/, 'farol', 3], [/^object--traffic-light--(general-upright|pedestrians)/, 'semaforo', 4], [/^object--bench/, 'banca', 1.2],
    [/^object--trash-can/, 'basurero', 1], [/^object--fire-hydrant/, 'grifo', 1], [/^object--support--utility-pole/, 'poste', 3], [/^object--bike-rack/, 'bici', 1.5],
  ];
  async function fetchFeatures(bbox) {
    const raw = new Map();
    await pool(tiles(bbox, 0.004), 3, async t => {
      const d = await getJSON(API + '/map_features?' + qs({ bbox: [t.w, t.s, t.e, t.n].map(v => v.toFixed(6)).join(','), fields: 'id,object_value,geometry', limit: 2000 }));
      for (const f of d.data || []) raw.set(f.id, f);
    });
    const res = [], counts = {};
    for (const f of raw.values()) {
      const m = FEAT.find(x => x[0].test(f.object_value || '')); if (!m || !f.geometry) continue;
      const [lon, lat] = f.geometry.coordinates;
      const k = m[1], cl = m[2], dx = 111320 * Math.cos(lat * Math.PI / 180);
      if (res.some(r => r.k === k && Math.hypot((r.lon - lon) * dx, (r.lat - lat) * 110574) < cl)) continue; // duplicados de un mismo objeto
      res.push({ k, lat, lon }); counts[k] = (counts[k] || 0) + 1;
    }
    return { items: res, counts };
  }

  // ---- camara
  function rodr(v) {
    const t = Math.hypot(v[0], v[1], v[2]); if (t < 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const k = [v[0] / t, v[1] / t, v[2] / t], c = Math.cos(t), s = Math.sin(t), C = 1 - c;
    return [c + k[0] * k[0] * C, k[0] * k[1] * C - k[2] * s, k[0] * k[2] * C + k[1] * s,
      k[1] * k[0] * C + k[2] * s, c + k[1] * k[1] * C, k[1] * k[2] * C - k[0] * s,
      k[2] * k[0] * C - k[1] * s, k[2] * k[1] * C + k[0] * s, c + k[2] * k[2] * C];
  }
  function makeCam(img, proj) {
    const g = img.computed_geometry || img.geometry; if (!g) return null;
    const type = img.camera_type === 'spherical' || img.is_pano ? 'sph' : img.camera_type === 'perspective' ? 'per' : null; if (!type) return null;
    if (type === 'per' && !(img.camera_parameters && img.camera_parameters.length >= 1)) return null;
    const p = proj(g.coordinates[1], g.coordinates[0]);
    let R;
    if (img.computed_rotation) R = rodr(img.computed_rotation);
    else {
      const th = (img.computed_compass_angle != null ? img.computed_compass_angle : img.compass_angle) * Math.PI / 180, f = [Math.sin(th), Math.cos(th), 0], r = [Math.cos(th), -Math.sin(th), 0];
      R = [r[0], r[1], r[2], 0, 0, -1, f[0], f[1], f[2]];
    }
    const W = img.width || 1024, H = img.height || 576;
    return { id: img.id, x: p[0], y: p[1], z: CAM_H, R, type, f: (img.camera_parameters || [])[0], k1: (img.camera_parameters || [])[1] || 0, k2: (img.camera_parameters || [])[2] || 0, W, H, t: img.captured_at, img, heading: Math.atan2(R[8], R[6]) };
  }
  // devuelve [u,v] normalizado (0..1, v hacia abajo) o null si queda detras de la camara
  function project(cam, X, Y, Z) {
    const dx = X - cam.x, dy = Y - cam.y, dz = Z - cam.z, R = cam.R;
    const xc = R[0] * dx + R[1] * dy + R[2] * dz, yc = R[3] * dx + R[4] * dy + R[5] * dz, zc = R[6] * dx + R[7] * dy + R[8] * dz;
    if (cam.type === 'sph') {
      const lon = Math.atan2(xc, zc), lat = Math.atan2(-yc, Math.hypot(xc, zc));
      return [0.5 + lon / (2 * Math.PI), 0.5 - lat / Math.PI];
    }
    if (zc <= 0.3) return null;
    const xn = xc / zc, yn = yc / zc, r2 = xn * xn + yn * yn, d = 1 + cam.k1 * r2 + cam.k2 * r2 * r2, s = Math.max(cam.W, cam.H);
    return [0.5 + s * cam.f * d * xn / cam.W, 0.5 + s * cam.f * d * yn / cam.H];
  }

  // ---- indice espacial de camaras y oclusion
  class CamIndex {
    constructor(cams) { this.c = 30; this.m = new Map(); for (const cam of cams) { const k = Math.floor(cam.x / 30) + ',' + Math.floor(cam.y / 30); (this.m.get(k) || this.m.set(k, []).get(k)).push(cam); } }
    near(x, y, r) { const out = [], c = this.c; for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) { const a = this.m.get(i + ',' + j); if (a) for (const q of a) if (Math.hypot(q.x - x, q.y - y) <= r) out.push(q); } return out; }
  }
  function segX(a, b, c, d) { const r = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (Math.abs(r) < 1e-12) return false; const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / r, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / r; return t > 0.02 && t < 0.98 && u >= 0 && u <= 1; }
  function blocked(model, selfId, cam, P) { // la linea camara-fachada cruza otro edificio
    for (const o of model.walls) {
      if (o.id === selfId) continue; const r = o.outer;
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const q of r) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
      if (Math.max(cam.x, P[0]) < x0 || Math.min(cam.x, P[0]) > x1 || Math.max(cam.y, P[1]) < y0 || Math.min(cam.y, P[1]) > y1) continue;
      for (let i = 0; i < r.length; i++) if (segX([cam.x, cam.y], P, r[i], r[(i + 1) % r.length])) return true;
    }
    return false;
  }
  const YEAR = 3.15e10;
  // puntuacion de una camara para una fachada (menor = mejor); null si no sirve
  function scoreEdge(model, rec, e, cam, strict) {
    const mx = (e.ax + e.cx) / 2, my = (e.ay + e.cy) / 2, dx = cam.x - mx, dy = cam.y - my, d = Math.hypot(dx, dy);
    if (d < 4 || d > 34) return null;
    const cosf = (e.nx * dx + e.ny * dy) / d; if (cosf < 0.5) return null;
    const top = rec.eave, ptsS = [0.1, 0.3, 0.5, 0.7, 0.9], zs = [0.3, (top - rec.z0) * 0.35, (top - rec.z0) * 0.7, top - 0.3];
    let ok = 0, tot = 0;
    for (const s of ptsS) for (const z of zs) { tot++; const q = project(cam, e.ax + (e.cx - e.ax) * s, e.ay + (e.cy - e.ay) * s, rec.z0 + z); if (q && q[0] > 0.01 && q[0] < 0.99 && q[1] > 0.01 && q[1] < 0.99) ok++; }
    const cover = ok / tot; if (strict && cover < 0.85) return null; if (!strict && cover < 0.3) return null;
    if (cam.type === 'per') { const ang = Math.atan2(-dy, -dx), da = Math.abs(((ang - cam.heading + Math.PI * 3) % (2 * Math.PI)) - Math.PI); if (da > 1.2) return null; }
    for (const s of [0.2, 0.5, 0.8]) if (blocked(model, rec.id, cam, [e.ax + (e.cx - e.ax) * s + e.nx * 0.1, e.ay + (e.cy - e.ay) * s + e.ny * 0.1])) return null;
    const age = Math.max(0, (Date.now() - (cam.t || 0)) / YEAR);
    return d / 18 + (1 - cosf) * 2.5 + age * 0.06 + (cam.type === 'sph' ? 0.6 : 0) + (1 - cover) * 4;
  }
  function bestForEdge(model, idx, rec, e, strict) {
    const mx = (e.ax + e.cx) / 2, my = (e.ay + e.cy) / 2; let best = null;
    for (const cam of idx.near(mx, my, 36)) { const s = scoreEdge(model, rec, e, cam, strict); if (s != null && (!best || s < best.s)) best = { s, cam }; }
    return best;
  }
  // fotos candidatas de un edificio para mostrar en la ficha (varias fachadas, sin exigir encuadre completo)
  function photosFor(model, idx, rec, n) {
    const seen = new Map();
    for (const e of rec.edges) { if (e.covered || e.L < 3) continue; const mx = (e.ax + e.cx) / 2, my = (e.ay + e.cy) / 2;
      for (const cam of idx.near(mx, my, 40)) { const s = scoreEdge(model, rec, e, cam, false); if (s != null && (!seen.has(cam.id) || seen.get(cam.id).s > s)) seen.set(cam.id, { s, cam, edge: e.i }); } }
    const arr = [...seen.values()].sort((a, b) => a.s - b.s), out = [], seqs = new Set();
    for (const a of arr) { const sq = a.cam.img.sequence; if (seqs.has(sq) && out.length < n - 1 && arr.length > n * 2) continue; seqs.add(sq); out.push(a); if (out.length >= n) break; }
    return out;
  }

  root.Mly = { setToken, tokenOk, fetchImages, fetchFeatures, makeCam, project, CamIndex, photosFor, getJSON, API, qs, CAM_H };
})(typeof globalThis !== 'undefined' ? globalThis : this);
