/* Exportadores: COLLADA (.dae), Wavefront (.obj/.mtl) y ZIP sin compresion. Sin DOM. Z arriba, metros. */
(function (root) {
  'use strict';
  const hex = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const idOf = s => String(s).replace(/[^A-Za-z0-9_]/g, '_');

  function indexed(p) { // posiciones sueltas (3 vertices por triangulo) -> vertices unicos + indices
    const map = new Map(), V = [], F = [];
    for (let i = 0; i < p.length; i += 3) {
      const k = Math.round(p[i] * 1000) + ',' + Math.round(p[i + 1] * 1000) + ',' + Math.round(p[i + 2] * 1000);
      let ix = map.get(k); if (ix === undefined) { ix = V.length / 3; map.set(k, ix); V.push(p[i], p[i + 1], p[i + 2]); }
      F.push(ix);
    }
    // quita triangulos degenerados
    const G = [];
    for (let i = 0; i < F.length; i += 3) if (F[i] !== F[i + 1] && F[i + 1] !== F[i + 2] && F[i] !== F[i + 2]) G.push(F[i], F[i + 1], F[i + 2]);
    return { V, F: G };
  }

  function indexedUV(p, uv) { // vertices unicos por (posicion, uv)
    const map = new Map(), V = [], T = [], F = [];
    for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
      const k = Math.round(p[i] * 1000) + ',' + Math.round(p[i + 1] * 1000) + ',' + Math.round(p[i + 2] * 1000) + ',' + Math.round(uv[j] * 10000) + ',' + Math.round(uv[j + 1] * 10000);
      let ix = map.get(k); if (ix === undefined) { ix = V.length / 3; map.set(k, ix); V.push(p[i], p[i + 1], p[i + 2]); T.push(uv[j], uv[j + 1]); }
      F.push(ix);
    }
    const G = [];
    for (let i = 0; i < F.length; i += 3) if (F[i] !== F[i + 1] && F[i + 1] !== F[i + 2] && F[i] !== F[i + 2]) G.push(F[i], F[i + 1], F[i + 2]);
    return { V, T, F: G };
  }
  const texFile = key => 'textures/' + key + '.jpg';

  function collectGroups(model, skipCats) {
    const cats = new Map();
    for (const g of model.groups) {
      if (skipCats && skipCats.includes(g.cat)) continue;
      const meshes = [];
      for (const mat in g.m) if (g.m[mat].p.length) meshes.push([mat, g.m[mat]]);
      if (!meshes.length) continue;
      if (!cats.has(g.cat)) cats.set(g.cat, []);
      cats.get(g.cat).push({ name: g.name, meshes });
    }
    return cats;
  }

  function toDAE(model, opts) {
    opts = opts || {};
    const cats = collectGroups(model, opts.skipCats);
    const used = new Set();
    for (const [, gl] of cats) for (const g of gl) for (const [mat] of g.meshes) used.add(mat);
    const L = [];
    L.push('<?xml version="1.0" encoding="utf-8"?>');
    L.push('<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">');
    L.push('<asset><contributor><authoring_tool>Ciudad 3D desde OpenStreetMap (datos ODbL)</authoring_tool></contributor><unit name="meter" meter="1"/><up_axis>Z_UP</up_axis></asset>');
    L.push('<library_images>');
    for (const mat of [...used].sort()) if (model.tex && model.tex[mat]) L.push('<image id="' + idOf(mat) + '-img"><init_from>' + texFile(mat) + '</init_from></image>');
    L.push('</library_images><library_effects>');
    for (const mat of [...used].sort()) {
      if (model.tex && model.tex[mat]) { L.push('<effect id="' + idOf(mat) + '-fx"><profile_COMMON><newparam sid="s"><surface type="2D"><init_from>' + idOf(mat) + '-img</init_from></surface></newparam><newparam sid="sm"><sampler2D><source>s</source></sampler2D></newparam><technique sid="common"><lambert><diffuse><texture texture="sm" texcoord="UV"/></diffuse></lambert></technique></profile_COMMON></effect>'); continue; }
      const [c, op] = model.mats[mat]; const [r, g, b] = hex(c);
      const tr = op < 1 ? '<transparent opaque="A_ONE"><color>1 1 1 1</color></transparent><transparency><float>' + op.toFixed(2) + '</float></transparency>' : '';
      L.push('<effect id="' + idOf(mat) + '-fx"><profile_COMMON><technique sid="common"><lambert><diffuse><color>' + r.toFixed(4) + ' ' + g.toFixed(4) + ' ' + b.toFixed(4) + ' 1</color></diffuse>' + tr + '</lambert></technique></profile_COMMON></effect>');
    }
    L.push('</library_effects><library_materials>');
    for (const mat of [...used].sort()) L.push('<material id="' + idOf(mat) + '" name="' + esc(mat) + '"><instance_effect url="#' + idOf(mat) + '-fx"/></material>');
    L.push('</library_materials><library_geometries>');
    let gi = 0; const gid = new Map();
    for (const [cat, gl] of cats) for (const g of gl) for (const [mat, mb] of g.meshes) {
      const id = 'g' + (gi++); gid.set(mb, id);
      if (mb.uv) { const { V, T, F } = indexedUV(mb.p, mb.uv); if (!F.length) { gid.set(mb, null); continue; }
        L.push('<geometry id="' + id + '" name="' + esc(g.name + '_' + mat) + '"><mesh><source id="' + id + '-p"><float_array id="' + id + '-pa" count="' + V.length + '">' + V.map(v => v.toFixed(3)).join(' ') + '</float_array><technique_common><accessor source="#' + id + '-pa" count="' + V.length / 3 + '" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source><source id="' + id + '-t"><float_array id="' + id + '-ta" count="' + T.length + '">' + T.map(v => v.toFixed(4)).join(' ') + '</float_array><technique_common><accessor source="#' + id + '-ta" count="' + T.length / 2 + '" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source><vertices id="' + id + '-v"><input semantic="POSITION" source="#' + id + '-p"/></vertices><triangles material="m" count="' + F.length / 3 + '"><input semantic="VERTEX" source="#' + id + '-v" offset="0"/><input semantic="TEXCOORD" source="#' + id + '-t" offset="0" set="0"/><p>' + F.join(' ') + '</p></triangles></mesh></geometry>');
        continue; }
      const { V, F } = indexed(mb.p);
      if (!F.length) { gid.set(mb, null); continue; }
      L.push('<geometry id="' + id + '" name="' + esc(g.name + '_' + mat) + '"><mesh><source id="' + id + '-p"><float_array id="' + id + '-pa" count="' + V.length + '">' + V.map(v => v.toFixed(3)).join(' ') + '</float_array><technique_common><accessor source="#' + id + '-pa" count="' + V.length / 3 + '" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source><vertices id="' + id + '-v"><input semantic="POSITION" source="#' + id + '-p"/></vertices><triangles material="m" count="' + F.length / 3 + '"><input semantic="VERTEX" source="#' + id + '-v" offset="0"/><p>' + F.join(' ') + '</p></triangles></mesh></geometry>');
    }
    L.push('</library_geometries><library_visual_scenes><visual_scene id="Scene">');
    let ni = 0;
    for (const [cat, gl] of cats) {
      L.push('<node id="cat_' + idOf(cat) + '" name="' + esc(cat) + '">');
      for (const g of gl) {
        L.push('<node id="n' + (ni++) + '" name="' + esc(g.name) + '">');
        for (const [mat, mb] of g.meshes) if (gid.get(mb)) L.push('<instance_geometry url="#' + gid.get(mb) + '"><bind_material><technique_common><instance_material symbol="m" target="#' + idOf(mat) + '">' + (model.tex && model.tex[mat] ? '<bind_vertex_input semantic="UV" input_semantic="TEXCOORD" input_set="0"/>' : '') + '</instance_material></technique_common></bind_material></instance_geometry>');
        L.push('</node>');
      }
      L.push('</node>');
    }
    L.push('</visual_scene></library_visual_scenes><scene><instance_visual_scene url="#Scene"/></scene></COLLADA>');
    return L.join('\n');
  }

  function toOBJ(model, mtlName) {
    const used = new Set(); const L = ['# Modelo urbano 3D - datos de OpenStreetMap (ODbL)', 'mtllib ' + mtlName];
    let off = 1, offT = 1;
    for (const g of model.groups) for (const mat in g.m) {
      const mb = g.m[mat]; if (!mb.p.length) continue;
      if (mb.uv) { const { V, T, F } = indexedUV(mb.p, mb.uv); if (!F.length) continue; used.add(mat); L.push('g ' + g.cat + '/' + g.name, 'usemtl ' + mat);
        for (let i = 0; i < V.length; i += 3) L.push('v ' + V[i].toFixed(3) + ' ' + V[i + 1].toFixed(3) + ' ' + V[i + 2].toFixed(3));
        for (let i = 0; i < T.length; i += 2) L.push('vt ' + T[i].toFixed(4) + ' ' + T[i + 1].toFixed(4));
        for (let i = 0; i < F.length; i += 3) L.push('f ' + (F[i] + off) + '/' + (F[i] + offT) + ' ' + (F[i + 1] + off) + '/' + (F[i + 1] + offT) + ' ' + (F[i + 2] + off) + '/' + (F[i + 2] + offT));
        off += V.length / 3; offT += T.length / 2; continue; }
      const { V, F } = indexed(mb.p); if (!F.length) continue;
      used.add(mat); L.push('g ' + g.cat + '/' + g.name, 'usemtl ' + mat);
      for (let i = 0; i < V.length; i += 3) L.push('v ' + V[i].toFixed(3) + ' ' + V[i + 1].toFixed(3) + ' ' + V[i + 2].toFixed(3));
      for (let i = 0; i < F.length; i += 3) L.push('f ' + (F[i] + off) + ' ' + (F[i + 1] + off) + ' ' + (F[i + 2] + off));
      off += V.length / 3;
    }
    const M = [];
    for (const mat of [...used].sort()) { if (model.tex && model.tex[mat]) { M.push('newmtl ' + mat, 'Kd 1 1 1', 'Ka 0 0 0', 'map_Kd ' + texFile(mat), ''); continue; } const [c, op] = model.mats[mat], [r, g, b] = hex(c); M.push('newmtl ' + mat, 'Kd ' + r.toFixed(4) + ' ' + g.toFixed(4) + ' ' + b.toFixed(4), 'Ka 0 0 0', 'Ks 0.05 0.05 0.05', op < 1 ? 'd ' + op.toFixed(2) : '', ''); }
    return { obj: L.join('\n'), mtl: M.join('\n') };
  }

  // ZIP "stored" (sin compresion)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) { // files: [{name, data:Uint8Array}]
    const enc = new TextEncoder(), chunks = [], central = []; let off = 0;
    const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    for (const f of files) {
      const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
      const lh = new Uint8Array([0x50, 0x4b, 3, 4, 20, 0, 0, 8, 0, 0, 0, 0, 33, 0, ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), 0, 0]);
      chunks.push(lh, nm, f.data);
      central.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, 0, 0, 33, 0, ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(off)]), nm);
      off += lh.length + nm.length + sz;
    }
    let csz = 0; for (const c of central) csz += c.length;
    const end = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(csz), ...u32(off), 0, 0]);
    return new Blob([...chunks, ...central, end], { type: 'application/zip' });
  }

  function textureFiles(model) { const out = []; for (const k in (model.tex || {})) if (model.tex[k].jpg) out.push({ name: texFile(k), data: model.tex[k].jpg }); return out; }
  const api = { toDAE, toOBJ, zip, indexed, textureFiles };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CiudadExport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
