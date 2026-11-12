# Room renderer

Offline renderer for the pre-rendered room in `public/room/` (see `public/room/CREDITS.md` for the CC0 packs).

- `room.html` renders with three.js r160 (not a project dependency): the room background, decor and state patches, and the character sprite sheets (frame 0 idle, frames 1–8 walk), from one fixed isometric camera.
- `build.cjs` drives it with Playwright, crops each patch to what changed, writes `.webp` files plus `src/legacy/room-meta.json` (click areas, wall planes for text, walk spots, sprite size).

Inputs it expects next to `room.html`: `lib/` (three.module.js, GLTFLoader.js, BufferGeometryUtils.js from three.js r160), `models/` (KayKit Furniture Bits gltf + texture), `mini/` (Kenney Mini Characters GLB format + Textures). Run a static server on port 8765 in that folder, then `node build.cjs <out-dir>` (or `node build.cjs <out-dir> chars` for the characters only).
