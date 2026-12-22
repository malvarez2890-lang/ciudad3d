/* Generador de modelo 3D urbano a partir de datos de OpenStreetMap (formato Overpass "out geom").
 * Sin DOM: corre en el navegador y en Node (para pruebas). Necesita THREE (solo ShapeUtils/Icosahedron) y polygonClipping.
 * Coordenadas del modelo: X este, Y norte, Z arriba, metros, origen = centro de la zona. */
(function (root) {
  'use strict';
  const THREE = root.THREE, PC = root.polygonClipping;

  // ------------------------------------------------------------------ materiales (hex, opacidad)
  const MATS = {
    suelo: ['#bdb8ab', 1], asfalto: ['#46494f', 1], vereda: ['#c9c5bb', 1], cesped: ['#86a85c', 1], agua: ['#6fa8c4', 0.85],
    estacionamiento: ['#6b6e72', 1], cebra: ['#f0f0ea', 1], base_modelo: ['#8d8a82', 1],
    ventana: ['#47657d', 0.55], vitrina: ['#3d5a6e', 0.55], zocalo: ['#8d8579', 1],
    techo: ['#8e8c86', 1], teja: ['#b0573a', 1],
    tronco: ['#6e5842', 1], copa_a: ['#5f8a45', 1], copa_b: ['#4f7a3c', 1], copa_c: ['#76974f', 1], copa_d: ['#3f6a37', 1],
    poste: ['#3c4146', 1], farol: ['#efe6c4', 1], banca: ['#8a6a46', 1], basurero: ['#3f6b4a', 1], grifo: ['#b3342b', 1], poste_madera: ['#6d5a47', 1], bici: ['#55595e', 1], copa_conifero: ['#2f5a3a', 1], tronco_palma: ['#8a7a64', 1], fronda: ['#5f8f3e', 1], puerta: ['#4a3426', 1], baranda: ['#2e3236', 0.55], losa: ['#b9b4a8', 1],
    tapia: ['#c9c0ae', 1], reja: ['#33373c', 1], seto: ['#4a7437', 1], rueda: ['#222426', 1], vidrio_auto: ['#2d3a45', 0.85],
    auto_a: ['#d9d9d6', 1], auto_b: ['#2f3338', 1], auto_c: ['#8e949b', 1], auto_d: ['#a33a32', 1], auto_e: ['#2f4f7a', 1], auto_f: ['#c9b78a', 1],
    cornisa: ['#d9d3c5', 1], marco: ['#ece7da', 1], linea_amarilla: ['#d9b83a', 1], linea_blanca: ['#f0f0ea', 1], cartel: ['#2a5db0', 1], refugio: ['#59636b', 1],
  };
  const WALLS = ['#e8dfcb', '#d9cdb4', '#efe9dc', '#cdbba0', '#d8c9c0', '#c9c3b8', '#e2d3b5', '#bfae94', '#d7d0c4', '#c2a994', '#e7c9a9', '#b7a99a'];
  const CSS_COLORS = { white: '#f2f0ea', grey: '#b3b1ab', gray: '#b3b1ab', red: '#b5483a', brown: '#8d6249', yellow: '#e0cc7a', beige: '#dccfae', orange: '#d98a4e', green: '#8da37a', blue: '#8aa3b8', black: '#4a4a4a', cream: '#efe5c8', pink: '#d9b0a6', tan: '#c9b08b', silver: '#c4c6c8' };

  // ------------------------------------------------------------------ utilidades
  function hash(n) { n = Number(n) % 4294967296; n = ((n ^ 61) ^ (n >>> 16)) >>> 0; n = (n + (n << 3)) >>> 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d) >>> 0; n ^= n >>> 15; return (n >>> 0) / 4294967296; }
  function rng(seed) { let s = (Number(seed) % 4294967296) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  const parseM = v => { if (v == null) return 0; const m = String(v).replace(',', '.').match(/-?[\d.]+/); return m ? parseFloat(m[0]) : 0; };
  const signedArea = r => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  function cleanRing(r) {
    const o = [];
    for (const p of r) { const l = o[o.length - 1]; if (!l || Math.abs(l[0] - p[0]) > 1e-4 || Math.abs(l[1] - p[1]) > 1e-4) o.push(p); }
    while (o.length > 1 && Math.abs(o[0][0] - o[o.length - 1][0]) < 1e-4 && Math.abs(o[0][1] - o[o.length - 1][1]) < 1e-4) o.pop();
    return o;
  }
  const ccw = r => signedArea(r) < 0 ? r.slice().reverse() : r;
  const cw = r => signedArea(r) > 0 ? r.slice().reverse() : r;
  const closed = r => r.concat([r[0]]);
  function pip(x, y, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function centroid(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }

  class MB { constructor() { this.p = []; this.uv = null; } quadUV(a, b, c, d, ua, ub, uc, ud) { if (!this.uv) this.uv = []; this.p.push(...a, ...b, ...c, ...a, ...c, ...d); this.uv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud); } tri(a, b, c) { this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); } quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); } }
  class Model {
    constructor() { this.groups = []; this.mats = Object.assign({}, MATS); this.tex = {}; this.buildings = []; }
    group(cat, name) { const g = { cat, name, m: {} }; this.groups.push(g); return g; }
    mb(g, mat) { return g.m[mat] || (g.m[mat] = new MB()); }
    triCount() { let n = 0; for (const g of this.groups) for (const k in g.m) n += g.m[k].p.length / 9; return n; }
  }

  // ------------------------------------------------------------------ triangulacion
  function triangulate(outer, holes) {
    const V = a => a.map(p => new THREE.Vector2(p[0], p[1]));
    let f = [];
    try { f = THREE.ShapeUtils.triangulateShape(V(outer), holes.map(V)); } catch (e) { f = []; }
    return { pts: outer.concat(...holes), tris: f };
  }
  function flatTop(mb, outer, holes, z) {
    const t = triangulate(outer, holes);
    for (const [i, j, k] of t.tris) {
      let a = t.pts[i], b = t.pts[j], c = t.pts[k];
      if ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0) { const s = b; b = c; c = s; }
      mb.tri([a[0], a[1], z], [b[0], b[1], z], [c[0], c[1], z]);
    }
  }
  function walls(mb, ring, z0, z1) { // ring CCW => cara hacia afuera; anillo CW (hueco) => cara hacia el hueco
    for (let i = 0, n = ring.length; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      mb.quad([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]);
    }
  }
  function extrude(mbTop, mbSide, outer, holes, z0, z1) { flatTop(mbTop, outer, holes, z1); walls(mbSide, outer, z0, z1); for (const h of holes) walls(mbSide, h, z0, z1); }

  // MultiPolygon de polygon-clipping -> [{outer,holes}] con orientacion normalizada
  function mpPolys(mp) {
    const out = [];
    for (const poly of mp || []) {
      const outer = cleanRing(poly[0]); if (outer.length < 3 || Math.abs(signedArea(outer)) < 0.05) continue;
      const holes = poly.slice(1).map(cleanRing).filter(h => h.length >= 3 && Math.abs(signedArea(h)) > 0.05);
      out.push({ outer: ccw(outer), holes: holes.map(cw) });
    }
    return out;
  }
  const safe = (fn, fb) => { try { return fn(); } catch (e) { console.warn('poligonos:', e.message || e); return fb; } };
  function unionAll(polys) {
    if (!polys.length) return [];
    let cur = polys, guard = 0;
    while (cur.length > 1 && guard++ < 6) {
      const nxt = [];
      for (let i = 0; i < cur.length; i += 150) {
        const chunk = cur.slice(i, i + 150);
        const r = safe(() => PC.union(...chunk), null);
        if (r) for (const p of r) nxt.push(p); else for (const p of chunk) nxt.push(p);
      }
      if (nxt.length >= cur.length && cur.length < 300) { cur = nxt; break; }
      cur = nxt;
    }
    return safe(() => PC.union(...cur), cur) || [];
  }
  const diff = (a, ...b) => { if (!a.length) return a; const bb = b.filter(x => x && x.length); if (!bb.length) return a; return safe(() => PC.difference(a, ...bb), a); };
  const inter = (a, b) => a.length ? safe(() => PC.intersection(a, b), []) : a;
  const sn = v => Math.round(v * 20) / 20; // ajuste a 5 cm: evita fallos de polygon-clipping por casi-coincidencias
  const snapRing = r => closed(cleanRing(r.map(p => [sn(p[0]), sn(p[1])])));
  const mpOf = (outer, holes) => [snapRing(outer), ...holes.map(snapRing)];
  function circle(p, r, n = 10) { const o = []; for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI; o.push([sn(p[0] + Math.cos(t) * r), sn(p[1] + Math.sin(t) * r)]); } return [closed(o)]; }
  function lineBuffer(pts, w) {
    const h = w / 2, out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-4) continue;
      const nx = -dy / L * h, ny = dx / L * h;
      out.push([closed([[sn(a[0] - nx), sn(a[1] - ny)], [sn(b[0] - nx), sn(b[1] - ny)], [sn(b[0] + nx), sn(b[1] + ny)], [sn(a[0] + nx), sn(a[1] + ny)]])]);
    }
    for (const p of pts) out.push(circle(p, h, 8));
    return out;
  }


  // ------------------------------------------------------------------ subdivision y relieve
  function subdiv(p, maxE) { // triangulos planos [x,y,z]*3 -> biseccion de la arista mas larga (en planta) hasta maxE
    const out = [], st = [], m2 = maxE * maxE;
    for (let i = 0; i < p.length; i += 9) st.push(p.slice(i, i + 9));
    while (st.length) {
      const t = st.pop(), e = [0, 1, 2].map(k => { const a = k * 3, b = ((k + 1) % 3) * 3, dx = t[a] - t[b], dy = t[a + 1] - t[b + 1]; return dx * dx + dy * dy; });
      const k = e[0] >= e[1] && e[0] >= e[2] ? 0 : e[1] >= e[2] ? 1 : 2;
      if (e[k] <= m2) { for (let i = 0; i < 9; i++) out.push(t[i]); continue; }
      const a = k * 3, b = ((k + 1) % 3) * 3, c = ((k + 2) % 3) * 3, mx = (t[a] + t[b]) / 2, my = (t[a + 1] + t[b + 1]) / 2, mz = (t[a + 2] + t[b + 2]) / 2;
      st.push([t[a], t[a + 1], t[a + 2], mx, my, mz, t[c], t[c + 1], t[c + 2]]); st.push([mx, my, mz, t[b], t[b + 1], t[b + 2], t[c], t[c + 1], t[c + 2]]);
    }
    return out;
  }
  const GROUND_CATS = new Set(['Suelo', 'Calles_y_veredas']);
  function terrainify(model, hf, K, dims) {
    const H = (x, y) => K * hf.h(x, y);
    let zmin = 1e9, zmax = -1e9;
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) { const v = H(dims[0] + (dims[2] - dims[0]) * i / 24, dims[1] + (dims[3] - dims[1]) * j / 24); if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
    for (const g of model.groups) {
      if (GROUND_CATS.has(g.cat)) {
        for (const k in g.m) { const mb = g.m[k]; if (!mb.p.length) continue; const p = mb.p = subdiv(mb.p, 8), dz = k === 'suelo' ? -0.35 : 0;
          for (let i = 0; i < p.length; i += 3) { if (p[i + 2] <= -2.99) p[i + 2] = zmin - 3; else p[i + 2] += H(p[i], p[i + 1]) + dz; } }
      } else if (g.cat === 'Edificios') { // la cubierta se apoya en el punto mas alto de la huella; la base de los muros sigue al terreno (sin huecos ni muros enterrados)
        let m = -1e9; for (const k in g.m) { const p = g.m[k].p; for (let i = 0; i < p.length; i += 3) { if (p[i + 2] > 0.01) continue; const v = H(p[i], p[i + 1]); if (v > m) m = v; } }
        if (m < -1e8) for (const k in g.m) { const p = g.m[k].p; for (let i = 0; i < p.length; i += 3) { const v = H(p[i], p[i + 1]); if (v > m) m = v; } }
        if (m > -1e8) for (const k in g.m) { const p = g.m[k].p; for (let i = 0; i < p.length; i += 3) { if (p[i + 2] < 0.01) p[i + 2] = H(p[i], p[i + 1]) - 0.15; else p[i + 2] += m; } }
      } else {
        for (const k in g.m) { const p = g.m[k].p; for (let i = 0; i < p.length; i += 3) p[i + 2] += H(p[i], p[i + 1]); }
      }
    }
    return { zmin, zmax };
  }

  // UV por triangulo (proyeccion de caja): suelos y techos en planta, muros a lo largo del muro. Para texturas procedurales.
  const PROC = { tronco: ['corteza', 1.2], tronco_palma: ['anillos', 1.4], copa_conifero: ['aguja', 2], fronda: ['aguja', 2], asfalto: ['asfalto', 6], vereda: ['vereda', 4], cesped: ['cesped', 5], suelo: ['suelo', 6], estacionamiento: ['asfalto', 6], techo: ['techo', 4], teja: ['teja', 3], tapia: ['yeso', 3], seto: ['follaje', 1.6] };
  function procOf(k) { if (PROC[k]) return PROC[k]; if (k.startsWith('muro_')) return [k === 'muro_a5573e' ? 'ladrillo' : 'yeso', 3]; if (k.startsWith('techo_')) return ['techo', 4]; if (k.startsWith('copa_')) return ['follaje', 2.4]; return null; }
  function boxUV(mb, sc) {
    const p = mb.p, uv = new Array(p.length / 3 * 2);
    for (let i = 0; i < p.length; i += 9) {
      const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (let k = 0; k < 3; k++) { const x = p[i + k * 3], y = p[i + k * 3 + 1], z = p[i + k * 3 + 2], o = (i / 3 + k) * 2;
        if (Math.abs(nz) > 0.55) { uv[o] = x / sc; uv[o + 1] = y / sc; }
        else { const h = Math.hypot(nx, ny) || 1; uv[o] = (x * (-ny / h) + y * (nx / h)) / sc; uv[o + 1] = z / sc; } }
    }
    mb.uv = uv;
  }
  function procUV(model) {
    model.proc = {};
    for (const g of model.groups) for (const k in g.m) { const pr = procOf(k), mb = g.m[k]; if (!pr || !mb.p.length || mb.uv) continue; if (!model.mats[k]) continue; boxUV(mb, pr[1]); model.proc[k] = { kind: pr[0] }; }
  }
  const SAT_MATS = ['suelo', 'asfalto', 'vereda', 'cesped', 'estacionamiento'];
  function drape(model, img, dims) { // une el suelo en un solo material con la foto aerea (UV por posicion)
    const W = dims[2] - dims[0], Hh = dims[3] - dims[1];
    for (const g of model.groups) {
      if (!GROUND_CATS.has(g.cat)) continue;
      const mb = new MB(); mb.uv = []; let any = false;
      for (const k of SAT_MATS) { const m = g.m[k]; if (!m || !m.p.length) continue; any = true; const p = m.p; mb.p = mb.p.concat(p); for (let i = 0; i < p.length; i += 3) mb.uv.push((p[i] - dims[0]) / W, (p[i + 1] - dims[1]) / Hh); delete g.m[k]; }
      if (any) g.m.satelite = mb;
    }
    model.mats.satelite = ['#ffffff', 1]; model.tex.satelite = img.tex;
  }

  // ------------------------------------------------------------------ OSM -> geometria local
  function makeProj(bbox) {
    const lat0 = (bbox.s + bbox.n) / 2, lon0 = (bbox.w + bbox.e) / 2;
    const KX = 111320 * Math.cos(lat0 * Math.PI / 180), KY = 110574;
    const proj = (lat, lon) => [(lon - lon0) * KX, (lat - lat0) * KY];
    const xmin = (bbox.w - lon0) * KX, xmax = (bbox.e - lon0) * KX, ymin = (bbox.s - lat0) * KY, ymax = (bbox.n - lat0) * KY;
    return { proj, lat0, lon0, xmin, xmax, ymin, ymax };
  }
  const geomPts = (P, g) => g.map(q => P.proj(q.lat, q.lon));

  function stitch(P, ways) { // une vias abiertas en anillos cerrados (relaciones multipoligono)
    const segs = ways.map(w => w.geometry.map(q => [q.lat, q.lon])).filter(s => s.length > 1);
    const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
    const rings = [];
    while (segs.length) {
      let cur = segs.pop().slice(), guard = 0;
      while (key(cur[0]) !== key(cur[cur.length - 1]) && guard++ < 500) {
        const end = key(cur[cur.length - 1]); let found = -1, rev = false;
        for (let i = 0; i < segs.length; i++) { if (key(segs[i][0]) === end) { found = i; break; } if (key(segs[i][segs[i].length - 1]) === end) { found = i; rev = true; break; } }
        if (found < 0) break;
        const s = segs.splice(found, 1)[0]; if (rev) s.reverse();
        cur = cur.concat(s.slice(1));
      }
      if (cur.length > 3 && key(cur[0]) === key(cur[cur.length - 1])) rings.push(cur.map(q => P.proj(q[0], q[1])));
    }
    return rings;
  }
  function relationPolys(P, rel) { // [{outer,holes}] en coordenadas locales
    const outers = stitch(P, (rel.members || []).filter(m => m.type === 'way' && m.geometry && (m.role === 'outer' || m.role === '')));
    const inners = stitch(P, (rel.members || []).filter(m => m.type === 'way' && m.geometry && m.role === 'inner'));
    return outers.map(o => { const oo = cleanRing(o); return { outer: oo, holes: inners.map(cleanRing).filter(h => h.length > 2 && pip(h[0][0], h[0][1], oo)) }; }).filter(p => p.outer.length > 2);
  }

  // ------------------------------------------------------------------ edificios
  const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'residential', 'cabin']);
  const LOW = new Set(['garage', 'garages', 'shed', 'roof', 'carport', 'kiosk', 'hut', 'service', 'container', 'greenhouse']);
  const COMM = new Set(['commercial', 'retail', 'office', 'hotel', 'supermarket', 'kiosk']);
  function minRect(ring) { // rectangulo de area minima (calibres rotativos sobre el casco convexo simple)
    const pts = ring.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const hull = lo.slice(0, -1).concat(up.slice(0, -1));
    let best = null;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const p of hull) { const u = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy, v = -(p[0] - a[0]) * uy + (p[1] - a[1]) * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const area = (u1 - u0) * (v1 - v0);
      if (!best || area < best.area) best = { area, ux, uy, a, u0, u1, v0, v1 };
    }
    return best;
  }
  function pickColor(tags, id) {
    let c = tags['building:colour'] || tags['colour'];
    if (c) { c = String(c).toLowerCase(); if (/^#[0-9a-f]{6}$/.test(c)) return c; if (/^#[0-9a-f]{3}$/.test(c)) return '#' + [...c.slice(1)].map(x => x + x).join(''); if (CSS_COLORS[c]) return CSS_COLORS[c]; }
    const m = tags['building:material'];
    if (m === 'brick') return '#a5573e'; if (m === 'concrete') return '#bdbab3'; if (m === 'wood') return '#b08a5e'; if (m === 'glass') return '#8fb0c4'; if (m === 'metal') return '#a9adb0';
    return WALLS[Math.floor(hash(id) * WALLS.length) % WALLS.length];
  }
  function sizeOf(tags, id, area) {
    const type = tags.building; const r = hash(id);
    let h = parseM(tags.height), lv = parseFloat(tags['building:levels']) || 0, est = false;
    if (!h && lv) h = 3.6 + (lv - 1) * 3.1;
    if (!h) {
      est = true;
      if (type === 'church' || type === 'cathedral' || type === 'chapel') { h = type === 'chapel' ? 8 : 16; lv = 2; }
      else {
        if (HOUSE.has(type) && area < 300) lv = 1 + (r > 0.55 ? 1 : 0);
        else if (LOW.has(type)) lv = 1;
        else if (type === 'apartments' || type === 'dormitory') lv = 4 + Math.floor(r * 5);
        else if (COMM.has(type) || ['civic', 'public', 'government', 'university', 'school', 'hospital'].includes(type)) lv = 3 + Math.floor(r * 3);
        else lv = area < 150 ? 1 + Math.floor(r * 2) : 2 + Math.floor(r * 3);
        h = 3.6 + (lv - 1) * 3.1;
      }
    }
    if (!lv) lv = Math.max(1, Math.round((h - 3.6) / 3.1) + 1);
    return { h, lv: Math.min(lv, 60), est };
  }

  class Grid { // indice espacial simple de poligonos de edificio
    constructor(cell = 25) { this.c = cell; this.m = new Map(); }
    add(item, bb) { for (let i = Math.floor(bb[0] / this.c); i <= Math.floor(bb[2] / this.c); i++) for (let j = Math.floor(bb[1] / this.c); j <= Math.floor(bb[3] / this.c); j++) { const k = i + ',' + j; (this.m.get(k) || this.m.set(k, []).get(k)).push(item); } }
    at(x, y) { return this.m.get(Math.floor(x / this.c) + ',' + Math.floor(y / this.c)) || []; }
  }

  function roofFromImage(img, outer) { // color de cubierta: percentil 60 por canal de la foto aerea dentro de la huella (sin bordes)
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of outer) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    const step = Math.max(1.2, Math.sqrt((x1 - x0) * (y1 - y0) / 120)), R = [], G = [], B = [];
    const edgeD = (x, y) => { let d = 1e18; for (let i = 0, n = outer.length; i < n; i++) { const a = outer[i], c = outer[(i + 1) % n], dx = c[0] - a[0], dy = c[1] - a[1], L2 = dx * dx + dy * dy || 1e-9; let t = ((x - a[0]) * dx + (y - a[1]) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = x - a[0] - dx * t, ey = y - a[1] - dy * t; d = Math.min(d, ex * ex + ey * ey); } return Math.sqrt(d); };
    for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) { if (!pip(x, y, outer) || edgeD(x, y) < 1.3) continue; const c = img.rgb(x, y); if (c) { R.push(c[0]); G.push(c[1]); B.push(c[2]); } }
    if (R.length < 3) { const c0 = centroid(outer), c = img.rgb(c0[0], c0[1]); if (!c) return null; R.push(c[0]); G.push(c[1]); B.push(c[2]); }
    const q = a => { a.sort((u, v) => u - v); return a[Math.min(a.length - 1, Math.floor(a.length * 0.6))]; };
    const f = v => Math.max(0, Math.min(255, Math.round(v / 12) * 12)).toString(16).padStart(2, '0');
    return '#' + f(q(R)) + f(q(G)) + f(q(B));
  }
  function buildBuilding(model, b, opts, grid, stats) {
    const { outer, holes, tags, id } = b;
    const area = Math.abs(signedArea(outer));
    const ov = (opts.ajustes && opts.ajustes[id]) || {};
    let { h, lv, est } = sizeOf(tags, id, area);
    if (ov.altura > 0) { h = +ov.altura; est = false; lv = ov.niveles > 0 ? +ov.niveles : Math.max(1, Math.round((h - 3.6) / 3.1) + 1); }
    else if (ov.niveles > 0) { lv = Math.round(ov.niveles); h = 3.6 + (lv - 1) * 3.1; est = false; }
    const type = tags.building;
    const minh = parseM(tags.min_height);
    const okHex = c => /^#[0-9a-fA-F]{6}$/.test(c || '');
    const wall = okHex(ov.color) ? ov.color.toLowerCase() : pickColor(tags, id);
    const name = 'Edif_' + (tags.name ? tags.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : 'sin_nombre').replace(/[^A-Za-z0-9]+/g, '_').slice(0, 34) + '_' + id;
    const grp = model.group('Edificios', name);
    const matWall = 'muro_' + wall.slice(1);
    if (!model.mats[matWall]) model.mats[matWall] = [wall, 1];
    const MW = model.mb(grp, matWall);
    const z0 = minh;
    // forma del techo
    const rs = tags['roof:shape'];
    let gable = false;
    const RKMAP = { hipped: 'hip', 'half-hipped': 'hip', pyramidal: 'pyr', dome: 'dome', onion: 'dome', round: 'dome', mansard: 'mansard', skillion: 'skill', lean_to: 'skill' };
    const OVMAP = { cuatro_aguas: 'hip', piramidal: 'pyr', cupula: 'dome', mansarda: 'mansard', un_agua: 'skill' };
    let rk = null;
    if (opts.detalles !== false) { if (ov.techo) rk = OVMAP[ov.techo] || null; else if (rs && RKMAP[rs]) rk = RKMAP[rs]; }
    if (rk && (area > 2500 || h < 3.2)) rk = null;
    if (rk) gable = false;
    else if (rs && ['gabled', 'hipped', 'gambrel', 'pitched', 'half-hipped', 'saltbox'].includes(rs)) gable = area < 900 && lv <= 4;
    else if (!rs && HOUSE.has(type) && area < 260 && lv <= 2 && !tags.height) gable = true;
    else if (!rs && opts.detalles !== false && (type === 'church' || type === 'chapel' || type === 'cathedral') && area < 1400) gable = true;
    if (rs === 'flat') gable = false;
    if (ov.techo === 'plano') gable = false; else if (ov.techo === 'dos_aguas') gable = area < 1500;
    if (rk) gable = false;
    let rise = 0, eave = h, R = null;
    if (gable) {
      R = minRect(outer); const s = (R.v1 - R.v0) / 2;
      rise = Math.min(parseM(tags['roof:height']) || Math.min(s * 0.45, 3.4), Math.max(h - 2.5, 0.8));
      eave = h - rise;
      if (s < 1.2 || rise < 0.5) { gable = false; eave = h; rise = 0; }
    }
    let hw = 0;
    if (rk) {
      R = minRect(outer); hw = (R.v1 - R.v0) / 2; const hr = parseM(tags['roof:height']);
      const r0 = rk === 'hip' ? Math.min(hw * 0.55, 3.8) : rk === 'pyr' ? Math.min(hw * 0.9, 5) : rk === 'dome' ? Math.min(hw * 0.85, 6) : rk === 'mansard' ? Math.min(3.0, hw * 0.6) : Math.min(2.6, hw * 0.3 + 0.5);
      rise = Math.min(hr || r0, Math.max(h - 2.5, 0.8)); eave = h - rise;
      if (hw < 1.2 || rise < 0.4) { rk = null; rise = 0; eave = h; }
    }
    const vOf = p => -((p[0] - R.a[0]) * R.uy) + (p[1] - R.a[1]) * R.ux; // coordenada transversal al caballete
    const skZ = p => eave + rise * (vOf(p) - R.v0) / Math.max(R.v1 - R.v0, 0.1);
    const topZ = p => rk === 'skill' ? skZ(p) : (rk ? eave : h);
    const sMid = gable ? (R.v0 + R.v1) / 2 : 0, sHalf = gable ? (R.v1 - R.v0) / 2 : 1;
    const zRoof = p => eave + rise * Math.max(0, 1 - Math.abs(vOf(p) - sMid) / sHalf);
    // fachadas con vanos hundidos: solo bordes libres (no medianeras) de edificios sin caballete ni un agua
    const det0 = opts.detalles !== false, covArr = [], panelEdge = [];
    for (let i = 0, n = outer.length; i < n; i++) {
      const a = outer[i], c = outer[(i + 1) % n], dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy) || 1e-9, nx = dy / L, ny = -dx / L;
      const mx = (a[0] + c[0]) / 2 + nx * 0.6, my = (a[1] + c[1]) / 2 + ny * 0.6; let cv = false;
      for (const o of grid.at(mx, my)) if (o.id !== id && pip(mx, my, o.outer)) { cv = true; break; }
      covArr.push(cv); panelEdge.push(det0 && opts.fachadas !== false && opts.ventanas !== false && ov.ventanas !== false && area < 9000 && !gable && rk !== 'skill' && !cv && L >= 2.6 && !((opts.texturas && opts.texturas[id]) || {})[i]);
    }
    // muros
    const rings = [outer].concat(holes);
    for (const ring of rings) {
      for (let i = 0, n = ring.length; i < n; i++) {
        const a = ring[i], c = ring[(i + 1) % n];
        if (ring === outer && panelEdge[i]) continue;
        if (!gable) { MW.quad([a[0], a[1], z0], [c[0], c[1], z0], [c[0], c[1], topZ(c)], [a[0], a[1], topZ(a)]); continue; }
        const va = vOf(a) - sMid, vc = vOf(c) - sMid, pts = [a];
        if (va * vc < 0) { const t = va / (va - vc); pts.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]); }
        pts.push(c);
        for (let k = 0; k < pts.length - 1; k++) {
          const p = pts[k], q = pts[k + 1], zp = zRoof(p), zq = zRoof(q);
          MW.quad([p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], zq], [p[0], p[1], zp]);
        }
      }
    }
    // techo
    let roofMat = (gable || rk) ? 'teja' : 'techo';
    if (okHex(ov.color_techo)) { roofMat = 'techo_' + ov.color_techo.slice(1).toLowerCase(); if (!model.mats[roofMat]) model.mats[roofMat] = [ov.color_techo.toLowerCase(), 1]; }
    else if (opts.imagen && opts.imagen.rgb) { const c = roofFromImage(opts.imagen, outer); if (c) { roofMat = 'techo_' + c.slice(1); if (!model.mats[roofMat]) model.mats[roofMat] = [c, 1]; } }
    const MR = model.mb(grp, roofMat);
    if (rk === 'skill') { const t = triangulate(outer, holes); for (const [i, j, k] of t.tris) { let a = t.pts[i], b = t.pts[j], c = t.pts[k]; if ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0) { const q = b; b = c; c = q; } MR.tri([a[0], a[1], skZ(a)], [b[0], b[1], skZ(b)], [c[0], c[1], skZ(c)]); } }
    else if (rk) {
      const rings = [outer].concat(holes), Dm = rk === 'mansard' ? Math.min(3.0, hw * 0.6) : hw;
      const dist = (x, y) => { let d = 1e18; for (const r of rings) for (let i = 0, n = r.length; i < n; i++) { const a = r[i], c = r[(i + 1) % n], dx = c[0] - a[0], dy = c[1] - a[1], L2 = dx * dx + dy * dy || 1e-9; let t = ((x - a[0]) * dx + (y - a[1]) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = x - a[0] - dx * t, ey = y - a[1] - dy * t, q = ex * ex + ey * ey; if (q < d) d = q; } return Math.sqrt(d); };
      const zr = (x, y) => { const t = Math.min(1, dist(x, y) / Dm); return eave + rise * (rk === 'dome' ? Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t))) : t); };
      const t0 = triangulate(outer, holes), flat = [];
      for (const [i, j, k] of t0.tris) { let a = t0.pts[i], b = t0.pts[j], c = t0.pts[k]; if ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0) { const q = b; b = c; c = q; } flat.push(a[0], a[1], 0, b[0], b[1], 0, c[0], c[1], 0); }
      const sd = subdiv(flat, rk === 'dome' ? 1.0 : 1.4);
      for (let i = 0; i < sd.length; i += 9) MR.tri([sd[i], sd[i + 1], zr(sd[i], sd[i + 1])], [sd[i + 3], sd[i + 4], zr(sd[i + 3], sd[i + 4])], [sd[i + 6], sd[i + 7], zr(sd[i + 6], sd[i + 7])]);
    }
    else if (!gable) {
      flatTop(MR, outer, holes, h);
      if (opts.detalles !== false && area < 6000 && lv >= 2) { // pretil
        const pts = outer.concat([outer[0]]), polys = unionAll(lineBuffer(pts, 0.45)); const pretilMat = 'pretil_' + wall.slice(1); if (!model.mats[pretilMat]) model.mats[pretilMat] = [wall, 1]; const MPt = model.mb(grp, pretilMat);
        for (const pp of mpPolys(polys)) extrude(MPt, MPt, pp.outer, pp.holes, h, h + 0.5);
      }
    }
    else {
      const t = triangulate(outer, holes);
      const split = (A, B, C) => { // divide un triangulo por el plano del caballete
        const f = [vOf(A) - sMid, vOf(B) - sMid, vOf(C) - sMid];
        const pos = f.filter(x => x > 1e-6).length, neg = f.filter(x => x < -1e-6).length;
        if (!(pos && neg)) return [[A, B, C]];
        const P = [A, B, C], out = [];
        const ip = (i, j) => { const tt = f[i] / (f[i] - f[j]); return [P[i][0] + (P[j][0] - P[i][0]) * tt, P[i][1] + (P[j][1] - P[i][1]) * tt]; };
        // vertice aislado = el unico de signo distinto a los otros dos
        let iso = -1;
        for (let i = 0; i < 3; i++) { const o = [0, 1, 2].filter(x => x !== i); if (Math.sign(f[i]) !== Math.sign(f[o[0]]) && Math.sign(f[o[0]]) === Math.sign(f[o[1]]) && Math.abs(f[i]) > 1e-6) { iso = i; break; } }
        if (iso < 0) { // un vertice sobre el plano: dividir por el lado opuesto
          const z = f.findIndex(x => Math.abs(x) <= 1e-6); const o = [0, 1, 2].filter(x => x !== z);
          if (Math.sign(f[o[0]]) === Math.sign(f[o[1]])) return [[A, B, C]];
          const m = ip(o[0], o[1]); return [[P[z], P[o[0]], m], [P[z], m, P[o[1]]]];
        }
        const o = [0, 1, 2].filter(x => x !== iso), m1 = ip(iso, o[0]), m2 = ip(iso, o[1]);
        out.push([P[iso], m1, m2]); out.push([P[o[0]], P[o[1]], m2]); out.push([P[o[0]], m2, m1]);
        return out.map(tr => tr);
      };
      for (const [i, j, k] of t.tris) {
        for (const tr of split(t.pts[i], t.pts[j], t.pts[k])) {
          let [a, b, c] = tr;
          if ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0) { const s = b; b = c; c = s; }
          MR.tri([a[0], a[1], zRoof(a)], [b[0], b[1], zRoof(b)], [c[0], c[1], zRoof(c)]);
        }
      }
    }
    stats.edificios++; if (est) stats.estimados++;
    // detalles de fachada
    const rec = { id, name: tags.name || '', tipo: type || '', dir: [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' '), outer, z0, eave, h, lv, est, wall, gable: gable || !!rk, ov: !!Object.keys(ov).length, edges: [] };
    model.buildings.push(rec);
    const texB = (opts.texturas && opts.texturas[id]) || {};
    {
      const shop = ov.comercio !== undefined ? !!ov.comercio : (tags.shop || COMM.has(type) || (type === 'yes' && lv >= 2 && hash(id * 7) > 0.5));
      const nf = Math.max(1, Math.min(lv, Math.floor((eave - z0) / 2.6)));
      const fh = (eave - z0) / nf;
      const MZ = model.mb(grp, 'zocalo'), MG = model.mb(grp, 'ventana'), MV = model.mb(grp, 'vitrina');
      const off = 0.065, det = opts.detalles !== false, MC = det ? model.mb(grp, 'cornisa') : null, MF = det ? model.mb(grp, 'marco') : null;
      // ---- fachada con vanos hundidos, marcos, puertas, rejas, balcones y letreros
      const hB = hash(id * 13 + 5), dm = (pre, hex) => { const k = pre + '_' + hex.slice(1); if (!model.mats[k]) model.mats[k] = [hex, 1]; return k; };
      const DOORS = ['#4a3426', '#2f4a3a', '#3a3f4a', '#6b2f2a', '#5a4630'], SHUT = ['#3f5f48', '#5b4636', '#3d5878', '#e6e0d0', '#6e3b32'], SIGN = ['#b5483a', '#2a5db0', '#d9b83a', '#2f6b4a', '#f0f0ea', '#2b2b2e'];
      const ribbon = (COMM.has(type) || type === 'office') && lv >= 3 && hB > 0.45, shutters = !ribbon && (HOUSE.has(type) || lv <= 2) && hash(id * 3) > 0.45;
      const balc = !ribbon && lv >= 3 && (type === 'apartments' || type === 'residential' || (type === 'yes' && hB > 0.55)) && hash(id * 5 + 1) > 0.4, wScale = 0.85 + hash(id * 7) * 0.45, tallW = hB > 0.62 ? 0.3 : 0;
      let doorDone = false;
      const qd = (mb, a, b, c, d, nx, ny, nz) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; if ((uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz >= 0) mb.quad(a, b, c, d); else mb.quad(d, c, b, a); };
      function panelFacade(ei, a, ux, uy, nx, ny, L) {
        const P = (s, z, d = 0) => [a[0] + ux * s + nx * d, a[1] + uy * s + ny * d, z], dd = 0.17;
        const MWp = MW, MGl = MG, MFr = MF, MDo = model.mb(grp, dm('puerta', DOORS[Math.floor(hash(id * 11 + ei) * DOORS.length)]));
        const wp = (s0, s1, za, zb2) => { if (s1 - s0 > 0.02 && zb2 - za > 0.02) qd(MWp, P(s0, za), P(s1, za), P(s1, zb2), P(s0, zb2), nx, ny, 0); };
        const bay = ov.ritmo > 1 ? +ov.ritmo : 3.2 + (hB - 0.5) * 0.8, nb = Math.max(1, Math.floor((L - 1.0) / bay)), step = L / nb, ww = Math.min(1.7, step * 0.5 * wScale + 0.25);
        const doorK = (!doorDone && L >= 4.2 && !shop && hash(id + ei * 7) > 0.35) ? Math.floor(nb / 2) : -1; if (doorK >= 0) doorDone = true;
        const shopHere = shop && L > 4, shutCol = SHUT[Math.floor(hash(id * 17) * SHUT.length)], signCol = SIGN[Math.floor(hash(id * 19 + ei) * SIGN.length)];
        // plinto (zocalo): todo el largo salvo puertas
        { const zh = ov.zocalo > 0 ? +ov.zocalo : 0.9; let cur = 0; const segs = []; if (doorK >= 0) { const s = (doorK + 0.5) * step; segs.push([0, s - 0.6], [s + 0.6, L]); } else segs.push([0, L]);
          for (const [s0, s1] of segs) { if (s1 - s0 > 0.05) qd(MZ, P(s0, z0, 0.02), P(s1, z0, 0.02), P(s1, z0 + zh, 0.02), P(s0, z0 + zh, 0.02), nx, ny, 0); } }
        for (let f = 0; f < nf; f++) {
          const zb = z0 + f * fh, zt = zb + fh, ops = [];
          if (f === 0 && shopHere) ops.push({ s0: 0.6, s1: L - 0.6, z0: zb + 0.9, z1: zb + Math.min(2.9, fh - 0.55), kind: 'shop' });
          else if (ribbon && f >= 1) ops.push({ s0: 0.5, s1: L - 0.5, z0: zb + 0.9, z1: zb + Math.max(1.6, fh - 0.6), kind: 'ribbon' });
          else for (let k = 0; k < nb; k++) {
            const sc = (k + 0.5) * step; const isDoor = f === 0 && k === doorK;
            if (isDoor) { ops.push({ s0: sc - 0.55, s1: sc + 0.55, z0: zb, z1: zb + 2.2, kind: 'door' }); continue; }
            const isB = balc && f >= 1 && k % 2 === (Math.floor(hB * 10) % 2) && sc > 1.6 && sc < L - 1.6;
            const wz0 = zb + (isB ? 0.12 : 0.95), wz1 = zb + Math.min(fh - 0.42, 2.25 + tallW + (isB ? 0.2 : 0)); if (wz1 - wz0 < 0.6) continue;
            ops.push({ s0: sc - ww / 2, s1: sc + ww / 2, z0: wz0, z1: wz1, kind: isB ? 'balcon' : 'win' });
          }
          ops.sort((u, v) => u.s0 - v.s0); let cur = 0, zpiso = zb;
          for (const o of ops) { wp(cur, o.s0, zb, zt); wp(o.s0, o.s1, zb, o.z0); wp(o.s0, o.s1, o.z1, zt); cur = o.s1; } wp(cur, L, zb, zt);
          for (const o of ops) {
            const w = o.s1 - o.s0, dp = o.kind === 'door' ? 0.14 : dd, glassMb = o.kind === 'shop' ? MV : MGl;
            qd(MWp, P(o.s0, o.z0, 0), P(o.s0, o.z0, -dp), P(o.s0, o.z1, -dp), P(o.s0, o.z1, 0), ux, uy, 0);
            qd(MWp, P(o.s1, o.z0, 0), P(o.s1, o.z0, -dp), P(o.s1, o.z1, -dp), P(o.s1, o.z1, 0), -ux, -uy, 0);
            qd(MWp, P(o.s0, o.z1, 0), P(o.s1, o.z1, 0), P(o.s1, o.z1, -dp), P(o.s0, o.z1, -dp), 0, 0, -1);
            if (o.kind === 'door') { qd(MDo, P(o.s0, o.z0, -dp), P(o.s1, o.z0, -dp), P(o.s1, o.z1, -dp), P(o.s0, o.z1, -dp), nx, ny, 0);
              qd(MFr, P(o.s0 - 0.07, o.z1, 0.03), P(o.s1 + 0.07, o.z1, 0.03), P(o.s1 + 0.07, o.z1 + 0.09, 0.03), P(o.s0 - 0.07, o.z1 + 0.09, 0.03), nx, ny, 0); continue; }
            qd(glassMb, P(o.s0, o.z0, -dp), P(o.s1, o.z0, -dp), P(o.s1, o.z1, -dp), P(o.s0, o.z1, -dp), nx, ny, 0);
            qd(MFr, P(o.s0 - 0.05, o.z0, 0.07), P(o.s1 + 0.05, o.z0, 0.07), P(o.s1 + 0.05, o.z0, -dp), P(o.s0 - 0.05, o.z0, -dp), 0, 0, 1); // repisa
            qd(MFr, P(o.s0 - 0.05, o.z0 - 0.08, 0.07), P(o.s1 + 0.05, o.z0 - 0.08, 0.07), P(o.s1 + 0.05, o.z0, 0.07), P(o.s0 - 0.05, o.z0, 0.07), nx, ny, 0);
            if (o.kind === 'win' || o.kind === 'balcon') { // moldura y travesanos
              qd(MFr, P(o.s0 - 0.08, o.z0, 0.03), P(o.s0, o.z0, 0.03), P(o.s0, o.z1 + 0.08, 0.03), P(o.s0 - 0.08, o.z1 + 0.08, 0.03), nx, ny, 0);
              qd(MFr, P(o.s1, o.z0, 0.03), P(o.s1 + 0.08, o.z0, 0.03), P(o.s1 + 0.08, o.z1 + 0.08, 0.03), P(o.s1, o.z1 + 0.08, 0.03), nx, ny, 0);
              qd(MFr, P(o.s0, o.z1, 0.03), P(o.s1, o.z1, 0.03), P(o.s1, o.z1 + 0.08, 0.03), P(o.s0, o.z1 + 0.08, 0.03), nx, ny, 0);
              const mc = (o.s0 + o.s1) / 2; if (w > 1.0) qd(MFr, P(mc - 0.025, o.z0, -dp + 0.02), P(mc + 0.025, o.z0, -dp + 0.02), P(mc + 0.025, o.z1, -dp + 0.02), P(mc - 0.025, o.z1, -dp + 0.02), nx, ny, 0);
              const tz = o.z0 + (o.z1 - o.z0) * 0.62; qd(MFr, P(o.s0, tz - 0.02, -dp + 0.02), P(o.s1, tz - 0.02, -dp + 0.02), P(o.s1, tz + 0.02, -dp + 0.02), P(o.s0, tz + 0.02, -dp + 0.02), nx, ny, 0);
              if (shutters && o.kind === 'win' && step - w > 0.95) { const MS = model.mb(grp, dm('persiana', shutCol)); qd(MS, P(o.s0 - 0.46, o.z0, 0.04), P(o.s0 - 0.04, o.z0, 0.04), P(o.s0 - 0.04, o.z1, 0.04), P(o.s0 - 0.46, o.z1, 0.04), nx, ny, 0); qd(MS, P(o.s1 + 0.04, o.z0, 0.04), P(o.s1 + 0.46, o.z0, 0.04), P(o.s1 + 0.46, o.z1, 0.04), P(o.s1 + 0.04, o.z1, 0.04), nx, ny, 0); }
              if (o.kind === 'balcon') { // losa, baranda
                const sa = o.s0 - 0.45, sb = o.s1 + 0.45, dpt = 1.05, MLo = model.mb(grp, 'losa'), MBa = model.mb(grp, 'baranda'), zt0 = zb, zt1 = zb + 0.12;
                qd(MLo, P(sa, zt1, 0), P(sb, zt1, 0), P(sb, zt1, dpt), P(sa, zt1, dpt), 0, 0, 1); qd(MLo, P(sa, zt0, 0), P(sb, zt0, 0), P(sb, zt0, dpt), P(sa, zt0, dpt), 0, 0, -1); qd(MLo, P(sa, zt0, dpt), P(sb, zt0, dpt), P(sb, zt1, dpt), P(sa, zt1, dpt), nx, ny, 0);
                qd(MBa, P(sa, zt1, dpt - 0.03), P(sb, zt1, dpt - 0.03), P(sb, zt1 + 1.0, dpt - 0.03), P(sa, zt1 + 1.0, dpt - 0.03), nx, ny, 0); qd(MBa, P(sa, zt1, 0), P(sa, zt1, dpt - 0.03), P(sa, zt1 + 1.0, dpt - 0.03), P(sa, zt1 + 1.0, 0), ux, uy, 0); qd(MBa, P(sb, zt1, 0), P(sb, zt1, dpt - 0.03), P(sb, zt1 + 1.0, dpt - 0.03), P(sb, zt1 + 1.0, 0), -ux, -uy, 0);
                qd(MLo, P(sa, zt1 + 1.0, dpt - 0.06), P(sb, zt1 + 1.0, dpt - 0.06), P(sb, zt1 + 1.0, dpt), P(sa, zt1 + 1.0, dpt), 0, 0, 1);
              }
            } else { // vitrina y cinta: travesanos verticales
              const sp = o.kind === 'ribbon' ? 1.8 : 2.4, nm = Math.max(0, Math.floor(w / sp) - 0); for (let m = 1; m <= nm; m++) { const sm = o.s0 + w * m / (nm + 1); qd(MFr, P(sm - 0.03, o.z0, -dp + 0.02), P(sm + 0.03, o.z0, -dp + 0.02), P(sm + 0.03, o.z1, -dp + 0.02), P(sm - 0.03, o.z1, -dp + 0.02), nx, ny, 0); }
              if (o.kind === 'shop' && hash(id * 19 + ei) > 0.3) { const MLt = model.mb(grp, dm('letrero', signCol)); qd(MLt, P(0.5, zb + fh - 0.62, 0.05), P(L - 0.5, zb + fh - 0.62, 0.05), P(L - 0.5, zb + fh - 0.14, 0.05), P(0.5, zb + fh - 0.14, 0.05), nx, ny, 0); }
            }
          }
        }
      }
      for (let i = 0, n = outer.length; i < n; i++) {
        const a = outer[i], c = outer[(i + 1) % n], dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy);
        if (L < 2.6) continue;
        const ux = dx / L, uy = dy / L, nx = uy, ny = -ux;
        const covered = covArr[i];
        rec.edges.push({ i, L, covered, ax: a[0], ay: a[1], cx: c[0], cy: c[1], nx, ny });
        if (covered) continue; // medianera: no hay fachada
        const P = (s, z, d = off) => [a[0] + ux * s + nx * d, a[1] + uy * s + ny * d, z];
        if (texB[i]) {
          const key = 'tex_' + id + '_' + i; model.tex[key] = texB[i]; model.mats[key] = ['#ffffff', 1];
          const MT2 = model.mb(grp, key), T = (s, z) => P(s, z, 0.03);
          MT2.quadUV(T(0, z0), T(L, z0), T(L, eave), T(0, eave), [0, 0], [1, 0], [1, 1], [0, 1]);
          continue;
        }
        if (det && L >= 3 && !rk) { // cornisa bajo el alero
          const zt = gable ? eave : h, zb = zt - 0.3, d1 = 0.16;
          MC.quad(P(-0.1, zb, d1), P(L + 0.1, zb, d1), P(L + 0.1, zt, d1), P(-0.1, zt, d1)); MC.quad(P(-0.1, zb, 0), P(L + 0.1, zb, 0), P(L + 0.1, zb, d1), P(-0.1, zb, d1)); MC.quad(P(-0.1, zt, 0), P(-0.1, zt, d1), P(L + 0.1, zt, d1), P(L + 0.1, zt, 0));
        }
        if (panelEdge[i]) { panelFacade(i, a, ux, uy, nx, ny, L); continue; }
        if (opts.ventanas === false || ov.ventanas === false || area >= 9000) continue;
        // zocalo bajo
        { const zh = ov.zocalo > 0 ? +ov.zocalo : 0.9; MZ.quad(P(0, z0, 0.02), P(L, z0, 0.02), P(L, z0 + zh, 0.02), P(0, z0 + zh, 0.02)); }
        const bay = ov.ritmo > 1 ? +ov.ritmo : 3.2, nb = Math.max(1, Math.floor((L - 1.0) / bay)), step = L / nb, ww = Math.min(1.4, step * 0.5);
        for (let f = 0; f < nf; f++) {
          const zb = z0 + f * fh;
          if (f === 0 && shop && L > 4) { MV.quad(P(0.6, zb + 0.5), P(L - 0.6, zb + 0.5), P(L - 0.6, zb + Math.min(2.9, fh - 0.5)), P(0.6, zb + Math.min(2.9, fh - 0.5))); continue; }
          const wz0 = zb + 0.95, wz1 = zb + Math.min(fh - 0.45, 2.25);
          if (wz1 - wz0 < 0.6) continue;
          if (gable && f === nf - 1 && false) continue;
          for (let k = 0; k < nb; k++) { const s = (k + 0.5) * step; if (f === 0 && !shop && nb > 1 && k === Math.floor(nb / 2) && hash(id + i) > 0.5) continue; if (det) { const e = 0.09, fz = 0.04; MF.quad(P(s - ww / 2 - e, wz0 - e, fz), P(s + ww / 2 + e, wz0 - e, fz), P(s + ww / 2 + e, wz1 + e, fz), P(s - ww / 2 - e, wz1 + e, fz)); MF.quad(P(s - ww / 2 - e - 0.04, wz0 - e - 0.1, 0.17), P(s + ww / 2 + e + 0.04, wz0 - e - 0.1, 0.17), P(s + ww / 2 + e + 0.04, wz0 - e, 0.17), P(s - ww / 2 - e - 0.04, wz0 - e, 0.17)); }
            MG.quad(P(s - ww / 2, wz0), P(s + ww / 2, wz0), P(s + ww / 2, wz1), P(s - ww / 2, wz1)); }
        }
      }
    }
  }

  // ------------------------------------------------------------------ calles
  const ROAD_W = { motorway: 14, trunk: 12, primary: 11, secondary: 10, tertiary: 9, unclassified: 7.5, residential: 7, living_street: 5.5, service: 4, track: 3.5, road: 7 };
  const WALK_W = { footway: 1.8, path: 1.5, cycleway: 2.2, steps: 2, pedestrian: 5, bridleway: 1.5, corridor: 2 };
  const SIDEWALK = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'road']);

  function generate(osm, bbox, optsIn, progress) {
    const t0 = Date.now();
    const opts = Object.assign({ ventanas: true, arboles: true, mobiliario: true, vegetacionExtra: true, detalles: true }, optsIn || {});
    const say = (m, f) => progress && progress(m, f);
    const P = makeProj(bbox);
    const model = new Model();
    const stats = { edificios: 0, estimados: 0, calles: 0, arboles: 0, faroles: 0, parques: 0 };
    const els = osm.elements || [];
    const BB = [[P.xmin, P.ymin], [P.xmax, P.ymin], [P.xmax, P.ymax], [P.xmin, P.ymax], [P.xmin, P.ymin]];
    // zona irregular opcional: bbox.poly = [[lat, lon], ...]
    let polyL = null;
    if (bbox.poly && bbox.poly.length >= 3) { const r = cleanRing(bbox.poly.map(q => P.proj(q[0], q[1]))); if (r.length >= 3 && Math.abs(signedArea(r)) > 100) polyL = ccw(r); }
    const bboxPoly = polyL ? [closed(polyL.map(p => [sn(p[0]), sn(p[1])]))] : [BB.map(p => [sn(p[0]), sn(p[1])])];
    const inBox = (x, y) => x >= P.xmin && x <= P.xmax && y >= P.ymin && y <= P.ymax && (!polyL || pip(x, y, polyL));

    // ---- clasificar
    say('Clasificando datos…', 0.05);
    const blds = [], parts = [], roads = [], walks = [], busStops = [], greens = [], waters = [], plazas = [], parkings = [], trees = [], lamps = [], signals = [], crossings = [], treeRows = [], barriers = [];
    let uid = 0;
    const addPoly = (list, polys, tags, id) => { for (const p of polys) list.push({ outer: p.outer, holes: p.holes, tags, id }); };
    for (const e of els) {
      const t = e.tags || {};
      if (e.type === 'node') {
        const p = P.proj(e.lat, e.lon); if (!inBox(p[0], p[1])) continue;
        if (t.natural === 'tree') trees.push({ p, id: e.id, tags: t });
        else if (t.highway === 'street_lamp') lamps.push({ p, id: e.id });
        else if (t.highway === 'traffic_signals') signals.push({ p, id: e.id });
        else if (t.highway === 'crossing' || t.crossing) crossings.push({ p, id: e.id });
        else if (t.highway === 'bus_stop') busStops.push({ p, id: e.id, tags: t });
        continue;
      }
      let polys = null;
      if (e.type === 'way' && e.geometry) {
        const pts = geomPts(P, e.geometry), isClosed = e.nodes ? e.nodes[0] === e.nodes[e.nodes.length - 1] : (e.geometry.length > 3 && e.geometry[0].lat === e.geometry[e.geometry.length - 1].lat && e.geometry[0].lon === e.geometry[e.geometry.length - 1].lon);
        if (t['building:part'] && t['building:part'] !== 'no' && !t.building) { if (isClosed) { const o = cleanRing(pts); if (o.length >= 3 && Math.abs(signedArea(o)) > 4) parts.push({ outer: ccw(o), holes: [], tags: t, id: e.id }); } continue; }
        if (t.building && t.building !== 'no') { if (isClosed) { const o = cleanRing(pts); if (o.length >= 3 && Math.abs(signedArea(o)) > 6) blds.push({ outer: ccw(o), holes: [], tags: t, id: e.id }); } continue; }
        if (t.highway) {
          if (t.tunnel === 'yes' || t.tunnel === 'building_passage' || ['construction', 'proposed', 'raceway', 'platform', 'bus_stop', 'crossing', 'street_lamp', 'traffic_signals'].includes(t.highway)) continue;
          if ((t.highway === 'pedestrian' || t.highway === 'footway') && (t.area === 'yes') && isClosed) { const o = cleanRing(pts); if (o.length >= 3) plazas.push({ outer: ccw(o), holes: [], id: e.id }); continue; }
          if (ROAD_W[t.highway]) roads.push({ pts, tags: t, id: e.id }); else if (WALK_W[t.highway]) walks.push({ pts, tags: t, id: e.id });
          continue;
        }
        if (t.barrier && /^(wall|fence|retaining_wall|city_wall|hedge)$/.test(t.barrier) && !isClosed || t.barrier && /^(wall|fence|retaining_wall|city_wall|hedge)$/.test(t.barrier) && pts.length > 3) { barriers.push({ pts, tags: t, id: e.id }); continue; }
        if (t.natural === 'tree_row') { treeRows.push({ pts, id: e.id }); continue; }
        if (!isClosed) continue;
        const o = cleanRing(pts); if (o.length < 3) continue; const poly = [{ outer: ccw(o), holes: [] }];
        if (t.leisure && /^(park|garden|playground|recreation_ground|common|pitch)$/.test(t.leisure) || t.landuse && /^(grass|recreation_ground|village_green|forest|meadow|cemetery)$/.test(t.landuse) || t.natural && /^(wood|scrub|grassland)$/.test(t.natural)) addPoly(greens, poly, t, e.id);
        else if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'basin' || t.leisure === 'swimming_pool') addPoly(waters, poly, t, e.id);
        else if (t.amenity === 'parking') addPoly(parkings, poly, t, e.id);
        else if (t.place === 'square' || (t.highway === 'pedestrian')) addPoly(plazas, poly, t, e.id);
      } else if (e.type === 'relation' && e.members && (t.type === 'multipolygon')) {
        const ps = relationPolys(P, e);
        if (t['building:part'] && t['building:part'] !== 'no' && !t.building) { for (const p of ps) parts.push({ outer: ccw(p.outer), holes: p.holes.map(cw), tags: t, id: e.id * 10 + (uid++ % 10) }); }
        else if (t.building && t.building !== 'no') { for (const p of ps) { blds.push({ outer: ccw(p.outer), holes: p.holes.map(cw), tags: t, id: e.id * 10 + (uid++ % 10) }); } }
        else if (t.leisure && /^(park|garden|playground|recreation_ground|common|pitch)$/.test(t.leisure) || t.landuse && /^(grass|recreation_ground|village_green|forest|meadow|cemetery)$/.test(t.landuse) || t.natural && /^(wood|scrub|grassland)$/.test(t.natural)) addPoly(greens, ps.map(p => ({ outer: ccw(p.outer), holes: p.holes.map(cw) })), t, e.id);
        else if (t.natural === 'water' || t.waterway === 'riverbank') addPoly(waters, ps.map(p => ({ outer: ccw(p.outer), holes: p.holes.map(cw) })), t, e.id);
        else if (t.place === 'square' || t.highway === 'pedestrian') addPoly(plazas, ps.map(p => ({ outer: ccw(p.outer), holes: p.holes.map(cw) })), t, e.id);
      }
    }
    // edificios cuyo centroide cae dentro de la zona
    const bl = blds.filter(b => { const c = centroid(b.outer); return inBox(c[0], c[1]); });
    // partes de edificio (building:part): reemplazan al contorno si lo cubren casi por completo
    const skipOutline = new Set();
    if (parts.length && opts.detalles !== false) {
      const covered = new Map();
      for (const pt of parts) {
        const c = centroid(pt.outer); if (!inBox(c[0], c[1])) continue;
        const par = bl.find(b => pip(c[0], c[1], b.outer)); if (!par) continue;
        const T = Object.assign({}, par.tags, pt.tags); delete T['building:part'];
        if (!pt.tags.height && !pt.tags['building:levels']) { if (par.tags.height) T.height = par.tags.height; if (par.tags['building:levels']) T['building:levels'] = par.tags['building:levels']; if (T.min_height && !pt.tags.min_height) delete T.min_height; }
        if (!T.building || T.building === 'no') T.building = 'yes';
        pt.tags = T; pt.parent = par; covered.set(par, (covered.get(par) || 0) + Math.abs(signedArea(pt.outer)));
      }
      for (const [par, a] of covered) if (a >= 0.7 * Math.abs(signedArea(par.outer))) skipOutline.add(par);
      for (const pt of parts) if (pt.parent) bl.push(pt);
    }
    const grid = new Grid(25);
    for (const b of bl) {
      if (skipOutline.has(b)) continue; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of b.outer) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } grid.add(b, [x0, y1 * 0 + y0, x1, y1]); }

    // ---- suelo y base
    const gGround = model.group('Suelo', 'Suelo_y_base');
    // base del modelo: la zona (o la union de la zona con las huellas de los edificios incluidos, para que ninguno quede en el aire)
    const baseRings = polyL ? mpPolys(unionAll([[closed(polyL.map(p => [sn(p[0]), sn(p[1])]))]].concat(bl.map(b => mpOf(b.outer, [])))))
      : [{ outer: ccw(BB.slice(0, 4)), holes: [] }];
    for (const bp of baseRings) flatTop(model.mb(gGround, 'suelo'), bp.outer, bp.holes, 0);
    for (const bp of baseRings) { const base = bp.outer, mbB = model.mb(gGround, 'base_modelo'); walls(mbB, base, -3, 0);
      const t = triangulate(base, []); for (const [i, j, k] of t.tris) { let A = t.pts[i], B = t.pts[j], C = t.pts[k]; if ((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]) > 0) { const q = B; B = C; C = q; } mbB.tri([A[0], A[1], -3], [B[0], B[1], -3], [C[0], C[1], -3]); } }

    // ---- calles
    say('Construyendo calles y veredas…', 0.2);
    const roadPolys = [];
    for (const r of roads) {
      const t = r.tags; let w = parseM(t.width) || (parseM(t.lanes) ? parseM(t.lanes) * 3.1 + 0.8 : ROAD_W[t.highway]);
      w = Math.max(2.5, Math.min(w, 26)); r.w = w; roadPolys.push(...lineBuffer(r.pts, w));
    }
    const roadU = inter(unionAll(roadPolys), bboxPoly);
    const roadMP = roadU;
    stats.calles = roads.length;
    const sw = [];
    for (const r of roads) if (SIDEWALK.has(r.tags.highway) && r.tags.sidewalk !== 'no') { const s = r.w >= 10 ? 3.0 : 2.3; sw.push(...lineBuffer(r.pts, r.w + 2 * s)); }
    const walkPolys = [];
    for (const wk of walks) { const w = parseM(wk.tags.width) || WALK_W[wk.tags.highway]; walkPolys.push(...lineBuffer(wk.pts, w)); }
    for (const pz of plazas) walkPolys.push(mpOf(pz.outer, pz.holes));
    const bU = unionAll(bl.map(b => mpOf(b.outer, b.holes)));
    let paveU = unionAll(sw.concat(walkPolys));
    paveU = inter(paveU, bboxPoly);
    paveU = diff(paveU, roadMP, bU);
    let greenU = unionAll(greens.map(g => mpOf(g.outer, g.holes)));
    greenU = diff(inter(greenU, bboxPoly), roadMP, paveU, bU);
    stats.parques = greens.length;
    let waterU = diff(inter(unionAll(waters.map(g => mpOf(g.outer, g.holes))), bboxPoly), roadMP);
    let parkU = diff(inter(unionAll(parkings.map(g => mpOf(g.outer, g.holes))), bboxPoly), roadMP, paveU, bU, greenU);

    // ---- muros, rejas y setos (OSM barrier=*)
    if (opts.detalles && barriers.length) {
      const gBa = model.group('Cierres', 'Muros_rejas_setos'); let nbar = 0;
      for (const kind of ['wall', 'fence', 'hedge']) {
        const list = barriers.filter(b => (kind === 'wall' ? /^(wall|retaining_wall|city_wall)$/ : new RegExp('^' + kind + '$')).test(b.tags.barrier)); if (!list.length) continue;
        const mat = kind === 'wall' ? 'tapia' : kind === 'fence' ? 'reja' : 'seto', th = kind === 'wall' ? 0.25 : kind === 'fence' ? 0.05 : 0.7;
        for (const b of list) {
          const h = parseM(b.tags.height) || (b.tags.barrier === 'retaining_wall' ? 1.2 : kind === 'wall' ? 2.0 : kind === 'fence' ? 1.6 : 1.3);
          let U = inter(unionAll(lineBuffer(b.pts, th)), bboxPoly); U = diff(U, roadMP, bU);
          for (const q of mpPolys(U)) { extrude(model.mb(gBa, mat), model.mb(gBa, mat), q.outer, q.holes, 0, Math.min(h, 6)); }
          nbar++;
        }
      }
      stats.cierres = nbar;
    }

    const gRoad = model.group('Calles_y_veredas', 'Calzadas');
    for (const p of mpPolys(roadMP)) flatTop(model.mb(gRoad, 'asfalto'), p.outer, p.holes, 0.04);
    const gSw = model.group('Calles_y_veredas', 'Veredas_y_plazas');
    for (const p of mpPolys(paveU)) extrude(model.mb(gSw, 'vereda'), model.mb(gSw, 'vereda'), p.outer, p.holes, 0.04, 0.15);
    const gGr = model.group('Suelo', 'Areas_verdes_y_agua');
    for (const p of mpPolys(greenU)) flatTop(model.mb(gGr, 'cesped'), p.outer, p.holes, 0.06);
    for (const p of mpPolys(waterU)) flatTop(model.mb(gGr, 'agua'), p.outer, p.holes, 0.05);
    for (const p of mpPolys(parkU)) flatTop(model.mb(gGr, 'estacionamiento'), p.outer, p.holes, 0.05);

    // ---- marcas viales (eje de calzada) y paradas de bus
    if (opts.mobiliario && opts.detalles !== false) {
      const key = p => p[0].toFixed(1) + ',' + p[1].toFixed(1), cnt = new Map();
      for (const r of roads) for (const q of r.pts) cnt.set(key(q), (cnt.get(key(q)) || 0) + 1);
      const junc = []; for (const r of roads) for (let i = 0; i < r.pts.length; i++) { const q = r.pts[i]; if ((cnt.get(key(q)) || 0) >= 2 || i === 0 || i === r.pts.length - 1) junc.push(q); }
      const gMk = model.group('Calles_y_veredas', 'Marcas_viales'); let nm = 0;
      for (const r of roads) {
        const t = r.tags, lanes = parseM(t.lanes), oneway = t.oneway === 'yes' || t.oneway === '-1';
        if (!['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'trunk', 'motorway'].includes(t.highway) || r.w < 6.2 || (oneway && lanes < 2 && r.w < 9) || t.area === 'yes') continue;
        const mb = model.mb(gMk, oneway ? 'linea_blanca' : 'linea_amarilla');
        let acc = 0; const dash = 3, gap = 6;
        for (let i = 0; i < r.pts.length - 1; i++) {
          const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 0.5) continue;
          const ux = dx / L, uy = dy / L, nx = -uy * 0.075, ny = ux * 0.075;
          for (let s = (acc % (dash + gap)); s < L; s += dash + gap) {
            const s1 = Math.min(L, s + dash); if (s1 - s < 1) continue;
            const mx = a[0] + ux * (s + s1) / 2, my = a[1] + uy * (s + s1) / 2;
            if (!inBox(mx, my) || junc.some(q => Math.hypot(q[0] - mx, q[1] - my) < r.w * 0.9 + 3)) continue;
            const p0 = [a[0] + ux * s, a[1] + uy * s], p1 = [a[0] + ux * s1, a[1] + uy * s1];
            mb.quad([p0[0] - nx, p0[1] - ny, 0.055], [p1[0] - nx, p1[1] - ny, 0.055], [p1[0] + nx, p1[1] + ny, 0.055], [p0[0] + nx, p0[1] + ny, 0.055]); nm++;
          }
          acc += L;
        }
      }
      stats.marcas = nm;
    }
    // ---- pasos de cebra
    if (opts.mobiliario && crossings.length) {
      const gC = model.group('Calles_y_veredas', 'Pasos_peatonales'), mb = model.mb(gC, 'cebra'); let nz = 0;
      for (const c of crossings) {
        let best = null;
        for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) {
          const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((c.p[0] - a[0]) * dx + (c.p[1] - a[1]) * dy) / L2));
          const d = Math.hypot(c.p[0] - (a[0] + dx * t), c.p[1] - (a[1] + dy * t));
          if (d < 6 && (!best || d < best.d)) best = { d, dx, dy, w: r.w, L: Math.sqrt(L2) };
        }
        if (!best) continue; const ux = best.dx / best.L, uy = best.dy / best.L, nx = -uy, ny = ux, half = Math.max(2.2, best.w * 0.45);
        for (let k = -3; k <= 3; k++) {
          const cx = c.p[0] + ux * k * 0.9, cy = c.p[1] + uy * k * 0.9;
          mb.quad([cx - nx * half - ux * 0.22, cy - ny * half - uy * 0.22, 0.05], [cx + nx * half - ux * 0.22, cy + ny * half - uy * 0.22, 0.05], [cx + nx * half + ux * 0.22, cy + ny * half + uy * 0.22, 0.05], [cx - nx * half + ux * 0.22, cy - ny * half + uy * 0.22, 0.05]);
        }
        nz++;
      }
      stats.pasos = nz;
    }

    // ---- edificios
    say('Levantando edificios…', 0.4);
    let done = 0;
    for (const b of bl) { if (skipOutline.has(b)) continue; buildBuilding(model, b, opts, grid, stats); if (++done % 40 === 0) say('Levantando edificios… ' + done + '/' + bl.length, 0.4 + 0.4 * done / bl.length); }

    // ---- arboles y mobiliario
    // ---- arboles: especies distintas (OSM > ajustes > mezcla por defecto)
      const ico = new THREE.IcosahedronGeometry(1, 1).attributes.position.array;
      const tri = (mb, a, b, c) => { mb.tri(a, b, c); mb.tri(a, c, b); };
      const ico2 = (trees.length <= 400 && opts.detalles !== false) ? new THREE.IcosahedronGeometry(1, 2).attributes.position.array : null;
      const lump = (a, b, c) => { const q = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return 1 + 0.34 * ((q - Math.floor(q)) - 0.5); };
      const ball = (mb, x, y, z, rx, ry, rz, rough) => { const G = rough && ico2 ? ico2 : ico; for (let i = 0; i < G.length; i += 9) { const v = [0, 1, 2].map(k => { const a = G[i + k * 3], b = G[i + k * 3 + 1], c = G[i + k * 3 + 2], f = rough ? lump(Math.round(a * 50) / 50 + rough, Math.round(b * 50) / 50, Math.round(c * 50) / 50) : 1; return [x + a * rx * f, y + b * ry * f, z + c * rz * f]; }); mb.tri(v[0], v[1], v[2]); } };
      const cyl = (mb, x, y, r0, r1, z0, z1, n) => { for (let i = 0; i < n; i++) { const a0 = i / n * 2 * Math.PI, a1 = (i + 1) / n * 2 * Math.PI; mb.quad([x + Math.cos(a0) * r0, y + Math.sin(a0) * r0, z0], [x + Math.cos(a1) * r0, y + Math.sin(a1) * r0, z0], [x + Math.cos(a1) * r1, y + Math.sin(a1) * r1, z1], [x + Math.cos(a0) * r1, y + Math.sin(a0) * r1, z1]); } };
      const cone = (mb, x, y, r, z0, z1, n) => { for (let i = 0; i < n; i++) { const a0 = i / n * 2 * Math.PI, a1 = (i + 1) / n * 2 * Math.PI; mb.tri([x + Math.cos(a0) * r, y + Math.sin(a0) * r, z0], [x + Math.cos(a1) * r, y + Math.sin(a1) * r, z0], [x, y, z1]); } };
    const EXTRA = opts.extras || {}, AJT = EXTRA.arboles || {};
    model.arboles = [];
    if (opts.arboles) {
      say('Plantando árboles…', 0.85);
      const gT = model.group('Vegetacion', 'Arboles');
      const onBuilding = (x, y) => { for (const o of grid.at(x, y)) if (pip(x, y, o.outer)) return true; return false; };
      const ESP = ['redondo', 'ovalado', 'conifero', 'cipres', 'palma_alta', 'palma_datilera', 'plano', 'arbusto', 'sauce'];
      const fromTags = t => { const k = ((t.species || '') + ' ' + (t.genus || '') + ' ' + (t['species:es'] || '') + ' ' + (t.taxon || '')).toLowerCase();
        if (/washingtonia|palma chilena|livistona/.test(k)) return 'palma_alta'; if (/phoenix|jubaea|palm|arecaceae|syagrus|trachycarpus|cocos/.test(k)) return 'palma_datilera';
        if (/cupressus|cipr|thuja/.test(k)) return 'cipres'; if (/cedrus|pinus|araucaria|picea|abies|conifer|pino|cedro|araucar/.test(k) || t.leaf_type === 'needleleaved') return 'conifero';
        if (/salix|sauce/.test(k)) return 'sauce'; if (/jacaranda|acacia|albizia|tipuana|robinia/.test(k)) return 'plano'; if (/platan|quercus|ficus|magnolia|tilia|acer|fraxinus/.test(k)) return 'redondo'; return null; };
      const zonaDe = (x, y) => { for (const z of (AJT._zonas || [])) { let r = z.rect; if (z.centro) { const c = P.proj(z.centro[0], z.centro[1]), rr = z.radio || 20; if (Math.hypot(x - c[0], y - c[1]) <= rr) return z; } else if (r) { const p0 = P.proj(r[0], r[1]), p1 = P.proj(r[2], r[3]); if (x >= Math.min(p0[0], p1[0]) && x <= Math.max(p0[0], p1[0]) && y >= Math.min(p0[1], p1[1]) && y <= Math.max(p0[1], p1[1])) return z; } } return null; };
      const place = (x, y, id, tags, forced) => {
        if (!inBox(x, y) || onBuilding(x, y)) return;
        const r = rng(id), ov = AJT[id] || {}, zn = zonaDe(x, y) || {}, t = tags || {};
        let esp = ov.especie || zn.especie || fromTags(t);
        if (!esp) { const q = r(); esp = forced || (q < 0.55 ? 'redondo' : q < 0.72 ? 'ovalado' : q < 0.82 ? 'plano' : q < 0.9 ? 'conifero' : q < 0.95 ? 'cipres' : 'arbusto'); }
        if (!ESP.includes(esp)) esp = 'redondo';
        const dflt = { redondo: [5.5 + r() * 3.5, 2.2 + r() * 1.6], ovalado: [6.5 + r() * 3.5, 1.7 + r() * 1.1], plano: [5 + r() * 3, 3.2 + r() * 1.8], conifero: [8 + r() * 6, 2.2 + r() * 1.2], cipres: [8 + r() * 5, 1.1 + r() * 0.4], palma_alta: [11 + r() * 9, 2.4], palma_datilera: [5.5 + r() * 3, 2.9], arbusto: [1.4 + r() * 1, 0.9 + r() * 0.5], sauce: [6 + r() * 3, 3.4 + r() * 1] }[esp];
        const H = ov.altura || zn.altura || parseM(t.height) || dflt[0], cr = (ov.copa || zn.copa || parseM(t.diameter_crown) / 2 || dflt[1]);
        const tone = ['copa_a', 'copa_b', 'copa_c', 'copa_d'][Math.floor(r() * 4)], tr = 0.13 + r() * 0.08;
        const MT = model.mb(gT, 'tronco'), MCr = model.mb(gT, ov.color_copa ? (model.mats['copa_' + ov.color_copa.slice(1)] ? 'copa_' + ov.color_copa.slice(1) : (model.mats['copa_' + ov.color_copa.slice(1)] = [ov.color_copa, 1], 'copa_' + ov.color_copa.slice(1))) : tone);
        const det = opts.detalles !== false, few = trees.length <= 400, nid = typeof id === 'number' ? id : [...String(id)].reduce((q, c) => (q * 31 + c.charCodeAt(0)) | 0, 7);
        const limb = (mb, p0, p1, r0, r1) => { const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2], L = Math.hypot(dx, dy, dz) || 1, ux = dx / L, uy = dy / L, uz = dz / L; let px = -uy, py = ux, pl = Math.hypot(px, py); if (pl < 1e-3) { px = 1; py = 0; pl = 1; } px /= pl; py /= pl;
          const qx = uy * 0 - uz * py, qy = uz * px - ux * 0, qz = ux * py - uy * px, n = 5, pt = (c, an, rr) => [c[0] + rr * (Math.cos(an) * px + Math.sin(an) * qx), c[1] + rr * (Math.cos(an) * py + Math.sin(an) * qy), c[2] + rr * (Math.sin(an) * qz)];
          for (let i = 0; i < n; i++) { const a0 = i / n * 6.2832, a1 = (i + 1) / n * 6.2832; mb.quad(pt(p0, a0, r0), pt(p0, a1, r0), pt(p1, a1, r1), pt(p1, a0, r1)); } };
        if (esp === 'redondo' || esp === 'ovalado' || esp === 'plano' || esp === 'sauce') {
          const th = H * (esp === 'plano' ? 0.55 : 0.42), lean = (r() - 0.5) * 0.06 * th;
          if (det) { cyl(MT, x, y, tr * 1.6, tr * 1.05, 0.1, 0.7, 7); cyl(MT, x + lean * 0.5, y, tr * 1.0, tr * 0.72, 0.7, th, 7); } else cyl(MT, x, y, tr, tr * 0.7, 0.1, th, 6);
          const k = esp === 'ovalado' ? [0.8, 1.15] : esp === 'plano' ? [1.15, 0.55] : esp === 'sauce' ? [1.1, 0.85] : [1, 0.62];
          const cz = th + (H - th) * 0.5, rx = cr * k[0], rz = (H - th) * k[1] + 0.6, many = trees.length > 900, asy = [0.88 + r() * 0.28, 0.88 + r() * 0.28];
          if (!det) ball(MCr, x, y, cz, rx * (0.85 + r() * 0.3), rx * (0.85 + r() * 0.3), rz);
          else {
            const tn2 = ['copa_a', 'copa_b', 'copa_c', 'copa_d'], alt = model.mb(gT, tn2[(tn2.indexOf(tone) + 1) % 4]), sd = (Math.abs(nid) % 997) * 0.013, tx = x + lean, ty = y;
            for (let i = 0, nbr = many ? 2 : 3; i < nbr; i++) { const ang = r() * 6.283, dd = rx * (0.25 + r() * 0.35); limb(MT, [tx, ty, th * (0.7 + r() * 0.2)], [x + Math.cos(ang) * dd, y + Math.sin(ang) * dd, th + (H - th) * (0.35 + r() * 0.2)], tr * 0.42, tr * 0.2); }
            ball(MCr, x, y, cz, rx * 0.8 * asy[0], rx * 0.8 * asy[1], rz * 0.82, sd + 0.1);
            const nl = many ? 2 : few ? 5 + Math.floor(r() * 3) : 3 + Math.floor(r() * 2);
            for (let i = 0; i < nl; i++) { const ang = r() * 6.283, dd = rx * (0.4 + r() * 0.3), sc = 0.5 + r() * 0.3; ball(i % 3 === 1 ? alt : MCr, x + Math.cos(ang) * dd * asy[0], y + Math.sin(ang) * dd * asy[1], cz + (r() - 0.4) * rz * 0.5, rx * sc, rx * sc, rz * sc * 0.9, sd + i + 1.3); }
            if (esp === 'sauce') for (let i = 0; i < (many ? 8 : 16); i++) { const ang = i / 16 * 6.283 + r() * 0.3, e0 = [x + Math.cos(ang) * rx * 0.95, y + Math.sin(ang) * rx * 0.95], dz = (H - th) * (0.6 + r() * 0.4), w = 0.22, ca = Math.cos(ang + 1.57) * w, sa = Math.sin(ang + 1.57) * w, ztop = cz - rz * 0.1;
              tri(alt, [e0[0] - ca, e0[1] - sa, ztop], [e0[0] + ca, e0[1] + sa, ztop], [e0[0] + Math.cos(ang) * 0.15, e0[1] + Math.sin(ang) * 0.15, Math.max(0.6, ztop - dz)]); }
          }
        } else if (esp === 'conifero' || esp === 'cipres') {
          const MC = model.mb(gT, 'copa_conifero'); cyl(MT, x, y, tr * (det ? 1.3 : 1), tr * 0.8, 0.1, H * 0.15, 6);
          if (esp === 'cipres') { ball(MC, x, y, H * 0.15 + (H * 0.85) / 2, cr, cr, H * 0.45, det ? 0.7 : 0); if (det && few) { ball(MC, x + cr * 0.15, y, H * 0.5, cr * 0.8, cr * 0.8, H * 0.3, 1.9); } }
          else { const n = det ? 6 : 4; for (let i = 0; i < n; i++) { const f = i / n, z0 = H * (0.1 + 0.64 * f), z1 = z0 + H * 0.32, rr = cr * (1 - f * 0.72) * (det ? 0.9 + r() * 0.2 : 1); cone(MC, x, y, rr, z0, Math.min(H, z1 + (i === n - 1 ? H * 0.12 : 0)), det ? 10 : 8); } }
        } else if (esp === 'palma_alta' || esp === 'palma_datilera') {
          const MPt = model.mb(gT, 'tronco_palma'), MF = model.mb(gT, 'fronda'), tw = esp === 'palma_alta' ? 0.2 : 0.38, lean = (r() - 0.5) * 0.5;
          if (det) { const nseg = 4; for (let i = 0; i < nseg; i++) { const f0 = i / nseg, f1 = (i + 1) / nseg, bend = f => lean * f * f; limb(MPt, [x + bend(f0), y, 0.1 + (H - 0.1) * f0], [x + bend(f1), y, 0.1 + (H - 0.1) * f1], tw * (1.3 - 0.5 * f0), tw * (1.3 - 0.5 * f1)); } }
          else cyl(MPt, x, y, tw * 1.25, tw * 0.85, 0.1, H, 8);
          const hx = x + (det ? lean : 0), nf = esp === 'palma_alta' ? (det ? 16 : 11) : (det ? 20 : 15), L = esp === 'palma_alta' ? 2.7 : 3.2, w = 0.4;
          ball(MF, hx, y, H + 0.1, 0.5, 0.5, 0.42);
          for (let i = 0; i < nf; i++) {
            const a = i / nf * 2 * Math.PI + r() * 0.3, ca = Math.cos(a), sa = Math.sin(a), up = esp === 'palma_alta' ? 0.25 + (i % 3) * 0.3 : 0.35 + (i % 2) * 0.4, len = L * (0.8 + r() * 0.35), px = -sa, py = ca;
            if (!det) { const p0 = [hx, y, H], p1 = [hx + ca * len * 0.5, y + sa * len * 0.5, H + len * 0.5 * up], p2 = [hx + ca * len, y + sa * len, H + len * 0.5 * up - len * 0.25];
              tri(MF, [p0[0] + px * 0.1, p0[1] + py * 0.1, p0[2]], [p0[0] - px * 0.1, p0[1] - py * 0.1, p0[2]], [p1[0] + px * w, p1[1] + py * w, p1[2]]); tri(MF, [p0[0] - px * 0.1, p0[1] - py * 0.1, p0[2]], [p1[0] - px * w, p1[1] - py * w, p1[2]], [p1[0] + px * w, p1[1] + py * w, p1[2]]); tri(MF, [p1[0] + px * w, p1[1] + py * w, p1[2]], [p1[0] - px * w, p1[1] - py * w, p1[2]], p2); continue; }
            const seg = 4, pts = []; for (let j = 0; j <= seg; j++) { const t = j / seg; pts.push([hx + ca * len * t, y + sa * len * t, H + 0.1 + len * up * t - len * 0.55 * t * t]); }
            for (let j = 0; j < seg; j++) { const t0 = j / seg, t1 = (j + 1) / seg, w0 = w * Math.sin(Math.PI * Math.min(1, t0 * 1.1 + 0.15)) , w1 = w * Math.sin(Math.PI * Math.min(1, t1 * 1.1 + 0.15)) * (j === seg - 1 ? 0.15 : 1), A = pts[j], B = pts[j + 1];
              tri(MF, [A[0] + px * w0, A[1] + py * w0, A[2] - w0 * 0.25], [A[0] - px * w0, A[1] - py * w0, A[2] - w0 * 0.25], [B[0] + px * w1, B[1] + py * w1, B[2] - w1 * 0.25]); tri(MF, [A[0] - px * w0, A[1] - py * w0, A[2] - w0 * 0.25], [B[0] - px * w1, B[1] - py * w1, B[2] - w1 * 0.25], [B[0] + px * w1, B[1] + py * w1, B[2] - w1 * 0.25]); }
          }
          if (det && esp === 'palma_alta') { const MSk = model.mb(gT, 'tronco_palma'); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + r() * 0.4, ca = Math.cos(a), sa = Math.sin(a), z1 = H - 1.4 - r() * 0.8; tri(MSk, [hx + ca * 0.25 - sa * 0.18, y + sa * 0.25 + ca * 0.18, H - 0.2], [hx + ca * 0.25 + sa * 0.18, y + sa * 0.25 - ca * 0.18, H - 0.2], [hx + ca * 0.75, y + sa * 0.75, z1]); } }
        } else if (esp === 'arbusto') ball(MCr, x, y, cr * 0.55 + 0.1, cr, cr, cr * 0.6, det && few ? 0.4 : 0);
        stats.arboles++; model.arboles.push({ id: String(id), x: +x.toFixed(1), y: +y.toFixed(1), especie: esp, altura: +H.toFixed(1), copa: +cr.toFixed(1) });
      };
      for (const t of trees.slice(0, 6000)) place(t.p[0], t.p[1], t.id, t.tags);
      for (const tr of treeRows) { let acc = 0; for (let i = 0; i < tr.pts.length - 1; i++) { const a = tr.pts[i], b = tr.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = acc; s < L; s += 8) { const f = s / L; place(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 'fila' + tr.id + '_' + i + '_' + Math.floor(s), null); } acc = ((acc - L) % 8 + 8) % 8; } }
      for (const t of (EXTRA.arbolesNuevos || [])) { const p = P.proj(t.lat, t.lon), id = t.id || ('n' + Math.round(p[0] * 10) + '_' + Math.round(p[1] * 10)); AJT[id] = { especie: t.especie, altura: t.altura, copa: t.copa, color_copa: t.color_copa }; place(p[0], p[1], id, null, null); }
    }
    // ---- volumenes sueltos (fuentes, kioscos, pergolas, monumentos...)
    if ((EXTRA.volumenes || []).length) {
      const gV = model.group('Elementos_plaza', 'Elementos_a_medida'); let nv = 0;
      for (const v of EXTRA.volumenes) {
        const col = /^#[0-9a-fA-F]{6}$/.test(v.color || '') ? v.color.toLowerCase() : '#b9b4a6', key = 'vol_' + col.slice(1); if (!model.mats[key]) model.mats[key] = [col, 1];
        const mb = model.mb(gV, key), z0 = v.base || 0, z1 = z0 + (v.altura || 1), c = v.centro ? P.proj(v.centro[0], v.centro[1]) : null;
        const tipo = v.tipo || 'prisma';
        if (tipo === 'cilindro' && c) cyl(mb, c[0], c[1], v.radio || 1, v.radio || 1, z0, z1, 20), (() => { for (let i = 0; i < 20; i++) { const a0 = i / 20 * 2 * Math.PI, a1 = (i + 1) / 20 * 2 * Math.PI, r0 = v.radio || 1; mb.tri([c[0], c[1], z1], [c[0] + Math.cos(a0) * r0, c[1] + Math.sin(a0) * r0, z1], [c[0] + Math.cos(a1) * r0, c[1] + Math.sin(a1) * r0, z1]); mb.tri([c[0], c[1], z0], [c[0] + Math.cos(a1) * r0, c[1] + Math.sin(a1) * r0, z0], [c[0] + Math.cos(a0) * r0, c[1] + Math.sin(a0) * r0, z0]); } })();
        else if (tipo === 'cono' && c) cone(mb, c[0], c[1], v.radio || 1, z0, z1, 20);
        else if (tipo === 'esfera' && c) ball(mb, c[0], c[1], z0 + (v.radio || 1), v.radio || 1, v.radio || 1, v.radio || 1);
        else if (v.poligono && v.poligono.length >= 3) { const o = ccw(cleanRing(v.poligono.map(q => P.proj(q[0], q[1])))); if (o.length >= 3) extrude(mb, mb, o, [], z0, z1); }
        else if (c && (v.ancho || v.largo)) { const w = (v.ancho || 2) / 2, l = (v.largo || v.ancho || 2) / 2, a = (v.giro || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), q = [[-l, -w], [l, -w], [l, w], [-l, w]].map(p => [c[0] + p[0] * ca - p[1] * sa, c[1] + p[0] * sa + p[1] * ca]); extrude(mb, mb, ccw(q), [], z0, z1); }
        else continue; nv++;
      }
      stats.volumenes = nv;
    }
    if (opts.mobiliario) {
      const F = (opts.mobiliarioReal || []).map(f => ({ k: f.k, p: P.proj(f.lat, f.lon) })).filter(f => inBox(f.p[0], f.p[1]) && !(grid.at(f.p[0], f.p[1]).some(o => pip(f.p[0], f.p[1], o.outer))));
      const near = (list, p, d) => list.some(q => Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) < d);
      const realL = F.filter(f => f.k === 'farol'), realS = F.filter(f => f.k === 'semaforo');
      const allL = realL.concat(lamps.filter(l => !near(realL, l.p, 6))), allS = realS.concat(signals.filter(l => !near(realS, l.p, 8)));
      const roadDir = p => { let best = null; for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)), d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); if (!best || d < best.d) best = { d, a: Math.atan2(dy, dx) }; } return best ? best.a : 0; };
      if (allL.length || allS.length || F.length) {
        const gL = model.group('Mobiliario_urbano', 'Luminarias_y_semaforos'), MP = model.mb(gL, 'poste'), MF = model.mb(gL, 'farol');
        const pole = (mb, x, y, H, r) => { for (let i = 0; i < 5; i++) { const a0 = i / 5 * 2 * Math.PI, a1 = (i + 1) / 5 * 2 * Math.PI; mb.quad([x + Math.cos(a0) * r, y + Math.sin(a0) * r, 0.1], [x + Math.cos(a1) * r, y + Math.sin(a1) * r, 0.1], [x + Math.cos(a1) * r, y + Math.sin(a1) * r, H], [x + Math.cos(a0) * r, y + Math.sin(a0) * r, H]); } };
        const box = (mb, x, y, z, sx, sy, sz, ang) => { const ca = Math.cos(ang || 0), sa = Math.sin(ang || 0), pt = (i, j, k) => { const lx = (i ? 1 : -1) * sx / 2, ly = (j ? 1 : -1) * sy / 2; return [x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + (k ? sz : 0)]; }; const v = pt; mb.quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)); mb.quad(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)); mb.quad(v(1, 1, 0), v(0, 1, 0), v(0, 1, 1), v(1, 1, 1)); mb.quad(v(0, 1, 0), v(0, 0, 0), v(0, 0, 1), v(0, 1, 1)); mb.quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)); };
        for (const l of allL) { pole(MP, l.p[0], l.p[1], 5.2, 0.06); box(MF, l.p[0], l.p[1], 5.2, 0.45, 0.45, 0.3); stats.faroles++; }
        for (const s of allS) { pole(MP, s.p[0], s.p[1], 3.2, 0.05); box(MP, s.p[0], s.p[1], 2.6, 0.3, 0.3, 0.9); }
        const gM = model.group('Mobiliario_urbano', 'Mobiliario_detectado');
        const counts = {};
        for (const f of F) {
          const x = f.p[0], y = f.p[1];
          if (f.k === 'banca') { const a = roadDir(f.p); box(model.mb(gM, 'banca'), x, y, 0.15, 1.6, 0.45, 0.08, a); box(model.mb(gM, 'banca'), x, y, 0.45, 1.6, 0.08, 0.4, a); box(model.mb(gM, 'poste'), x, y, 0.15, 1.4, 0.35, 0.2, a); }
          else if (f.k === 'basurero') box(model.mb(gM, 'basurero'), x, y, 0.15, 0.45, 0.45, 0.85);
          else if (f.k === 'grifo') { box(model.mb(gM, 'grifo'), x, y, 0.15, 0.28, 0.28, 0.6); }
          else if (f.k === 'poste') { pole(model.mb(gM, 'poste_madera'), x, y, 8.5, 0.11); box(model.mb(gM, 'poste_madera'), x, y, 7.6, 1.4, 0.1, 0.1, roadDir(f.p) + Math.PI / 2); }
          else if (f.k === 'bici') box(model.mb(gM, 'bici'), x, y, 0.15, 1.6, 0.3, 0.8, roadDir(f.p));
          else continue;
          counts[f.k] = (counts[f.k] || 0) + 1;
        }
        stats.mobiliario = counts;
      }
      if (busStops.length && opts.detalles !== false) {
        const gB = model.group('Mobiliario_urbano', 'Paradas_de_bus'), MPb = model.mb(gB, 'poste'), MCt = model.mb(gB, 'cartel'), MRf = model.mb(gB, 'refugio');
        const bx = (mb, x, y, z, sx, sy, sz, ang) => { const ca = Math.cos(ang || 0), sa = Math.sin(ang || 0), v = (i, j, k) => { const lx = (i ? 1 : -1) * sx / 2, ly = (j ? 1 : -1) * sy / 2; return [x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + (k ? sz : 0)]; };
          mb.quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)); mb.quad(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)); mb.quad(v(1, 1, 0), v(0, 1, 0), v(0, 1, 1), v(1, 1, 1)); mb.quad(v(0, 1, 0), v(0, 0, 0), v(0, 0, 1), v(0, 1, 1)); mb.quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)); };
        let nb = 0;
        for (const bs of busStops) {
          const a = (() => { let best = null; for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) { const p0 = r.pts[i], p1 = r.pts[i + 1], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((bs.p[0] - p0[0]) * dx + (bs.p[1] - p0[1]) * dy) / L2)), d = Math.hypot(bs.p[0] - p0[0] - dx * t, bs.p[1] - p0[1] - dy * t); if (!best || d < best.d) best = { d, a: Math.atan2(dy, dx) }; } return best ? best.a : 0; })();
          const [x, y] = bs.p; bx(MPb, x, y, 0.1, 0.1, 0.1, 2.6, 0); bx(MCt, x, y, 2.3, 0.55, 0.05, 0.5, a);
          if (bs.tags.shelter === 'yes' || bs.tags.bench === 'yes') { const ox = x - Math.sin(a) * 1.4, oy = y + Math.cos(a) * 1.4; bx(MRf, ox, oy, 2.4, 3.2, 1.5, 0.1, a); for (const sx of [-1.4, 1.4]) bx(MPb, ox + Math.cos(a) * sx, oy + Math.sin(a) * sx, 0.1, 0.08, 0.08, 2.3, 0); }
          nb++;
        }
        stats.paradas = nb;
      }
    }
    // ---- autos en estacionamientos (ilustrativos: se ubican dentro de los lotes de OSM)
    if (opts.mobiliario && mpPolys(parkU).length) {
      const gA = model.group('Mobiliario_urbano', 'Autos_estacionados'); let nc = 0;
      const cbox = (mb, x, y, z, sx, sy, sz, ang) => { const ca = Math.cos(ang), sa = Math.sin(ang), v = (i, j, k) => { const lx = (i ? 1 : -1) * sx / 2, ly = (j ? 1 : -1) * sy / 2; return [x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + (k ? sz : 0)]; };
        mb.quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)); mb.quad(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)); mb.quad(v(1, 1, 0), v(0, 1, 0), v(0, 1, 1), v(1, 1, 1)); mb.quad(v(0, 1, 0), v(0, 0, 0), v(0, 0, 1), v(0, 1, 1)); mb.quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)); };
      const inP = (x, y, q) => pip(x, y, q.outer) && !q.holes.some(h => pip(x, y, h));
      for (const q of mpPolys(parkU)) {
        if (nc > 600 || Math.abs(signedArea(q.outer)) < 60) continue;
        let bi = 0, bl2 = 0; for (let i = 0; i < q.outer.length; i++) { const a = q.outer[i], b = q.outer[(i + 1) % q.outer.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > bl2) { bl2 = l; bi = i; } }
        const A0 = q.outer[bi], B0 = q.outer[(bi + 1) % q.outer.length], ang = Math.atan2(B0[1] - A0[1], B0[0] - A0[0]), ca = Math.cos(ang), sa = Math.sin(ang);
        let umin = 1e9, umax = -1e9, vmin = 1e9, vmax = -1e9; for (const p of q.outer) { const u = p[0] * ca + p[1] * sa, v = -p[0] * sa + p[1] * ca; umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); }
        const seed = Math.round(A0[0] * 10 + A0[1] * 7);
        // filas de autos con el largo del auto perpendicular a la fila; pasillo cada dos filas
        for (let k = 0, v0 = vmin + 0.6; v0 < vmax; k++, v0 += 15.5) for (let r = 0; r < 2; r++) {
          const v = v0 + 2.5 + r * 5.0;
          for (let u = umin + 1.4; u < umax; u += 2.6) {
            const x = u * ca - v * sa, y = u * sa + v * ca, h = hash(seed + k * 131 + r * 17 + Math.round(u * 3));
            if (h < 0.25 || !inBox(x, y)) continue;
            const hd = ang + Math.PI / 2, cs = Math.cos(hd), sn = Math.sin(hd);
            if (![[2.2, 0.95], [2.2, -0.95], [-2.2, 0.95], [-2.2, -0.95]].every(([lx, ly]) => inP(x + lx * cs - ly * sn, y + lx * sn + ly * cs, q))) continue;
            const col = 'auto_' + 'abcdef'[Math.floor(hash(seed + Math.round(u * 5) + k * 7 + r) * 6) % 6];
            const body = model.mb(gA, col), gl = model.mb(gA, 'vidrio_auto'), wh = model.mb(gA, 'rueda');
            const sh = (d) => [x + cs * d, y + sn * d];
            cbox(body, x, y, 0.3, 4.3, 1.8, 0.72, hd);
            { const [cx, cy] = sh(-0.25); cbox(gl, cx, cy, 1.02, 2.3, 1.64, 0.5, hd); cbox(body, cx, cy, 1.52, 2.1, 1.6, 0.06, hd); }
            for (const d of [1.35, -1.35]) for (const side of [0.9, -0.9]) { const [wx, wy] = sh(d); cbox(wh, wx - sn * side, wy + cs * side, 0.0, 0.7, 0.25, 0.62, hd); }
            nc++;
          }
        }
      }
      stats.autos = nc;
    }
    const dims0 = [P.xmin, P.ymin, P.xmax, P.ymax];
    if (opts.terreno && opts.terreno.h) { say('Aplicando relieve…', 0.97); const zr = terrainify(model, opts.terreno, opts.relieve || 1, dims0); stats.relieve = +(zr.zmax - zr.zmin).toFixed(1); model.zrange = [zr.zmin, zr.zmax]; }
    if (opts.imagen && opts.imagen.tex) { drape(model, opts.imagen, dims0); stats.satelite = true; }
    if (opts.procTex) procUV(model);
    stats.triangulos = model.triCount();
    stats.segundos = (Date.now() - t0) / 1000;
    stats.ancho = P.xmax - P.xmin; stats.alto = P.ymax - P.ymin;
    model.stats = stats; model.bbox = bbox; model.origin = { lat: P.lat0, lon: P.lon0 }; model.proj = P.proj; model.dims = [P.xmin, P.ymin, P.xmax, P.ymax]; model.roads = roads.map(r => ({ pts: r.pts, w: r.w }));
    model.walls = bl.map(b => ({ id: b.id, outer: b.outer }));
    model.vec = { verde: mpPolys(greenU).map(p => p.outer), vereda: mpPolys(paveU).map(p => p.outer), agua: mpPolys(waterU).map(p => p.outer) };
    say('Listo', 1);
    return model;
  }

  const api = { generate, MATS, Model, MB };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CiudadGen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
