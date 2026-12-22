# Ciudad 3D

App de una sola página para elegir una zona de una ciudad en el mapa (cuadrado, rectángulo, polígono irregular o vista actual) y generar un modelo 3D con datos de OpenStreetMap. Exporta a .dae, .obj, .glb (SketchUp, Lumion, etc.).

- Uso: abre `ciudad3d.html` en el navegador (no necesita servidor).
- Relieve (AWS Terrain Tiles), imagen aérea opcional (Esri), fotos de Mapillary opcionales (el token se guarda solo en tu navegador).
- "Preparar paquete" genera un .zip con mapas, datos y un prompt para afinar el modelo con la IA que prefieras.

## Desarrollo

```bash
python3 build_app.py   # une src/*.js, src/app.css y vendor/ en ciudad3d.html
```

Datos © colaboradores de OpenStreetMap (ODbL). Librerías incluidas en `vendor/`: three.js, Leaflet, polygon-clipping.
