# PixelMotion Studio

Pixel-art character animation studio: frame-by-frame animation, 2D skeletal cutout rigging with IK, procedural motion templates, four-direction animation, pixel-consistency checks, 2.5D reference rendering, and a fully integrated bilingual (Persian default / English) Learning Center.

> ## Important: what this build is
> The task description assumed an existing **C# / .NET / Avalonia** application. **No such project existed in the repository** (it contained only an empty React + Vite + Tailwind template) and the build environment has **no .NET SDK**, so a C#/Avalonia app could not be built, run or tested here.
> PixelMotion Studio was therefore implemented as a **self-contained, offline web application (React + TypeScript)**. `npm run build` produces a single file, `dist/index.html`, that runs entirely offline in any modern browser. Nothing in this repo is an Avalonia/Skia port. The module boundaries in `src/core` mirror the requested architecture (Core / Graphics / Animation / Rigging / Character / Reference3D / Assistance / Export / Tutorials) so a native port could reuse the algorithms and the project format.

## Run / build / test

```bash
npm install
npm run dev            # development server
npm run build          # -> dist/index.html (single offline file; open it directly or serve it)
npx vitest run         # automated tests (core engines + viewport/3D regressions)
npx playwright install chromium && node scripts/smoke.mjs   # optional end-to-end smoke test (screenshots in smoke-shots/)
node scripts/persist-check.mjs                              # optional persistence check
```
Ubuntu: install Node 20+ (`sudo apt install nodejs npm` or nvm), then the commands above. To "launch": `npx vite preview` (serves `dist/`) and open the printed URL, or just open `dist/index.html`.

## Workspaces
| Workspace | What it does |
|---|---|
| Pixel Editor | 15 tools (pencil, eraser, eyedropper, bucket, line, rect/filled, ellipse/filled, rectangle/polygon/lasso select, magic wand, move, colour replace), symmetry, tile mode, dithering, pixel-perfect strokes, floating selections (copy/cut/paste/duplicate/flip/rotate), layers (group, reference, background, lock, opacity, alpha lock, merge), palettes (edit, lock, import `.gpl/.hex/.pal`, export), outline / cleanup / reduce / snap-to-palette, canvas resize/crop/integer scale, frame timeline with thumbnails, per-layer cel tracks, tags, onion skin, playback (loop/once/ping-pong/reverse), consistency checks |
| Character Setup | Four reference views with offset/opacity/scale, compare + overlay view, centreline/ground/marker guides, proportion report, assisted segmentation (colour region, connected component, rectangle, lasso, brushes, background detection, marker-driven humanoid split), extraction to parts with editable masks and pivots (source image is never modified) |
| Rigging | Bone creation/deletion/rename/reparent (world transform preserved), lock/hide, joint & length editing, auto-rig from part pivots, attach/detach parts, pose mode (rotate / translate / scale), 2-bone IK with bend toggle, rotation snap, mirror pose, mirror rig left↔right |
| Animation Studio | Clip templates: Idle, Walk, Run, Jump, Fall, Land, Attack, Heavy Attack, Hurt, Death, Cast Spell, Interact, Custom; procedural settings (strength, bob, swing, hair/cloth follow-through, overshoot, anticipation); auto-keying; draggable keyframes; editable curves; Step/Linear/Ease In/Out/In-Out; four-direction clips with shared timing, copy/mirror between directions, side-by-side four-direction preview; **bake to real raster frames** |
| 2.5D / 3D Reference | Approximate volume (visual hull) from four silhouettes with manual depth/roundness, OBJ/GLB import, orthographic/perspective camera, turntable, lighting, depth view, point-sampled render at chosen size, export PNG / four directions, send to a Reference layer |
| Learning Center | 8 courses, 29 lessons (Persian default + English), illustrations generated locally by the app's own engines, interactive exercises, auto-detected steps, search, progress tracking, repeatable lessons, shortcut reference, context help (F1) |

## Honest limitations
* Not a C#/Avalonia application (see above). No native file dialogs, no OS integration; projects live in browser storage or as downloaded `.pmstudio.json` files.
* Docking/rearranging panels is not implemented; panels are resizable (sizes are remembered).
* Segmentation "AI" does not exist: automatic splitting is a **marker-driven heuristic** and always needs review. The optional assistant (Settings) can only talk to a *local* Ollama / HTTP endpoint and only suggests numeric motion settings; image segmentation / pose AI are documented extension points, no models are bundled or downloaded.
* 3D: the volume from four views is an approximation; imported models are static and flat-shaded (no textures/skinning, no 3D posing). Blender cannot be launched from a browser; export OBJ/GLB from Blender and import them.
* Rig deformation is rigid cutout (recommended for pixel art); bone scaling stretches pixels. No mesh deformation.
* Side-view auto-split cannot separate overlapping limbs perfectly; use manual extraction for those.
* Imported PNGs are decoded through the browser canvas, so semi-transparent pixels may lose precision on import (export uses a lossless in-app PNG encoder).
* Playback of long animations is rendered on the CPU; designed for typical sprite sizes (≤ 512×512).
* GIF export uses ≤255 colours (most-used colours; others snap to nearest) and 1-bit transparency.
* Unity preset writes a sprite-rect JSON (no `.meta` files); Godot preset writes a SpriteFrames `.tres`. Neither was tested inside the engines.

## Architecture (`src/`)
```
core/types.ts      data model              core/pixels.ts   pixel ops, shapes, fills, selection masks, compositing, outline, palette
core/store.ts      copy-on-write undo/redo, versioned JSON (RLE), validation, autosave/backup
core/rig.ts        matrices, bone hierarchy, rigid cutout renderer, IK, mirror, auto-rig
core/segment.ts    components, colour regions, background/edge, part extraction, humanoid split
core/anim.ts       interpolation, tracks, procedural templates, baking, playback timing
core/exporter.ts   PNG encoder, sprite sheets, GIF, ZIP, Godot/Unity/generic metadata
core/checks.ts     consistency checks   core/voxel.ts  2.5D/3D   core/assist.ts  optional assistant   core/sample.ts  sample characters
app/               UI state, actions, shortcuts, commands     ui/ workspaces/   React UI     tutorials/   lessons, illustrations, exercises
tests/core.test.ts automated tests
```

## Project format (`*.pmstudio.json`, version 1)
JSON object: `version, name, w, h, created, palette{name,colors,locked}, layers[], anims[]{frames[]{duration,cels{layerId→pixels}}, fps, mode, dir, tags}, character{views{dir→{img,markers,offset…}}, rigs{dir→{bones[], parts[]{px, mask, pivot, bone}}}}, rigClips[]{tracks{dir→{"boneId.channel"→keys[]}}, settings}, export, ref3d, assist`.
Pixel buffers are stored as `{ "$t": "c"|"u", n, d }` — 32-bit run-length encoded, base64. Newer versions are refused; missing/dangling assets (bad bone references, corrupt reference images, orphan tracks, missing cels) are repaired on load and reported. Autosave every 15 s (crash recovery on next start), previous save kept as a backup, recent projects listed in the Open dialog.

## Keyboard shortcuts
Press **Ctrl+K** to search every command, or open Learning Center → Keyboard shortcuts (generated from `src/app/shortcuts.ts`, validated conflict-free by a test). Highlights: P/E/I/G tools, L line, R/Shift+R rectangle, O/Shift+O ellipse, M/Shift+M/Q/W selection, V move, C colour replace, Ctrl+Z / Ctrl+Shift+Z undo/redo, Alt+N/D/Backspace new/duplicate/delete frame, `,` `.` previous/next frame, Enter play/pause, Alt+O onion, `=` `-` `0` `1` zoom, Ctrl+S/O/E/I save/open/export/import, F1 Learning Center, Alt+1…6 workspaces.

## Sample projects & tutorial assets
Samples (Knight, Mage — four directions, auto-segmented, rigged, with Idle and Walk clips) are generated in code (`src/core/sample.ts`) and opened from **Open → Sample projects**, the command palette or the Learning Center home. Tutorial illustrations are SVG / canvas renders produced locally in `src/tutorials/Visuals.tsx`; lesson text in `src/tutorials/lessons.ts`.
