#!/usr/bin/env python3
"""Ensambla app/ciudad3d.html (un solo archivo, sin dependencias locales) desde app/src y app/vendor."""
import pathlib
A=pathlib.Path(__file__).parent
rd=lambda p:(A/p).read_text(encoding='utf-8')
h=rd('src/index.template.html')
for k,f in [('/*LEAFLET_CSS*/','vendor/leaflet.css'),('/*APP_CSS*/','src/app.css'),('/*THREE*/','vendor/three.min.js'),('/*ORBIT*/','vendor/OrbitControls.js'),('/*GLTF*/','vendor/GLTFExporter.js'),('/*LEAFLET*/','vendor/leaflet.js'),('/*PCLIP*/','vendor/polygon-clipping.js'),('/*GEN*/','src/gen.js'),('/*EXPORT*/','src/export.js'),('/*MLY*/','src/mly.js'),('/*GEO*/','src/geo.js'),('/*TEX*/','src/tex.js'),('/*REFS*/','src/refs.js'),('/*APP*/','src/app.js')]:
    assert h.count(k)==1,k
    s=rd(f).replace('</script>','<\\/script>')
    h=h.replace(k,s)
(A/'ciudad3d.html').write_text(h,encoding='utf-8')
(A/'index.html').write_text(h,encoding='utf-8')  # copia para GitHub Pages
print('ciudad3d.html',round(len(h)/1e6,2),'MB')
