/* Interfaz: mapa para elegir la zona, descarga de OpenStreetMap (Overpass), generacion, vista 3D y exportacion. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const M2LAT = 1 / 110574;
  const PRESETS = [
    ['Plaza de Armas, Talca', -35.4265289, -71.6659967],
    ['Plaza de Armas, Santiago', -33.43704, -70.65058],
    ['Plaza Sotomayor, Valparaíso', -33.03725, -71.62737],
    ['Plaza de Armas, Cusco', -13.51693, -71.97868],
    ['Plaza Mayor, Madrid', 40.41540, -3.70740],
  ];
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
  const MAXSIDE = 1000, WARNSIDE = 600;
  let map, rect, polyPts = [], polyLayer = null, polyRub = null, sel = null, mode = 'square', cornerA = null, rubber = null, osmData = null, model = null, label = 'zona', genSel = null;
  const state = { three: null };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }

  // ------------------------------------------------------------------ mapa y seleccion
  function dims(b) {
    const lat0 = (b.s + b.n) / 2, w = (b.e - b.w) * 111320 * Math.cos(lat0 * Math.PI / 180), h = (b.n - b.s) * 110574;
    return { w, h };
  }
  function polyArea(poly) { const lat0 = poly.reduce((a, q) => a + q[0], 0) / poly.length, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574; let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += (p[1] * kx) * (q[0] * ky) - (q[1] * kx) * (p[0] * ky); } return Math.abs(a / 2); }
  function bboxOf(pts) { let s = 90, n = -90, w = 180, e = -180; for (const q of pts) { s = Math.min(s, q[0]); n = Math.max(n, q[0]); w = Math.min(w, q[1]); e = Math.max(e, q[1]); } return { s, n, w, e }; }
  function clearPoly() { polyPts = []; if (polyLayer) { map.removeLayer(polyLayer); polyLayer = null; } if (polyRub) { map.removeLayer(polyRub); polyRub = null; } $('polyBar').style.display = 'none'; }
  function drawPoly() {
    if (polyLayer) map.removeLayer(polyLayer);
    polyLayer = L.layerGroup().addTo(map);
    if (polyPts.length > 1) L.polyline(polyPts, { color: '#d97b00', weight: 2, dashArray: '5 5', interactive: false }).addTo(polyLayer);
    polyPts.forEach((q, i) => L.circleMarker(q, { radius: i === 0 ? 7 : 4, color: '#d97b00', weight: 2, fillColor: i === 0 ? '#ffd9a0' : '#fff', fillOpacity: 1, interactive: false }).addTo(polyLayer));
    $('polyBar').style.display = 'flex'; $('pClose').disabled = polyPts.length < 3; $('pUndo').disabled = !polyPts.length;
    showHint(polyPts.length < 3 ? 'Haz clic para marcar los vértices (mínimo 3)' : 'Sigue marcando, o cierra: clic en el primer punto, doble clic o Enter');
  }
  function closePoly() {
    if (polyPts.length < 3) return;
    const pts = polyPts.slice(); clearPoly(); const bb = bboxOf(pts); bb.poly = pts; setSel(bb); label = 'zona';
    showHint('Zona irregular fijada. Haz clic de nuevo para dibujar otra.'); setTimeout(hideHint, 2500);
  }
  function squareAround(lat, lon, size) {
    const dy = size / 2 * M2LAT, dx = size / 2 / (111320 * Math.cos(lat * Math.PI / 180));
    return { s: lat - dy, n: lat + dy, w: lon - dx, e: lon + dx };
  }
  function setSel(b) {
    sel = b;
    if (rect) map.removeLayer(rect);
    if (!b) { $('info').textContent = 'Todavía no hay zona. Haz clic en el mapa.'; $('info').className = ''; $('gen').disabled = true; return; }
    rect = b.poly ? L.polygon(b.poly, { color: '#0f6e8c', weight: 2, fillOpacity: .12, interactive: false }).addTo(map) : L.rectangle([[b.s, b.w], [b.n, b.e]], { color: '#0f6e8c', weight: 2, fillOpacity: .12, interactive: false }).addTo(map);
    const d = dims(b), ha = (b.poly ? polyArea(b.poly) : d.w * d.h) / 10000;
    let txt = (b.poly ? 'Zona irregular: ' + b.poly.length + ' vértices, ' + ha.toFixed(1) + ' ha\nCaja envolvente: ' + Math.round(d.w) + ' × ' + Math.round(d.h) + ' m' : 'Zona: ' + Math.round(d.w) + ' × ' + Math.round(d.h) + ' m  (' + ha.toFixed(1) + ' ha)') + '\nCentro: ' + ((b.s + b.n) / 2).toFixed(5) + ', ' + ((b.w + b.e) / 2).toFixed(5), cls = '';
    if (Math.max(d.w, d.h) > MAXSIDE) { txt += '\nDemasiado grande: máximo ' + MAXSIDE + ' m por lado.'; cls = 'bad'; }
    else if (Math.max(d.w, d.h) > WARNSIDE) { txt += '\nZona grande: puede tardar y pesar bastante.'; cls = 'warn'; }
    $('info').textContent = txt; $('info').className = cls; $('gen').disabled = cls === 'bad';
    lsSet('c3d_sel', JSON.stringify(b));
  }
  function setMode(m) {
    mode = m; cornerA = null; hideHint(); clearPoly(); if (map) { if (m === 'poly') map.doubleClickZoom.disable(); else map.doubleClickZoom.enable(); }
    if (rubber) { map.removeLayer(rubber); rubber = null; }
    for (const id of ['mSquare', 'mFree', 'mPoly', 'mView']) $(id).classList.toggle('on', id === { square: 'mSquare', free: 'mFree', poly: 'mPoly', view: 'mView' }[m]);
    $('sizeRow').style.display = m === 'square' ? 'block' : 'none';
    if (m === 'free') showHint('Haz clic en una esquina y luego en la esquina opuesta');
    if (m === 'poly') { drawPoly(); }
    if (m === 'view') {
      const b = map.getBounds(), c = b.getCenter(), d = dims({ s: b.getSouth(), n: b.getNorth(), w: b.getWest(), e: b.getEast() });
      if (Math.max(d.w, d.h) <= MAXSIDE) setSel({ s: b.getSouth(), n: b.getNorth(), w: b.getWest(), e: b.getEast() });
      else setSel(squareAround(c.lat, c.lng, 600));
      showHint('Se usa lo que ves en el mapa; acércate o aléjate y vuelve a pulsar');
      setTimeout(hideHint, 3500);
    }
  }
  function showHint(t) { $('hint').textContent = t; $('hint').style.display = 'block'; }
  function hideHint() { $('hint').style.display = 'none'; }
  function onMapClick(e) {
    if (mode === 'poly') {
      if (polyPts.length >= 3) { const f = map.latLngToContainerPoint(polyPts[0]), c = map.latLngToContainerPoint(e.latlng); if (Math.hypot(f.x - c.x, f.y - c.y) < 12) { closePoly(); return; } }
      polyPts.push([e.latlng.lat, e.latlng.lng]); drawPoly(); return;
    }
    if (mode === 'square') { setSel(squareAround(e.latlng.lat, e.latlng.lng, +$('size').value)); label = 'zona'; }
    else if (mode === 'free') {
      if (!cornerA) { cornerA = e.latlng; showHint('Ahora haz clic en la esquina opuesta'); }
      else {
        const a = cornerA, b = e.latlng; cornerA = null; if (rubber) { map.removeLayer(rubber); rubber = null; }
        setSel({ s: Math.min(a.lat, b.lat), n: Math.max(a.lat, b.lat), w: Math.min(a.lng, b.lng), e: Math.max(a.lng, b.lng) });
        showHint('Zona fijada. Haz clic de nuevo para empezar otra.'); setTimeout(hideHint, 2500); label = 'zona';
      }
    }
  }
  function onMapMove(e) {
    if (mode === 'poly' && polyPts.length) {
      const l = polyPts[polyPts.length - 1], pts = [l, [e.latlng.lat, e.latlng.lng]].concat(polyPts.length >= 3 ? [polyPts[0]] : []);
      if (!polyRub) polyRub = L.polyline(pts, { color: '#d97b00', weight: 1.5, dashArray: '2 6', interactive: false }).addTo(map); else polyRub.setLatLngs(pts);
    }
    if (mode === 'free' && cornerA) {
      const a = cornerA, b = e.latlng, bb = [[Math.min(a.lat, b.lat), Math.min(a.lng, b.lng)], [Math.max(a.lat, b.lat), Math.max(a.lng, b.lng)]];
      if (!rubber) rubber = L.rectangle(bb, { color: '#d97b00', weight: 2, dashArray: '5 5', fillOpacity: .08, interactive: false }).addTo(map); else rubber.setBounds(bb);
    }
  }
  async function search() {
    const q = $('q').value.trim(); if (!q) return;
    $('status').className = ''; $('status').textContent = 'Buscando…';
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=es&q=' + encodeURIComponent(q));
      const j = await r.json();
      if (!j.length) { $('status').textContent = 'No encontré ese lugar. Prueba con ciudad y país.'; return; }
      goTo(+j[0].lat, +j[0].lon, j[0].display_name.split(',').slice(0, 2).join(','));
      $('status').textContent = '';
    } catch (e) { $('status').className = 'err'; $('status').textContent = 'No se pudo buscar (¿sin internet?). Puedes mover el mapa a mano.'; }
  }
  function goTo(lat, lon, name) {
    map.setView([lat, lon], 17); setMode('square'); setSel(squareAround(lat, lon, +$('size').value)); label = name || 'zona';
  }

  // ------------------------------------------------------------------ descarga OSM
  function query(b, light) {
    const m = 0.0004, bb = (b.s - m) + ',' + (b.w - m) + ',' + (b.n + m) + ',' + (b.e + m), A = '(' + bb + ');';
    const core = 'way["building"]' + A + 'relation["building"]["type"="multipolygon"]' + A + 'way["highway"]' + A;
    const lite = 'way["leisure"~"^(park|garden)$"]' + A + 'way["natural"="water"]' + A;
    const full = 'way["building:part"]' + A + 'relation["building:part"]["type"="multipolygon"]' + A +
      'way["leisure"~"^(park|garden|playground|recreation_ground|common|pitch)$"]' + A + 'relation["leisure"~"^(park|garden|recreation_ground)$"]' + A +
      'way["landuse"~"^(grass|recreation_ground|village_green|forest|meadow|cemetery)$"]' + A +
      'way["natural"~"^(water|wood|scrub|grassland|tree_row)$"]' + A + 'relation["natural"="water"]' + A +
      'way["barrier"~"^(wall|fence|retaining_wall|city_wall|hedge)$"]' + A + 'way["amenity"="parking"]' + A + 'way["place"="square"]' + A +
      'node["natural"="tree"]' + A + 'node["highway"~"^(street_lamp|traffic_signals|crossing|bus_stop)$"]' + A;
    return '[out:json][timeout:90];(' + core + (light ? lite : full) + ');out geom;';
  }
  let abortCtl = null;
  async function download(b) {
    // los servidores publicos de Overpass se saturan: se consultan en paralelo (escalonados) y gana el primero que responde
    let q = query(b).replace('[timeout:90]', '[timeout:55]'); const errs = [];
    for (let round = 0; round < 3; round++) {
      if (round) q = query(b, true).replace('[timeout:90]', '[timeout:55]'); // reintento con consulta liviana: edificios, calles, parques y agua
      const ctl = new AbortController(); abortCtl = ctl; const timer = setTimeout(() => ctl.abort(), 65000);
      status('Descargando datos de OpenStreetMap…' + (round ? ' (intento ' + (round + 1) + '/3, consulta simplificada)' : '') + '\nconsultando ' + OVERPASS.length + ' servidores a la vez', 0.1);
      const one = (url, i) => new Promise(r => setTimeout(r, i * 2500)).then(async () => {
        if (ctl.signal.aborted) throw new Error('cancelado');
        const host = new URL(url).host;
        try {
          const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, referrerPolicy: 'no-referrer', signal: ctl.signal });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch (e) { throw new Error('el servidor respondió con un error (saturado)'); } if (j.remark && !(j.elements || []).length) throw new Error(j.remark.slice(0, 60));
          return { j, host };
        } catch (e) { errs.push(host + ': ' + (e.name === 'AbortError' ? 'tiempo agotado' : (e.message || 'sin respuesta'))); throw e; }
      });
      try { const w = await Promise.any(OVERPASS.map(one)); clearTimeout(timer); ctl.abort(); return w.j; }
      catch (e) { clearTimeout(timer); ctl.abort(); }
      if (round < 2) { status('Los servidores de OpenStreetMap están ocupados. Reintentando en 6 s…', 0.1); await new Promise(r => setTimeout(r, 6000)); }
    }
    throw new Error('No se pudo descargar OpenStreetMap. Los servidores públicos (Overpass) suelen saturarse; prueba en unos minutos o con una zona más pequeña (200–300 m).\nDetalle: ' + [...new Set(errs)].slice(-5).join(' · '));
  }
  function status(t, f, err) { $('status').className = err ? 'err' : ''; $('status').textContent = t; const p = $('prog'); if (f == null) p.style.display = 'none'; else { p.style.display = 'block'; p.value = f; } }

  function baseOpts() { return Object.assign({ ventanas: $('oWin').checked, arboles: $('oTree').checked, mobiliario: $('oFurn').checked, detalles: cfg.oDet, fachadas: cfg.oFac, procTex: cfg.oTex, terreno: geoD.terreno, relieve: +cfg.rel || 1, imagen: geoD.imagen }, CiudadRefs.extraOpts()); }
  let geoD = { terreno: null, imagen: null, notas: [] };
  function rebuild() { model = CiudadGen.generate(osmData, genSel, baseOpts()); CiudadTex.attach(model); buildScene(model, true); showResults(model);  }
  async function generate() {
    if (!sel) return;
    $('gen').disabled = true; $('results').hidden = true;
    try {
      osmData = await download(sel);
      const n = (osmData.elements || []).length;
      if (!n) throw new Error('OpenStreetMap no devolvió datos para esta zona.');
      genSel = Object.assign({}, sel); CiudadRefs.onModel(true); geoD = { terreno: null, imagen: null, notas: [] };
      if (cfg.oTer) { try { status('Descargando relieve del terreno…', 0.2); geoD.terreno = await CiudadGeo.terreno(genSel, f => status('Descargando relieve del terreno…', 0.2 + 0.05 * f)); } catch (e) { console.warn(e); geoD.notas.push('Relieve no disponible (' + (e.message || e) + '): el terreno quedó plano.'); } }
      if (cfg.oSat) { try { status('Descargando imagen aérea…', 0.25); geoD.imagen = await CiudadGeo.imagen(genSel, f => status('Descargando imagen aérea…', 0.25 + 0.05 * f)); } catch (e) { console.warn(e); geoD.notas.push('Imagen aérea no disponible (' + (e.message || e) + ').'); } }
      status('Generando modelo 3D… (' + n + ' elementos)', 0.3);
      await new Promise(r => setTimeout(r, 30));
      model = CiudadGen.generate(osmData, genSel, baseOpts(), (m, f) => status(m, 0.3 + 0.6 * f)); CiudadTex.attach(model);
      status('Armando la vista 3D…', 0.95); await new Promise(r => setTimeout(r, 30));
      show3D(model);
      showResults(model);
      status(geoD.notas.join('\n'), null, !!geoD.notas.length);
    } catch (e) { console.error(e); status(e.message || String(e), null, true); }
    $('gen').disabled = false;
  }

  // ------------------------------------------------------------------ vista 3D
  function buildScene(model, keepView) {
    const T = state.three;
    if (T.mesh) { T.scene.remove(T.mesh); T.mesh.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    const byMat = {}, uvMat = {};
    for (const g of model.groups) for (const k in g.m) { (byMat[k] || (byMat[k] = [])).push(g.m[k].p); if (g.m[k].uv) (uvMat[k] || (uvMat[k] = [])).push(g.m[k].uv); }
    const colMat = {};
    for (const g of model.groups) {
      let zb = null; if (g.cat === 'Edificios') { zb = 1e9; for (const k in g.m) { const p = g.m[k].p; for (let i = 2; i < p.length; i += 3) if (p[i] < zb) zb = p[i]; } }
      for (const k in g.m) { const p = g.m[k].p, c = new Float32Array(p.length); for (let i = 0; i < p.length; i += 3) { const f = zb == null ? 1 : 1 - 0.28 * Math.exp(-(p[i + 2] - zb) / 2.6); c[i] = c[i + 1] = c[i + 2] = f; } (colMat[k] || (colMat[k] = [])).push(c); }
    }
    const root = new THREE.Group(); const zUp = new THREE.Group(); zUp.rotation.x = -Math.PI / 2; root.add(zUp);
    for (const k in byMat) {
      let n = 0; for (const a of byMat[k]) n += a.length; const pos = new Float32Array(n); let o = 0; for (const a of byMat[k]) { pos.set(a, o); o += a.length; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.computeVertexNormals(); if (k.startsWith('copa_')) smoothNormals(geo);
      { const cc = new Float32Array(n); let oc = 0; for (const a of colMat[k]) { cc.set(a, oc); oc += a.length; } geo.setAttribute('color', new THREE.BufferAttribute(cc, 3)); }
      const [c, op] = model.mats[k]; const glass = k === 'ventana' || k === 'vitrina' || k === 'vidrio_auto';
      const mat = glass ? new THREE.MeshStandardMaterial({ color: c, roughness: .07, metalness: .85, envMapIntensity: 1.3, transparent: op < 1, opacity: Math.max(op, .8), vertexColors: true, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ color: c, roughness: k === 'agua' ? .04 : .93, metalness: k === 'agua' ? .6 : 0, envMapIntensity: k === 'agua' ? 1.7 : .45, transparent: op < 1, opacity: op, vertexColors: true, side: THREE.DoubleSide });
      if (uvMat[k] && model.tex[k]) { { let nu = 0; for (const a of uvMat[k]) nu += a.length; const uu = new Float32Array(nu); let oo = 0; for (const a of uvMat[k]) { uu.set(a, oo); oo += a.length; } geo.setAttribute('uv', new THREE.BufferAttribute(uu, 2)); } const tx = new THREE.CanvasTexture(model.tex[k].canvas); tx.encoding = THREE.sRGBEncoding; tx.anisotropy = 8; if (model.tex[k].repeat) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; } mat.map = tx; if (model.tex[k].baked) mat.color.set('#ffffff'); mat.roughness = 1; if (!model.tex[k].baked || ['asfalto', 'vereda', 'cesped', 'suelo', 'estacionamiento'].includes(k)) { mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1; } }
      if (['asfalto', 'cesped', 'cebra', 'agua', 'estacionamiento', 'linea_amarilla', 'linea_blanca'].includes(k)) { mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1; }
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = !['suelo', 'asfalto', 'cesped', 'cebra', 'agua', 'estacionamiento', 'satelite', 'linea_amarilla', 'linea_blanca'].includes(k); mesh.receiveShadow = true; zUp.add(mesh);
    }
    T.mesh = root; T.scene.add(root);
    const half = Math.max(model.stats.ancho, model.stats.alto) / 2;
    T.half = half; const sh = T.sun.shadow.camera; sh.left = -half * 1.2; sh.right = half * 1.2; sh.top = half * 1.2; sh.bottom = -half * 1.2; sh.far = half * 5; sh.updateProjectionMatrix();
    T.sun.target.position.set(0, 0, 0); setSun(+$('hour').value);
    if (!keepView) setView('aerea');
  }
  function smoothNormals(geo) { // normales promediadas por posicion: copas redondeadas en vez de facetadas
    const p = geo.attributes.position.array, n = geo.attributes.normal.array, acc = new Map(), key = i => Math.round(p[i] * 40) + ',' + Math.round(p[i + 1] * 40) + ',' + Math.round(p[i + 2] * 40);
    for (let i = 0; i < p.length; i += 3) { const k = key(i); let a = acc.get(k); if (!a) acc.set(k, a = [0, 0, 0]); a[0] += n[i]; a[1] += n[i + 1]; a[2] += n[i + 2]; }
    for (let i = 0; i < p.length; i += 3) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]); if (l < 0.35) continue; n[i] = a[0] / l; n[i + 1] = a[1] / l; n[i + 2] = a[2] / l; }
    geo.attributes.normal.needsUpdate = true;
  }
  function makeEnv(pm) { // entorno: gradiente de cielo y suelo, para reflejos en vidrios y luz ambiente
    const d = isDark(), g = new THREE.SphereGeometry(50, 32, 16), col = [], pos = g.attributes.position;
    const top = new THREE.Color(d ? '#16212c' : '#5f95cc'), hor = new THREE.Color(d ? '#2a3d4f' : '#dfe9ef'), bot = new THREE.Color(d ? '#1a1d20' : '#7d7a70');
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) / 50, c = y > 0 ? hor.clone().lerp(top, Math.pow(y, 0.6)) : hor.clone().lerp(bot, Math.min(1, -y * 3)); col.push(c.r, c.g, c.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const sc = new THREE.Scene(); sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    return pm.fromScene(sc, 0.03).texture;
  }
  function initThree() {
    if (state.three) return state.three;
    const el = $('view3d'), r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.9;
    el.appendChild(r.domElement);
    const scene = new THREE.Scene(); scene.background = skyTexture(); scene.fog = new THREE.Fog(isDark() ? '#24384a' : '#dbe7ee', 700, 3200);
    const cam = new THREE.PerspectiveCamera(45, 1, 1, 6000);
    const pm = new THREE.PMREMGenerator(r); scene.environment = makeEnv(pm);
    const ctl = new THREE.OrbitControls(cam, r.domElement); ctl.maxPolarAngle = Math.PI * .497; ctl.enableDamping = true;
    const hemi = new THREE.HemisphereLight('#dcebff', '#8a8573', .3); scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff1d8', 1.0); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.radius = 2; sun.shadow.bias = -.0006; sun.shadow.normalBias = .4; scene.add(sun, sun.target);
    state.three = { r, scene, cam, ctl, sun, pm, hemi };
    const resize = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
    addEventListener('resize', resize); state.three.resize = resize;
    (function loop() { requestAnimationFrame(loop); if (el.style.display !== 'none') { ctl.update(); r.render(scene, cam); } })();
    return state.three;
  }
  function setSun(h) { // hora local aproximada -> posicion, color e intensidad del sol (hemisferio segun la latitud de la zona)
    const T = state.three; if (!T) return; $('hourV').textContent = String(Math.floor(h)).padStart(2, '0') + ':' + (h % 1 ? '30' : '00');
    const lat = genSel ? (genSel.s + genSel.n) / 2 : -35, sg = lat < 0 ? -1 : 1, az = (lat < 0 ? 0 : 180) + sg * (h - 12) * 15;
    const el = Math.max(4, 68 * Math.sin(Math.PI * (h - 6) / 12)) * Math.PI / 180, a = az * Math.PI / 180, D = (T.half || 200) * 2.6, k = Math.sin(el);
    T.sun.position.set(Math.cos(el) * Math.sin(a) * D, Math.sin(el) * D, -Math.cos(el) * Math.cos(a) * D);
    T.sun.color.set(new THREE.Color('#ff9a55').lerp(new THREE.Color('#fff1d8'), Math.min(1, k * 2.2)));
    T.sun.intensity = 0.35 + 0.75 * Math.min(1, k * 1.8); T.hemi.intensity = 0.2 + 0.12 * Math.min(1, k * 2);
  }
  function setView(v) {
    const T = state.three; if (!T) return; const h = T.half || 200;
    const P = { aerea: [h * 1.0, h * 1.05, h * 1.15, 0, 0, 0], cenital: [0, h * 2.6, 0.01, 0, 0, 0], calle: [-h * .25, 1.7, h * .7, 0, 6, -h * .2] }[v];
    T.cam.position.set(P[0], P[1], P[2]); T.ctl.target.set(P[3], P[4], P[5]); T.cam.far = h * 14; T.cam.updateProjectionMatrix(); T.ctl.update();
  }
  function show3D(model) {
    const T = initThree(); showTab('3d'); T.resize(); buildScene(model);
  }
  function showTab(t) {
    $('map').style.display = t === 'map' ? 'block' : 'none'; $('view3d').style.display = t === '3d' ? 'block' : 'none'; $('views').style.display = t === '3d' ? 'flex' : 'none';
    $('tMap').classList.toggle('on', t === 'map'); $('t3d').classList.toggle('on', t === '3d'); $('t3d').disabled = !model;
    if (t === 'map') setTimeout(() => map.invalidateSize(), 50); else if (state.three) setTimeout(() => state.three.resize(), 50);
  }

  // ------------------------------------------------------------------ resultados y descargas
  function fname() { const c = model.origin; return 'ciudad3d_' + c.lat.toFixed(4) + '_' + c.lon.toFixed(4) + '_' + Math.round(model.stats.ancho) + 'm'; }
  function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
  function showResults(m) {
    const s = m.stats;
    $('stats').innerHTML = '<b>' + s.edificios + '</b> edificios (' + s.estimados + ' con altura estimada) · <b>' + s.calles + '</b> calles · <b>' + s.arboles + '</b> árboles' + (s.faroles ? ' · ' + s.faroles + ' luminarias' : '') + '<br>' + Math.round(s.triangulos / 1000) + ' mil triángulos · generado en ' + s.segundos.toFixed(1) + ' s';
    $('results').hidden = false;
  }
  function glbScene() {
    const root = new THREE.Group(); root.name = 'Ciudad3D'; const zUp = new THREE.Group(); zUp.rotation.x = -Math.PI / 2; zUp.name = 'ZUp'; root.add(zUp);
    const cats = {}, matCache = {};
    for (const g of model.groups) {
      const cg = cats[g.cat] || (cats[g.cat] = Object.assign(new THREE.Group(), { name: g.cat })); if (!cg.parent) zUp.add(cg);
      const gg = new THREE.Group(); gg.name = g.name;
      for (const k in g.m) {
        if (!g.m[k].p.length) continue; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.m[k].p), 3)); geo.computeVertexNormals();
        if (g.m[k].uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.m[k].uv), 2));
        const [c, op] = model.mats[k]; const mat = matCache[k] || (matCache[k] = Object.assign(new THREE.MeshStandardMaterial({ color: c, roughness: .92, metalness: 0, transparent: op < 1, opacity: op }), { name: k }));
        if (g.m[k].uv && model.tex[k] && !mat.map) { mat.map = new THREE.CanvasTexture(model.tex[k].canvas); mat.map.encoding = THREE.sRGBEncoding; if (model.tex[k].repeat) mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; if (model.tex[k].baked) mat.color.set('#ffffff'); }
        const me = new THREE.Mesh(geo, mat); me.name = g.name + '_' + k; gg.add(me);
      }
      cg.add(gg);
    }
    return root;
  }
  function exportGLB() {
    return new Promise((res, rej) => new THREE.GLTFExporter().parse(glbScene(), b => res(new Blob([b], { type: 'model/gltf-binary' })), { binary: true }));
  }
  async function dl(kind) {
    const base = fname(); $('dl').querySelectorAll('button').forEach(b => b.disabled = true); status('Preparando ' + kind + '…', null);
    await new Promise(r => setTimeout(r, 30));
    try {
      await CiudadTex.ensureJpg(model);
      if (kind === 'glb') saveBlob(await exportGLB(), base + '.glb');
      else if (kind === 'dae') { const dae = CiudadExport.toDAE(model), tf = CiudadExport.textureFiles(model);
        if (tf.length) saveBlob(CiudadExport.zip([{ name: base + '.dae', data: new TextEncoder().encode(dae) }].concat(tf)), base + '_dae_con_texturas.zip'); else saveBlob(new Blob([dae], { type: 'model/vnd.collada+xml' }), base + '.dae'); }
      else if (kind === 'obj') { const o = CiudadExport.toOBJ(model, base + '.mtl'), tf = CiudadExport.textureFiles(model), enc = new TextEncoder();
        if (tf.length) saveBlob(CiudadExport.zip([{ name: base + '.obj', data: enc.encode(o.obj) }, { name: base + '.mtl', data: enc.encode(o.mtl) }].concat(tf)), base + '_obj_con_texturas.zip');
        else { saveBlob(new Blob([o.obj], { type: 'text/plain' }), base + '.obj'); setTimeout(() => saveBlob(new Blob([o.mtl], { type: 'text/plain' }), base + '.mtl'), 400); } }
      else if (kind === 'osm') saveBlob(new Blob([JSON.stringify(osmData)], { type: 'application/json' }), base + '_osm.json');
      else if (kind === 'zip') {
        const enc = new TextEncoder(), o = CiudadExport.toOBJ(model, base + '.mtl'), glb = new Uint8Array(await (await exportGLB()).arrayBuffer());
        const readme = 'Modelo urbano 3D generado desde OpenStreetMap (ODbL, © colaboradores de OpenStreetMap).\nZ arriba, metros, origen = centro de la zona (' + model.origin.lat.toFixed(6) + ', ' + model.origin.lon.toFixed(6) + ').\n' +
          'SketchUp: Archivo > Importar > COLLADA (.dae). Un grupo por edificio dentro de "Edificios".\nAlturas, colores y ventanas son estimados salvo que OpenStreetMap los tenga; el terreno es plano.\n_ligero.dae no incluye vegetación.\n';
        saveBlob(CiudadExport.zip([{ name: base + '.dae', data: enc.encode(CiudadExport.toDAE(model)) }, { name: base + '_ligero.dae', data: enc.encode(CiudadExport.toDAE(model, { skipCats: ['Vegetacion'] })) },
          { name: base + '.obj', data: enc.encode(o.obj) }, { name: base + '.mtl', data: enc.encode(o.mtl) }, { name: base + '.glb', data: glb }, { name: 'LEEME.txt', data: enc.encode(readme + (model.tex && Object.keys(model.tex).length ? 'Las carpetas de texturas (textures/) deben quedar junto al .dae/.obj al abrirlos.\n' : '') + 'Fotos y objetos detectados: © colaboradores de Mapillary (CC-BY-SA 4.0), https://www.mapillary.com\n') }].concat(CiudadExport.textureFiles(model))), base + '.zip');
      }
      status('', null);
    } catch (e) { console.error(e); status('No se pudo exportar: ' + (e.message || e), null, true); }
    $('dl').querySelectorAll('button').forEach(b => b.disabled = false);
  }


  // ------------------------------------------------------------------ configuracion y tema
  const CFG_DEF = { tema: 'auto', base: 'calles', oWin: true, oTree: true, oFurn: true, oMobi: true, oDet: true, oFac: true, oTex: true, oTer: true, oSat: false, rel: '1' };
  let cfg = Object.assign({}, CFG_DEF, (() => { try { return JSON.parse(lsGet('c3d_cfg')) || {}; } catch (e) { return {}; } })()), baseLayer = null;
  const isDark = () => document.documentElement.classList.contains('dark');
  const skyColor = () => isDark() ? '#1b2a36' : '#cfe3ef';
  function skyTexture() { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256), d = isDark();
    gr.addColorStop(0, d ? '#0d1620' : '#6fa6d6'); gr.addColorStop(0.55, d ? '#1b2a36' : '#b9d6ea'); gr.addColorStop(1, d ? '#24384a' : '#e6eef2'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; }
  function applyTheme() {
    const dark = cfg.tema === 'dark' || (cfg.tema === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.querySelectorAll('[data-th]').forEach(b => b.classList.toggle('on', b.dataset.th === cfg.tema));
    $('bTheme').textContent = dark ? '☀' : '☾';
    const T = state.three; if (T) { const c = skyColor(); T.scene.background = skyTexture(); T.scene.fog.color.set(isDark() ? '#24384a' : '#dbe7ee'); T.scene.environment = makeEnv(T.pm); }
  }
  function applyBase() {
    if (baseLayer) map.removeLayer(baseLayer);
    const sat = cfg.base === 'sat';
    baseLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/' + (sat ? 'World_Imagery' : 'World_Street_Map') + '/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: (sat ? 'Imágenes © Esri, Maxar, Earthstar Geographics' : 'Mapa base © Esri, HERE, Garmin') + ', © colaboradores de OpenStreetMap' }).addTo(map);
    baseLayer.bringToBack();
  }
  function initCfg() {
    const save = () => { try { localStorage.setItem('c3d_cfg', JSON.stringify(cfg)); } catch (e) { } };
    $('cRel').value = String(cfg.rel); $('cRel').onchange = () => { cfg.rel = $('cRel').value; save(); };
    for (const id of ['oWin', 'oTree', 'oFurn', 'oMobi', 'oDet', 'oFac', 'oTex', 'oTer', 'oSat']) { $(id).checked = !!cfg[id]; $(id).onchange = () => { cfg[id] = $(id).checked; save(); }; }
    $('cBase').value = cfg.base; $('cBase').onchange = () => { cfg.base = $('cBase').value; save(); applyBase(); };
    document.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { cfg.tema = b.dataset.th; save(); applyTheme(); });
    $('bTheme').onclick = () => { cfg.tema = isDark() ? 'light' : 'dark'; save(); applyTheme(); };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (cfg.tema === 'auto') applyTheme(); });
    $('bCfg').onclick = () => $('cfg').showModal();
    $('cfg').addEventListener('click', e => { if (e.target === $('cfg')) $('cfg').close(); });
    $('cClear').onclick = () => { for (const k of ['c3d_aj', 'c3d_ex', 'c3d_tok']) { try { localStorage.removeItem(k); } catch (e) { } } $('tok').value = ''; $('cMsg').textContent = 'Borrado. Recarga la página para limpiar también los ajustes ya aplicados al modelo.'; };
    applyTheme();
  }

  // ------------------------------------------------------------------ arranque
  function init() {
    map = L.map('map', { zoomControl: true }).setView([PRESETS[0][1], PRESETS[0][2]], 17); initCfg(); applyBase();
    map.on('click', onMapClick); map.on('mousemove', onMapMove);
    PRESETS.forEach(p => { const b = document.createElement('button'); b.textContent = p[0]; b.onclick = () => goTo(p[1], p[2], p[0]); $('chips').appendChild(b); });
    $('go').onclick = search; $('q').addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
    $('mPoly').onclick = () => setMode('poly'); $('pClose').onclick = closePoly; $('pUndo').onclick = () => { polyPts.pop(); drawPoly(); if (polyRub) { map.removeLayer(polyRub); polyRub = null; } }; $('pClear').onclick = () => { polyPts = []; drawPoly(); if (polyRub) { map.removeLayer(polyRub); polyRub = null; } };
    map.on('dblclick', () => { if (mode === 'poly') { polyPts.pop(); closePoly(); } });
    addEventListener('keydown', e => { if (mode !== 'poly' || /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '')) return; if (e.key === 'Enter') closePoly(); else if (e.key === 'Escape' || e.key === 'Backspace') { polyPts.pop(); drawPoly(); } });
    $('mSquare').onclick = () => setMode('square'); $('mFree').onclick = () => setMode('free'); $('mView').onclick = () => setMode('view');
    $('size').oninput = () => { $('sizeV').textContent = $('size').value + ' m'; if (sel && mode === 'square') { const c = [(sel.s + sel.n) / 2, (sel.w + sel.e) / 2]; setSel(squareAround(c[0], c[1], +$('size').value)); } };
    $('gen').onclick = generate; { const api = { model: () => model, sel: () => genSel, rebuild, glb: exportGLB, osm: () => osmData, fname }; CiudadRefs.init(api); }
    $('tMap').onclick = () => showTab('map'); $('t3d').onclick = () => { if (model) showTab('3d'); };
    $('bHelp').onclick = () => $('help').showModal();
    $('hour').oninput = () => setSun(+$('hour').value);
    $('vAer').onclick = () => setView('aerea'); $('vCen').onclick = () => setView('cenital'); $('vCal').onclick = () => setView('calle');
    document.querySelectorAll('#dl button').forEach(b => b.onclick = () => dl(b.dataset.k));
    $('t3d').disabled = true; $('prog').style.display = 'none';
    let saved = null; try { saved = JSON.parse(lsGet('c3d_sel')); } catch (e) { }
    setMode('square');
    if (saved && saved.s) { setSel(saved); map.fitBounds([[saved.s, saved.w], [saved.n, saved.e]], { maxZoom: 17 }); }
    else setSel(squareAround(PRESETS[0][1], PRESETS[0][2], 400));
    window.__c3d = { generate, get model() { return model; }, get three() { return state.three; }, setSel, dl, rebuild };
  }
  init();
})();
