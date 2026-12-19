# Iron Skies — Aircraft Model Credits

All 15 modern jet models are based on CC0-licensed or public domain 3D assets,
processed and optimised for real-time browser play (single-mesh, vertex-coloured
GLBs under ~15k triangles each).

## zuujis CC0 Free Game Assets — Aircraft Pack
Source: https://github.com/zuujis-cc0/free-game-assets-aircraft
License: CC0 1.0 Universal (Public Domain Dedication)

Models used (12):
- F-22A Raptor
- F-35A Lightning II (and F-35B / F-35A JP variants)
- F/A-18E Super Hornet
- Eurofighter Typhoon (German & UK variants)
- Dassault Rafale C
- Saab JAS 39E Gripen
- F-15J Eagle
- F-2A Viper Zero
- Sukhoi Su-35S Flanker-E

## Aviation Gazetteer
Source: https://aviation-gazetteer.com/
Models downloaded as GLB with Draco/meshopt compression, then decoded and
re-exported as plain vertex-coloured GLBs.

Models used (3):
- Sukhoi Su-57 Felon
- Chengdu J-20 Mighty Dragon
- Panavia Tornado ECR

## Processing Pipeline
Each source model was loaded in an offline Three.js tool (`models/jets/convert.html`),
scaled to real metres, stripped of landing gear / external stores / pilot figures,
decimated to a triangle budget (12k–14k), sampled to per-vertex colours, and saved
as a single-mesh `.baked.glb` with no external textures.

The game loads only the 15 `.baked.glb` files at runtime. Original source files
(`*.glb`) and the converter tool are **not** included in the deployment.

## Attribution
While CC0 does not require attribution, we gratefully acknowledge the artists
and contributors who made these models freely available. If you reuse these
baked assets, a link back to this project or the original sources is appreciated.