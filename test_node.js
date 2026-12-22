const fs=require('fs');
globalThis.THREE=require('./vendor/three.min.js');
globalThis.polygonClipping=require('./vendor/polygon-clipping.js');
const G=require('./src/gen.js'), X=require('./src/export.js');
const osm=JSON.parse(fs.readFileSync(process.argv[2]||'../osm.json','utf8'));
// bbox 400 m alrededor de la plaza de Talca
const lat=-35.4265289,lon=-71.6659967,dy=200/110574,dx=200/(111320*Math.cos(lat*Math.PI/180));
const bbox={s:lat-dy,n:lat+dy,w:lon-dx,e:lon+dx};
const m=G.generate(osm,bbox,{},(t,f)=>{});
console.log(JSON.stringify(m.stats));
let nan=0;for(const g of m.groups)for(const k in g.m)for(const v of g.m[k].p) if(!isFinite(v)) nan++;
console.log('NaN',nan,'grupos',m.groups.length);
const t=Date.now();const dae=X.toDAE(m);console.log('dae MB',(dae.length/1e6).toFixed(1),'ms',Date.now()-t);
const o=X.toOBJ(m,'x.mtl');console.log('obj MB',(o.obj.length/1e6).toFixed(1));
fs.writeFileSync('/tmp/claude-0/s/939967793193/scratchpad/test_app.dae',dae);
