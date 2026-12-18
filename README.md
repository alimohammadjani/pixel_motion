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
| Rigging | **Step depth: push a limb towards the camera so a forward/back swing reads in every view**; Bone creation/deletion/rename/reparent (world transform preserved), lock/hide, joint & length editing, auto-rig from part pivots or directly from image regions (no Parts required), rigid whole-image object binding, attach/detach parts, pose mode (rotate / translate / scale), 2-bone IK with bend toggle, rotation snap, mirror pose, mirror rig left↔right |
| Animation Studio | Clip templates: Idle, Walk, Run, Jump, Fall, Land, Attack, Heavy Attack, Hurt, Death, Cast Spell, Interact, Custom; **four-direction walk/run templates that march and swing in the facing views**; procedural settings (strength, bob, swing, hair/cloth follow-through, overshoot, anticipation); auto-keying; draggable keyframes; editable curves; Step/Linear/Ease In/Out/In-Out; four-direction clips with shared timing, copy/mirror between directions, **Step tool for towards/away-from-camera limbs (auto-keyed)**; **3D bridge: project one direction into the other three + a 3D skeleton guide on the canvas**, synchronized clip effects and project-canvas previews; **bake to independent, editable raster layer stacks** |
| Effects | Six deterministic ready-made effects (Glow, Sparkles, Smoke, Hit Flash, Speed Lines, Magic Burst), visibly named New draft creation with confirmation, editable color/secondary color/intensity/speed/density/size/seed, custom project presets, live playback on either a rig clip or raster animation, per-frame/whole-animation Apply/Update/Clear, and clip Bake to exportable RGBA cels |
| 2.5D / 3D Reference | Approximate volume (visual hull) from four silhouettes with manual depth/roundness, OBJ/GLB import, orthographic/perspective camera, turntable, lighting, depth view, point-sampled render at chosen size, export PNG / four directions, send to a Reference layer; **Animation pose in 3D: a posable 3D skeleton rebuilt from the four rigs, spin it freely and push the solved motion into the other directions** |
| Learning Center | 9 courses, 37 lessons (Persian default + English), illustrations generated locally by the app's own engines, interactive exercises, auto-detected steps, search, progress tracking, repeatable lessons, shortcut reference, context help (F1) |

Course 9 is a six-lesson practical Effects pathway: target/preview, New draft, settings/presets, raster Apply/Update/Clear, rig synchronization/Bake/export, and save/reopen. Its steps use real app events and remain checked when **Open in the app** switches workspaces and you return. A New draft has a unique visible name and confirmation toast but remains unsaved until Apply/Add.

### Effect preview and Bake semantics

Rig previews, all four direction thumbnails, Effects playback, and Bake share `renderClipFrame`: they evaluate the same pose and effect time (`frame / fps`) on the **project canvas**, including each view's `ox/oy` placement. Animation Studio applies its selected rotation snap to both its previews and Bake. Walk/sheet tutorial illustrations intentionally remain source-space and rig-only; Effects lessons use the same project-canvas renderer with synchronized effects.

Every Bake creates a **new animation with a fresh base/effect layer stack in clip order**. Reordering, removing, disabling, or prepending clip effects and then Baking again cannot reorder or overwrite earlier Bakes, other directions, or manual cel/layer edits. Baked effects are ordinary editable RGBA layers/cels with saved settings, so PNG, sequence, sheet, and GIF export use the normal compositor. Reference layers are never exported; background layers are included only when the export option is enabled.

### 3D bridge (four directions)

`core/rig3d.ts` rebuilds one approximate 3D skeleton from the rest poses of the four rigs: the front (or back) rig supplies width and height, a side rig supplies depth, and bones are matched across directions by their role names (“Left Thigh”, “Hair”, “Cape”…). No new data is stored in the project file; the skeleton is derived every time, so renaming or re-rigging a direction is picked up immediately.

* **Guide.** Animation Studio draws the posed 3D skeleton projected into the direction you are looking at (dashed cyan; pink = a bone this direction does not have). The stick figure is a true projection, so a limb swinging towards the camera gets *shorter* instead of longer — exactly the foreshortening cue you have to redraw by hand.
* **Solve.** “Solve all directions” samples the source clip frame by frame and writes ordinary keyframes into the other directions: rotations from the projected 3D bone directions and, optionally, small translations (“Limb lift”, ≤ 1.5 px per bone) that place limbs on their projected 3D positions, which is what makes a leg lift in a facing view instead of freezing. Rest poses map to rest poses (systematic offsets between rigs cancel), keys are written every frame with the clip's easing, and nothing else in the project changes. Every key stays hand-editable afterwards.
* **3D workspace.** “Animation pose in 3D” shows the same skeleton from any yaw/pitch (or spinning), which is the fastest way to check whether four directions really describe one motion.
* **Honest limit.** A rigid cutout part cannot foreshorten: in the front/back views a pure forward/back swing shows up as a small lift, not as a shorter limb. Use the guide to redraw those frames, or key the facing views by hand; the facing-view walk/run templates were improved (alternating leg lift and outward arm swing) so the out-of-the-box four-direction cycles read as walking.

### Stepping towards the camera (Step depth)

In a side view a leg swinging forward is a plain rotation, but in the front and back views that same rotation is invisible: the limb points at the viewer. **Step depth** makes the motion readable in every view. A bone that spends `depth` px of its 3D length towards the camera projects `sqrt(len² − depth²)` long, so pushing a limb towards you squashes it along its own axis and pulls the knee, the foot and every child in with it — the leg gets shorter and the foot rises, which is how a step at the viewer reads. `100% long` means the limb lies flat in the picture plane, `60%` means most of it points at you.

* **Rigging → Pose → Step**: drag up on a limb to push it towards the camera, down to bring it back. The canvas shows `x.x px in · n% long`. With no bone under the pointer the tool uses the selected bone, so you can select a thigh and then drag anywhere. The same value is a slider in the pose panel (“Step depth”), next to the raw `Scale x,y`.
* **Animation Studio → Step**: the same drag, and `sx` is an ordinary keyable channel, so keys are written automatically and interpolate like rotation — a step can be animated in and out. The timeline shows the selected bone's depth and offers a slider.
* **Honest part**: this shortens a rigid part by squashing it along its length; widths stay as they are, so at high zoom the pixels get chunky. Redraw the frame when you need the last bit of quality — the same trade pixel artists make by hand. In side views a step is still a rotation (use IK); Step depth is what the front and back views need.

## Honest limitations
* Not a C#/Avalonia application (see above). No native file dialogs, no OS integration; projects live in browser storage or as downloaded `.pmstudio.json` files.
* Docking/rearranging panels is not implemented; panels are resizable (sizes are remembered).
* Segmentation "AI" does not exist: automatic splitting is a **marker-driven heuristic** and always needs review. The optional assistant (Settings) can only talk to a *local* Ollama / HTTP endpoint and only suggests numeric motion settings; image segmentation / pose AI are documented extension points, no models are bundled or downloaded.
* 3D: the volume from four views is an approximation; imported models are static and flat-shaded (no textures/skinning). The posable skeleton comes from your 2D rigs, not from a mesh, and is only as accurate as the four rigs' rest positions. Blender cannot be launched from a browser; export OBJ/GLB from Blender and import them.
* Rig deformation is rigid cutout or rigidly transformed image regions (recommended for pixel art); bone scaling stretches pixels. No mesh deformation. The 3D bridge itself keeps every part rigid, so it cannot foreshorten a limb: its facing-view forward/back swings stay small by design and the 3D guide shows what would have to be redrawn. The manual **Step depth** tool (above) does the foreshortening explicitly, by squashing a limb along its own axis.
* Side-view auto-split cannot separate overlapping limbs perfectly; use manual extraction for those.
* Imported PNGs are decoded through the browser canvas, so semi-transparent pixels may lose precision on import (export uses a lossless in-app PNG encoder).
* Playback of long animations is rendered on the CPU; designed for typical sprite sizes (≤ 512×512).
* GIF export uses ≤255 colours (most-used colours; others snap to nearest) and 1-bit transparency.
* Unity preset writes a sprite-rect JSON (no `.meta` files); Godot preset writes a SpriteFrames `.tres`. Neither was tested inside the engines.

## Architecture (`src/`)
```
core/types.ts      data model              core/pixels.ts   pixel ops, shapes, fills, selection masks, compositing, outline, palette
core/store.ts      copy-on-write undo/redo, versioned JSON (RLE), validation, autosave/backup
core/rig.ts        matrices, bone hierarchy, rigid cutout/image renderer, IK, mirror, auto-rig
core/rig3d.ts      approximate 3D skeleton from the four rigs, pose lift/projection, 3D guide + 3D viewer
core/imageRig.ts   direct image-region and whole-image binding, bound-pixel storage, mirroring support
core/segment.ts    components, colour regions, background/edge, part extraction, humanoid split
core/anim.ts       interpolation, tracks, procedural templates, shared clip rendering, independent Bake, playback timing
core/effects.ts    six deterministic effects, stack compositing, editable effect layers/cels, raster previews
core/exporter.ts   PNG encoder, sprite sheets, GIF, ZIP, Godot/Unity/generic metadata
core/checks.ts     consistency checks   core/voxel.ts  2.5D/3D   core/assist.ts  optional assistant   core/sample.ts  sample characters
app/               UI state, actions, shortcuts, commands     ui/ workspaces/   React UI     tutorials/   lessons, illustrations, exercises
tests/             core, image-rig/effect, tutorial-data, viewport, 3D-bridge, and UI-module regressions; scripts/ has smoke/persistence checks
```

## Project format (`*.pmstudio.json`, version 1)
JSON object: `version, name, w, h, created, palette{name,colors,locked}, layers[], anims[]{frames[]{duration,cels{layerId→pixels},effects?}, fps, mode, dir, tags, source?}, character{views{dir→{img,markers,offset…}}, rigs{dir→{bones[],parts[],source?,imageBinding?}}}, rigClips[]{tracks{dir→{"boneId.channel"→keys[]}},settings,effects?}, effectPresets[], export, ref3d, assist`.

Effect and image-rig fields are version-1 compatible and optional when loading older projects:

* `EffectSettings = { id, name, kind, color, secondary, intensity, speed, density, size, seed }`; `kind` is `glow`, `sparkles`, `smoke`, `flash`, `speedLines`, or `magic`.
* `RigClip.effects` is an ordered stack of `{ id, enabled, settings }`. `Layer.effect` stores default raster-layer settings; `Frame.effects[layerId]` stores per-cel overrides. `Layer.rigRender` and `Layer.rigEffect` record clip/direction/animation provenance for independent Bake stacks.
* `ImageBinding = { width, height, mode: "regions"|"rigid", bones, labels, pixels? }`. Labels are bone index + 1 (zero is unassigned); optional bound pixels make a saved image rig independent of its reference view.

Pixel buffers are stored as `{ "$t": "c"|"u", n, d }` — 32-bit run-length encoded, base64. Newer versions are refused; missing/dangling assets (bad bone references, corrupt reference images, orphan tracks, malformed clip effects, missing cels) are repaired on load and reported. Autosave every 15 s (crash recovery on next start), previous save kept as a backup, recent projects listed in the Open dialog.

## Keyboard shortcuts
Press **Ctrl+K** to search every command, or open Learning Center → Keyboard shortcuts (generated from `src/app/shortcuts.ts`, validated conflict-free by a test). Highlights: P/E/I/G tools, L line, R/Shift+R rectangle, O/Shift+O ellipse, M/Shift+M/Q/W selection, V move, C colour replace, Ctrl+Z / Ctrl+Shift+Z undo/redo, Alt+N/D/Backspace new/duplicate/delete frame, `,` `.` previous/next frame, Enter play/pause, Alt+O onion, `=` `-` `0` `1` zoom, Ctrl+S/O/E/I save/open/export/import, F1 Learning Center, Alt+1…7 workspaces (Effects is Alt+7).

## Sample projects & tutorial assets
Samples (Knight, Mage — four directions, auto-segmented, rigged, with Idle and Walk clips) are generated in code (`src/core/sample.ts`) and opened from **Open → Sample projects**, the command palette or the Learning Center home. Tutorial illustrations are SVG / canvas renders produced locally in `src/tutorials/Visuals.tsx`; lesson text in `src/tutorials/lessons.ts`.
