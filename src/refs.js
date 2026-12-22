/* Referencias y paquete de analisis: Mapillary (mobiliario y fotos de calle), capturas propias, mapa con ids,
 * paquete .zip para que una IA lo analice y ajustes (.json) que se cargan de vuelta. Se engancha con CiudadRefs.init(api). */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  let A = null;
  let aj = lsGet('c3d_aj', {});                 // ajustes por edificio (id OSM -> campos)
  let extras = lsGet('c3d_ex', {});             // {arboles, volumenes, arbolesNuevos}
  let caps = [];                                // capturas propias: {file, nota}
  const mly = { cams: [], idx: null, features: [] };
  const BKEYS = ['niveles', 'altura', 'color', 'color_techo', 'techo', 'comercio', 'ritmo', 'zocalo', 'ventanas'];

  function extraOpts() { return { ajustes: aj, mobiliarioReal: mly.features, extras }; }
  function prog(f, t, err) { const p = $('prog2'); p.style.display = f == null ? 'none' : 'block'; if (f != null) p.value = f; $('mlyStat').textContent = t || ''; $('mlyStat').className = err ? 'err' : ''; }
  const busy = b => { for (const id of ['mlyGo', 'pkgGo']) $(id).disabled = b; };

  // ------------------------------------------------------------------ Mapillary
  async function loadMapillary() {
    const model = A.model(), sel = A.sel(); if (!model) return;
    busy(true);
    try {
      Mly.setToken($('tok').value); lsSet('c3d_tok', $('tok').value.trim());
      prog(0.02, 'Buscando fotos de calle en Mapillary…');
      const imgs = await Mly.fetchImages(sel, f => prog(0.02 + 0.5 * f, 'Buscando fotos de calle en Mapillary…'));
      mly.cams = imgs.map(i => Mly.makeCam(i, model.proj)).filter(Boolean); mly.idx = new Mly.CamIndex(mly.cams);
      let msg = imgs.length + ' fotos de calle en la zona (' + mly.cams.length + ' utilizables).';
      if ($('oMobi').checked) {
        prog(0.6, 'Buscando mobiliario detectado…');
        const f = await Mly.fetchFeatures(sel); mly.features = f.items;
        msg += '\nMobiliario real colocado: ' + (Object.entries(f.counts).map(([k, v]) => v + ' ' + k).join(', ') || 'ninguno') + '.';
        prog(0.9, 'Reconstruyendo el modelo…'); await new Promise(r => setTimeout(r, 30)); A.rebuild();
      } else mly.features = [];
      prog(null, msg + (mly.cams.length ? '\nYa puedes descargar el paquete para tu IA.' : ''));
    } catch (e) { console.error(e); prog(null, e.message === 'TOKEN_INVALIDO' ? 'Mapillary no aceptó el token.\nUsa el «Client Token» completo de tu aplicación en mapillary.com/dashboard/developers (forma MLY|números|letras), no el Client ID ni el Client Secret.' : 'Mapillary: ' + (e.message || e), true); }
    busy(false);
  }

  // ------------------------------------------------------------------ capturas propias
  function renderCaps() {
    const box = $('capList');
    box.innerHTML = caps.map((c, i) => '<div class="cap"><img src="' + c.url + '"><div><input type="text" data-i="' + i + '" value="' + esc(c.nota) + '" placeholder="Qué es / dónde (p. ej. «esquina 1 Oriente con 1 Sur, mirando al norte»)"><button class="sm" data-d="' + i + '">Quitar</button></div></div>').join('');
    for (const inp of box.querySelectorAll('input')) inp.oninput = () => { caps[+inp.dataset.i].nota = inp.value; };
    for (const b of box.querySelectorAll('button')) b.onclick = () => { URL.revokeObjectURL(caps[+b.dataset.d].url); caps.splice(+b.dataset.d, 1); renderCaps(); };
    $('capN').textContent = caps.length ? caps.length + ' captura' + (caps.length > 1 ? 's' : '') : '';
  }
  function addCaps(files) { for (const f of files) if (/^image\//.test(f.type)) caps.push({ file: f, nota: '', url: URL.createObjectURL(f) }); renderCaps(); }

  // ------------------------------------------------------------------ mapa con ids (para que la IA cruce fotos y poligonos)
  function drawMap(model, box, ppm, kind) { // box = [x0,y0,x1,y1] en metros locales
    const W = Math.round((box[2] - box[0]) * ppm), H = Math.round((box[3] - box[1]) * ppm), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const X = x => (x - box[0]) * ppm, Y = y => H - (y - box[1]) * ppm;
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, W, H);
    const poly = (ring, fill, stroke) => { g.beginPath(); ring.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); } };
    for (const r of model.vec.vereda) poly(r, '#e2ded3');
    for (const r of model.vec.verde) poly(r, '#bcd7a0', '#8fb274');
    for (const r of model.vec.agua) poly(r, '#a5cbe0');
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const r of model.roads) { g.beginPath(); r.pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.strokeStyle = '#9a9a9a'; g.lineWidth = r.w * ppm; g.stroke(); g.strokeStyle = '#b4b4b4'; g.lineWidth = Math.max(1, r.w * ppm - 3); g.stroke(); }
    // cuadricula cada 50 m (coordenadas locales: X este, Y norte, origen = centro de la zona)
    g.strokeStyle = '#00000022'; g.lineWidth = 1; g.fillStyle = '#00000088'; g.font = '11px sans-serif';
    for (let x = Math.ceil(box[0] / 50) * 50; x <= box[2]; x += 50) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), H); g.stroke(); g.fillText('x=' + x, X(x) + 3, 12); }
    for (let y = Math.ceil(box[1] / 50) * 50; y <= box[3]; y += 50) { g.beginPath(); g.moveTo(0, Y(y)); g.lineTo(W, Y(y)); g.stroke(); g.fillText('y=' + y, 3, Y(y) - 3); }
    if (kind === 'edificios') {
      for (const r of model.buildings) poly(r.outer, '#e9dcc0', '#6b5f4a');
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const r of model.buildings) { let cx = 0, cy = 0; for (const p of r.outer) { cx += p[0]; cy += p[1]; } cx /= r.outer.length; cy /= r.outer.length; if (cx < box[0] || cx > box[2] || cy < box[1] || cy > box[3]) continue;
        g.font = 'bold 10px sans-serif'; g.fillStyle = '#7a1c1c'; g.fillText(String(r.id), X(cx), Y(cy) - 6); g.font = '10px sans-serif'; g.fillStyle = '#1b2a36'; g.fillText(r.lv + 'p · ' + r.h.toFixed(0) + ' m' + (r.est ? '*' : ''), X(cx), Y(cy) + 6); }
    } else {
      for (const r of model.buildings) poly(r.outer, '#e4ded0', '#a8a08c');
      const COL = { redondo: '#4f8a3c', ovalado: '#3f7a52', plano: '#7aa04a', conifero: '#1f5a3a', cipres: '#17492f', palma_alta: '#b86a1c', palma_datilera: '#c9892b', arbusto: '#8fb04a', sauce: '#5a9a66' };
      g.textAlign = 'center'; g.textBaseline = 'middle';
      model.arboles.forEach((t, i) => { if (t.x < box[0] || t.x > box[2] || t.y < box[1] || t.y > box[3]) return; g.beginPath(); g.arc(X(t.x), Y(t.y), Math.max(3, t.copa * ppm * 0.8), 0, 7); g.fillStyle = (COL[t.especie] || '#4f8a3c') + 'cc'; g.fill(); g.strokeStyle = '#0006'; g.stroke(); g.font = '9px sans-serif'; g.fillStyle = '#fff'; g.fillText(String(i), X(t.x), Y(t.y)); });
    }
    g.fillStyle = '#000'; g.textAlign = 'left'; g.font = 'bold 12px sans-serif'; g.fillText('N ↑', W - 40, 20);
    return new Promise(res => c.toBlob(res, 'image/png'));
  }

  // ------------------------------------------------------------------ paquete
  const blobBytes = async b => new Uint8Array(await b.arrayBuffer());
  const txt = s => new TextEncoder().encode(s);
  async function buildPackage() {
    const model = A.model(), sel = A.sel(); if (!model) return; busy(true);
    try {
      const files = [], st = model.stats, org = model.origin;
      const bb = model.dims, w = bb[2] - bb[0], h = bb[3] - bb[1];
      prog(0.03, 'Dibujando mapas con los ids…');
      const mapas = [['mapa_edificios_general', bb, 'edificios', 1600 / Math.max(w, h)], ['mapa_arboles_general', bb, 'arboles', 1600 / Math.max(w, h)]];
      if (Math.max(w, h) > 180) { const mx = (bb[0] + bb[2]) / 2, my = (bb[1] + bb[3]) / 2; [['NO', bb[0], my, mx, bb[3]], ['NE', mx, my, bb[2], bb[3]], ['SO', bb[0], bb[1], mx, my], ['SE', mx, my, bb[2], bb[1] + (my - bb[1])]].forEach(q => { const box = q[0] === 'SE' ? [mx, bb[1], bb[2], my] : [q[1], q[2], q[3], q[4]]; mapas.push(['mapa_edificios_' + q[0], box, 'edificios', 7], ['mapa_arboles_' + q[0], box, 'arboles', 7]); }); }
      for (const [name, box, kind, ppm] of mapas) files.push({ name: 'mapas/' + name + '.png', data: await blobBytes(await drawMap(model, box, ppm, kind)) });
      // edificios
      const edif = model.buildings.map(b => { let cx = 0, cy = 0; for (const p of b.outer) { cx += p[0]; cy += p[1]; } cx /= b.outer.length; cy /= b.outer.length; const ll = [org.lat + cy / 110574, org.lon + cx / (111320 * Math.cos(org.lat * Math.PI / 180))];
        return { id: b.id, nombre: b.name, tipo: b.tipo, direccion: b.dir, niveles: b.lv, altura_m: +b.h.toFixed(1), altura_estimada: b.est, color_actual: b.wall, techo_dos_aguas: b.gable, centro_xy_m: [+cx.toFixed(1), +cy.toFixed(1)], centro_lat_lon: ll.map(v => +v.toFixed(6)), fachadas_m: b.edges.filter(e => !e.covered).map(e => +e.L.toFixed(1)) }; });
      files.push({ name: 'edificios.json', data: txt(JSON.stringify(edif, null, 1)) });
      files.push({ name: 'arboles.json', data: txt(JSON.stringify(model.arboles.map((t, i) => Object.assign({ n: i }, t, { lat_lon: [+(org.lat + t.y / 110574).toFixed(6), +(org.lon + t.x / (111320 * Math.cos(org.lat * Math.PI / 180))).toFixed(6)] })), null, 1)) });
      // fotos de Mapillary
      let nFotos = 0;
      if (mly.idx) {
        const byB = {}, cams = new Map();
        for (const b of model.buildings) { const ph = Mly.photosFor(model, mly.idx, b, 3); if (ph.length) byB[b.id] = ph.map(p => { cams.set(p.cam.id, p.cam); return { foto: p.cam.id, fachada: p.edge, distancia_m: +Math.hypot(p.cam.x - (b.outer[0][0]), p.cam.y - b.outer[0][1]).toFixed(0) }; }); }
        const plazas = {};
        (model.vec.verde || []).forEach((r, k) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } if (Math.abs(a / 2) < 1500) return;
          let cx = 0, cy = 0; for (const p of r) { cx += p[0]; cy += p[1]; } cx /= r.length; cy /= r.length;
          const pick = []; const sorted = mly.idx.near(cx, cy, 90).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
          for (const c of sorted) { if (pick.every(p => Math.hypot(p.x - c.x, p.y - c.y) > 9)) pick.push(c); if (pick.length >= 14) break; }
          if (pick.length) { plazas['area_verde_' + k + '_centro_' + Math.round(cx) + '_' + Math.round(cy)] = pick.map(c => { cams.set(c.id, c); return c.id; }); } });
        const all = [...cams.values()].slice(0, 320), q = all.slice(); let done = 0;
        const meta = {};
        await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const c = q.shift(); try { const r = await fetch(c.img.thumb_1024_url); if (r.ok) { files.push({ name: 'fotos_mapillary/' + c.id + '.jpg', data: new Uint8Array(await r.arrayBuffer()) }); nFotos++; meta[c.id] = { x_m: +c.x.toFixed(1), y_m: +c.y.toFixed(1), rumbo_grados: Math.round(((c.img.computed_compass_angle != null ? c.img.computed_compass_angle : c.img.compass_angle) + 360) % 360), fecha: new Date(c.t).toISOString().slice(0, 10), panoramica: c.type === 'sph' }; } } catch (e) { } prog(0.1 + 0.75 * (++done / all.length), 'Descargando fotos de Mapillary… ' + done + '/' + all.length); } }));
        files.push({ name: 'fotos_mapillary.json', data: txt(JSON.stringify({ fotos: meta, por_edificio: byB, por_area_verde: plazas }, null, 1)) });
      }
      // capturas propias
      const capMeta = [];
      for (let i = 0; i < caps.length; i++) { const f = caps[i].file, nm = String(i + 1).padStart(2, '0') + '_' + f.name.replace(/[^A-Za-z0-9._-]+/g, '_'); files.push({ name: 'capturas/' + nm, data: await blobBytes(f) }); capMeta.push({ archivo: nm, nota: caps[i].nota }); }
      files.push({ name: 'capturas.json', data: txt(JSON.stringify(capMeta, null, 1)) });
      prog(0.9, 'Armando el paquete…');
      files.push({ name: 'modelo_base.glb', data: new Uint8Array(await (await A.glb()).arrayBuffer()) });
      files.push({ name: 'osm.json', data: txt(JSON.stringify(A.osm())) });
      files.push({ name: 'ajustes_actuales.json', data: txt(JSON.stringify(Object.assign({ edificios: aj }, extras), null, 1)) });
      files.push({ name: 'PROMPT.txt', data: txt(PROMPT) });
      files.push({ name: 'LEEME_PARA_IA.md', data: txt(readme(model, sel, nFotos)) });
      const blob = CiudadExport.zip(files); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = A.fname() + '_paquete_para_ia.zip'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      prog(null, 'Paquete listo: ' + (blob.size / 1e6).toFixed(1) + ' MB, ' + nFotos + ' fotos de Mapillary y ' + caps.length + ' capturas tuyas.\nDáselo a tu IA con el prompt (botón «Copiar prompt») y carga aquí el ajustes.json que te devuelva.');
    } catch (e) { console.error(e); prog(null, 'No se pudo preparar el paquete: ' + (e.message || e), true); }
    busy(false);
  }
  const PROMPT = `Eres un asistente que ayuda a afinar un modelo 3D urbano hecho con OpenStreetMap, usando fotos de la zona.

Te adjunto un paquete (.zip) con: el archivo LEEME_PARA_IA.md (léelo primero: explica el contenido y el formato exacto de salida), mapas con el id OSM de cada edificio, edificios.json y arboles.json, fotos de calle de Mapillary con su posición y rumbo, capturas que subió la persona con notas, y el estado actual del modelo.

Tu tarea:
1. Para cada edificio visible en las fotos, estima niveles, altura (m), color de muro, color de techo, tipo de techo (plano, dos_aguas, cuatro_aguas, piramidal, cupula, mansarda o un_agua), si tiene comercio en planta baja y el ritmo de ventanas.
2. Para los árboles de plazas y calles principales indica la especie (redondo, ovalado, plano, conifero, cipres, palma_alta, palma_datilera, sauce, arbusto), altura y copa. Usa "_zonas" para grupos y "arbolesNuevos" para los que falten.
3. Para elementos de plaza (fuente, kiosco, pérgola, monumento, escenario) usa "volumenes".

Reglas:
- No inventes calles ni edificios: todo debe salir de OSM o de las fotos. Si no estás seguro de un dato, no lo incluyas (queda automático).
- Responde con UN solo bloque JSON válido (ajustes.json) con el formato del LEEME, sin texto dentro del JSON. Después del bloque, en 3 a 5 líneas, resume qué cambiaste y qué dudas quedan.
- Si no puedes abrir el .zip, dímelo y te paso las imágenes y los archivos sueltos.`;
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(PROMPT); prog(null, 'Prompt copiado. Pégalo en tu IA junto con el .zip (o las fotos y mapas).'); }
    catch (e) { const t = document.createElement('textarea'); t.value = PROMPT; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); prog(null, 'Prompt copiado.'); } catch (e2) { prog(null, 'No se pudo copiar. El prompt está también en el paquete (PROMPT.txt).', true); } t.remove(); }
  }
  function readme(model, sel, n) {
    const o = model.origin;
    return `# Paquete para afinar el modelo 3D de una zona (para cualquier IA con visión)

Zona: lat ${sel.s.toFixed(5)}..${sel.n.toFixed(5)}, lon ${sel.w.toFixed(5)}..${sel.e.toFixed(5)} (${Math.round(model.stats.ancho)} x ${Math.round(model.stats.alto)} m). Origen del modelo (0,0) = ${o.lat.toFixed(6)}, ${o.lon.toFixed(6)}. X este, Y norte, Z arriba, metros.

## Qué hay aquí
- \`modelo_base.glb\`: modelo generado solo con OpenStreetMap (alturas y colores estimados donde OSM no los tiene).
- \`mapas/\`: planos con el **id OSM de cada edificio** (rojo), niveles y altura actuales, cuadrícula cada 50 m. \`mapa_arboles_*\` numera cada árbol y marca su especie actual.
- \`edificios.json\`, \`arboles.json\`: datos de cada edificio y árbol (centro en metros y en lat/lon, fachadas).
- \`fotos_mapillary/\` + \`fotos_mapillary.json\`: fotos de calle (Mapillary, CC-BY-SA) con posición, rumbo y fecha; \`por_edificio\` dice qué fotos ven cada edificio y \`por_area_verde\` cuáles sirven para plazas y parques.
- \`capturas/\` + \`capturas.json\`: capturas o fotos subidas por la persona (${caps.length}); la nota dice qué son. Son solo referencia personal.
- \`ajustes_actuales.json\`, \`osm.json\`: estado actual y datos de origen.

## Qué hacer
Trabaja como en un levantamiento por fotos: mira los mapas, cruza cada edificio con sus fotos y capturas, y escribe un \`ajustes.json\`. No inventes calles ni edificios: todo sale de OSM o de las fotos. Marca lo que sea estimación. No se extraen imágenes de Street View por script; solo se usan las capturas que la persona subió.
Prioridades: 1) altura y niveles de cada edificio visible, 2) color de muro y de techo, 3) techo plano o a dos aguas, locales comerciales en planta baja y ritmo de ventanas, 4) **vegetación**: especie, altura y copa de cada árbol de las plazas y calles principales (las palmeras, cipreses, coníferas y árboles de copa ancha se ven muy distintos), 5) elementos de la plaza (fuente, kiosco, pérgola, monumento, escenario) con \`volumenes\`.

## Formato de \`ajustes.json\`
\`\`\`json
{
  "edificios": {
    "<id OSM>": { "niveles": 4, "altura": 14.5, "color": "#e9dcc0", "color_techo": "#8e8c86",
                  "techo": "plano|dos_aguas|cuatro_aguas|piramidal|cupula|mansarda|un_agua", "comercio": true, "ritmo": 3.2, "zocalo": 0.9, "ventanas": false }
  },
  "arboles": {
    "<id del árbol en arboles.json>": { "especie": "palma_alta", "altura": 16, "copa": 2.4, "color_copa": "#5f8a45" },
    "_zonas": [ { "centro": [lat, lon], "radio": 25, "especie": "conifero", "altura": 12, "copa": 2.5 },
                { "rect": [lat1, lon1, lat2, lon2], "especie": "redondo" } ]
  },
  "arbolesNuevos": [ { "lat": 0, "lon": 0, "especie": "palma_datilera", "altura": 7, "copa": 3 } ],
  "volumenes": [
    { "tipo": "cilindro", "centro": [lat, lon], "radio": 3.5, "base": 0, "altura": 0.9, "color": "#b9b4a6" },
    { "tipo": "prisma", "poligono": [[lat, lon], [lat, lon], [lat, lon]], "base": 0, "altura": 3, "color": "#8a6a46" },
    { "tipo": "prisma", "centro": [lat, lon], "ancho": 3, "largo": 5, "giro": 30, "altura": 3 },
    { "tipo": "cono|esfera", "centro": [lat, lon], "radio": 1, "altura": 4 }
  ]
}
\`\`\`
Tipos de techo: plano, dos_aguas (caballete sobre el lado largo), cuatro_aguas, piramidal, cupula, mansarda, un_agua. Para edificios con partes de distinta altura o forma, el modelo ya usa las partes (building:part) de OSM cuando existen.
Especies de árbol: redondo, ovalado, plano (copa ancha y baja), conifero, cipres, palma_alta (washingtonia), palma_datilera (phoenix/jubaea), sauce, arbusto. Los campos omitidos se dejan automáticos. En \`edificios\` solo incluye los que cambies.

## Cómo verificar
Carga el \`ajustes.json\` en la app (botón «Cargar ajustes»), revisa en la vista 3D y compara con las fotos. Mapillary: © colaboradores de Mapillary (CC-BY-SA 4.0). Mapa y datos: © colaboradores de OpenStreetMap (ODbL).
${n ? '' : '\n(Este paquete no incluye fotos de Mapillary: no se buscaron antes de prepararlo.)\n'}`;
  }

  // ------------------------------------------------------------------ ajustes
  function saveAj() {
    const blob = new Blob([JSON.stringify(Object.assign({ edificios: aj }, extras), null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ajustes.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function loadAj(file) {
    const fr = new FileReader(); fr.onload = () => {
      try {
        const j = JSON.parse(fr.result), B = j.edificios || j; let nb = 0;
        for (const id in B) { if (id.startsWith('_') || typeof B[id] !== 'object' || ['arboles', 'volumenes', 'arbolesNuevos'].includes(id)) continue; const o = {}, s = B[id]; for (const k of BKEYS) if (s[k] !== undefined) o[k] = s[k]; if (Object.keys(o).length) { aj[id] = Object.assign(aj[id] || {}, o); nb++; } }
        if (j.arboles) extras.arboles = Object.assign(extras.arboles || {}, j.arboles); if (j.volumenes) extras.volumenes = j.volumenes; if (j.arbolesNuevos) extras.arbolesNuevos = j.arbolesNuevos;
        lsSet('c3d_aj', aj); lsSet('c3d_ex', extras); A.rebuild();
        const m = A.model(), ids = new Set(m.buildings.map(b => String(b.id))), fuera = Object.keys(aj).filter(k => !ids.has(k)).length;
        prog(null, 'Ajustes cargados: ' + nb + ' edificios' + (j.arboles ? ', ' + Object.keys(j.arboles).filter(k => k !== '_zonas').length + ' árboles y ' + ((j.arboles._zonas || []).length) + ' zonas de vegetación' : '') + (j.arbolesNuevos ? ', ' + j.arbolesNuevos.length + ' árboles nuevos' : '') + (j.volumenes ? ', ' + j.volumenes.length + ' elementos a medida' : '') + '.' + (fuera ? '\n' + fuera + ' ajustes son de edificios que no están en esta zona (se ignoran).' : ''));
      } catch (e) { console.error(e); prog(null, 'No se pudo leer ese archivo de ajustes: ' + e.message, true); }
    }; fr.readAsText(file);
  }
  function mergeAj(j) { // aplica un objeto de ajustes (formato del LEEME) y devuelve conteos
    const B = j.edificios || {}; let nb = 0;
    for (const id in B) { if (typeof B[id] !== 'object') continue; const o = {}, s = B[id]; for (const k of BKEYS) if (s[k] !== undefined && s[k] !== null) o[k] = s[k]; if (Object.keys(o).length) { aj[id] = Object.assign(aj[id] || {}, o); nb++; } }
    if (j.arboles) { extras.arboles = Object.assign(extras.arboles || {}, j.arboles); if (j.arboles._zonas) extras.arboles._zonas = (extras.arboles._zonas || []).concat(j.arboles._zonas.filter(z => !(extras.arboles._zonas || []).some(q => JSON.stringify(q) === JSON.stringify(z)))); }
    if (j.volumenes) extras.volumenes = (extras.volumenes || []).concat(j.volumenes);
    if (j.arbolesNuevos) extras.arbolesNuevos = (extras.arbolesNuevos || []).concat(j.arbolesNuevos);
    lsSet('c3d_aj', aj); lsSet('c3d_ex', extras); return nb;
  }
  function clearAj() { aj = {}; extras = {}; lsSet('c3d_aj', aj); lsSet('c3d_ex', extras); A.rebuild(); prog(null, 'Ajustes borrados.'); }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function init(api) {
    A = api; $('tok').value = lsGet('c3d_tok', '') || ''; $('tok').onchange = () => lsSet('c3d_tok', $('tok').value.trim()); $('pmCopy').onclick = copyPrompt;
    $('mlyGo').onclick = loadMapillary; $('pkgGo').onclick = buildPackage; $('ajSave').onclick = saveAj; $('ajClear').onclick = clearAj;
    $('ajLoad').onclick = () => $('ajLoadF').click(); $('ajLoadF').onchange = e => { if (e.target.files[0]) loadAj(e.target.files[0]); e.target.value = ''; };
    $('capIn').onchange = e => { addCaps(e.target.files); e.target.value = ''; };
    const dz = $('capDrop'); dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over'); dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); addCaps(e.dataTransfer.files); };
    addEventListener('paste', e => { const f = [...(e.clipboardData && e.clipboardData.files || [])]; if (f.length && A.model()) addCaps(f); });
  }
  function onModel(isNew) { if (isNew) { mly.cams = []; mly.idx = null; mly.features = []; $('mlyStat').textContent = ''; } }
  root.CiudadRefs = { init, extraOpts, onModel, mergeAj, getMly: () => mly, getCaps: () => caps, getAj: () => aj, getExtras: () => extras };
})(typeof globalThis !== 'undefined' ? globalThis : this);
