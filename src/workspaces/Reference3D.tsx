import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { store, useProject } from '../core/store';
import { DIRS, uid, type Dir, type Img } from '../core/types';
import { buildVoxels, defaultCam, depthToImg, parseGLB, parseOBJ, renderMesh, renderVoxels, type Cam, type Mesh, type RenderOut } from '../core/voxel';
import { blit, newData } from '../core/pixels';
import { decodeImageFile as _d, downloadFiles, encodePNG, type ExportFile } from '../core/exporter';
import { curAnim } from '../app/actions';
import { emit, toast, ui, useUI } from '../app/ui';
import Stage, { drawData } from '../ui/Stage';
import { Btn, Check, Empty, Row, Section, Select, Slider } from '../ui/kit';

const RES: [string, string][] = [['32x48', '32 × 48'], ['48x64', '48 × 64'], ['64x64', '64 × 64'], ['64x96', '64 × 96'], ['96x128', '96 × 128'], ['128x128', '128 × 128']];
export default function Reference3D() {
  const p = useProject(); const s = useUI(); const [cam, setCam] = useState<Cam>(defaultCam()); const [res, setRes] = useState('48x64'); const [src, setSrc] = useState<'voxel' | 'model'>('voxel'); const [mesh, setMesh] = useState<Mesh | null>(null);
  const [depth, setDepth] = useState(false); const [turn, setTurn] = useState(false); const file = useRef<HTMLInputElement>(null); const [ow, oh] = res.split('x').map(Number);
  const views = p.character.views; const imgs = { front: views.front.img, back: views.back.img, left: views.left.img, right: views.right.img };
  const bands = useMemo(() => { const m = views.front.markers; return m.shoulderL && m.hipL ? { shoulderY: m.shoulderL.y, hipY: m.hipL.y } : undefined; }, [views.front.markers]);
  const vox = useMemo(() => buildVoxels(imgs, p.ref3d, bands), [imgs.front, imgs.back, imgs.left, imgs.right, p.ref3d.depthHead, p.ref3d.depthTorso, p.ref3d.depthLegs, p.ref3d.round, bands]);
  useEffect(() => { if (!turn) return; let raf = 0, last = performance.now(); const tick = (n: number) => { const dt = (n - last) / 1000; last = n; setCam((c) => ({ ...c, yaw: ((c.yaw + dt * 0.9 + Math.PI) % (2 * Math.PI)) - Math.PI })); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf); }, [turn]);
  const render = useCallback((c: Cam, w = ow, h = oh): RenderOut | null => (src === 'model' ? (mesh ? renderMesh(mesh, c, w, h) : null) : vox ? renderVoxels(vox, c, w, h) : null), [src, mesh, vox, ow, oh]);
  const out = useMemo(() => render(cam), [render, cam]);
  const shown: Img | null = useMemo(() => out ? (depth ? depthToImg(out) : out.img) : null, [out, depth]);
  const set = (patch: Partial<Cam>) => setCam((c) => ({ ...c, ...patch })); const cfg = (patch: Partial<typeof p.ref3d>) => { store.commit('3D settings'); Object.assign(p.ref3d, patch); store.touch(); };
  const loadModel = async (f: File) => { try { const m = /\.obj$/i.test(f.name) ? parseOBJ(await f.text(), f.name) : parseGLB(await f.arrayBuffer(), f.name); setMesh(m); setSrc('model'); toast(`Loaded ${f.name}: ${m.idx.length / 3} triangles.`, 'ok'); emit('model:load'); } catch (e) { toast((e as Error).message, 'error'); } };
  const four = async () => {
    const ys: [Dir, number][] = [['front', 0], ['back', Math.PI], ['left', Math.PI / 2], ['right', -Math.PI / 2]]; const files: ExportFile[] = [];
    ui.set({ busy: { label: 'Rendering directional references', done: 0, total: 4 } });
    for (let i = 0; i < ys.length; i++) { const r = render({ ...cam, yaw: ys[i][1], pitch: 0, ortho: true }); if (r) files.push({ name: `${p.name}_ref_${ys[i][0]}.png`, data: await encodePNG(r.img), mime: 'image/png' }); ui.set({ busy: { label: 'Rendering directional references', done: i + 1, total: 4 } }); await new Promise((r2) => setTimeout(r2, 0)); }
    ui.set({ busy: null }); if (files.length) { await downloadFiles(files, `${p.name}_3d_references.zip`); emit('ref3d:four'); }
  };
  const sendRef = () => {
    if (!out) return; store.commit('3D reference layer'); const l = { id: uid(), name: `3D ref (${Math.round((cam.yaw * 180) / Math.PI)}°)`, visible: true, locked: false, alphaLock: false, opacity: 0.6, kind: 'reference' as const, parent: null, };
    p.layers.push({ ...l, alphaLock: false }); for (const a of p.anims) for (const f of a.frames) f.cels[l.id] = newData(p.w, p.h);
    for (const f of curAnim().frames) blit(f.cels[l.id], p.w, p.h, out.img.data, out.img.w, out.img.h, Math.round((p.w - out.img.w) / 2), p.h - out.img.h); store.touch(); ui.set({ layerId: l.id, ws: 'pixel' }); emit('ref3d:send'); toast('Added as a Reference layer (never exported). Draw over it on a normal layer.', 'ok');
  };
  const exportPng = async () => { if (!shown) return; await downloadFiles([{ name: `${p.name}_3d_ref.png`, data: await encodePNG(shown), mime: 'image/png' }], 'x'); emit('ref3d:export'); };
  const have = DIRS.filter((d) => imgs[d]).length;
  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-80 shrink-0 border-r border-white/10 bg-[#1a1b20] overflow-y-auto">
        <Section title="Source">
          <div className="flex gap-1"><Btn small active={src === 'voxel'} onClick={() => setSrc('voxel')}>From 4 views</Btn><Btn small active={src === 'model'} onClick={() => setSrc('model')}>Imported model</Btn><Btn small icon="import" onClick={() => file.current?.click()}>OBJ / GLB</Btn></div>
          <input ref={file} type="file" accept=".obj,.glb" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) loadModel(f); e.target.value = ''; }} />
          <div className="text-[11px] text-zinc-500">{src === 'voxel' ? `${have}/4 reference views loaded. Front and at least one side view are required.` : mesh ? `${mesh.name}: ${mesh.idx.length / 3} triangles (static pose, flat-shaded; no textures).` : 'No model loaded. GLB/OBJ meshes can be exported from Blender (File → Export → glTF 2.0).'}</div>
          <div className="text-[11px] text-amber-300/90 leading-relaxed">Four silhouettes cannot describe hidden surfaces. The volume is an <b>approximate reference</b> (visual hull). Adjust depth and roundness by hand; it never replaces your hand-drawn sprite.</div>
        </Section>
        {src === 'voxel' && <Section title="Approximate volume">
          <Row label="Head depth"><Slider min={0.3} max={1.6} step={0.05} value={p.ref3d.depthHead} onChange={(v) => cfg({ depthHead: v })} /></Row>
          <Row label="Torso/arms"><Slider min={0.3} max={1.6} step={0.05} value={p.ref3d.depthTorso} onChange={(v) => cfg({ depthTorso: v })} /></Row>
          <Row label="Legs"><Slider min={0.3} max={1.6} step={0.05} value={p.ref3d.depthLegs} onChange={(v) => cfg({ depthLegs: v })} /></Row>
          <Check checked={p.ref3d.round} onChange={(v) => cfg({ round: v })} label="Rounded cross-sections (organic volume)" />
          {vox && <div className="text-[11px] text-zinc-500">Grid {vox.w}×{vox.h}×{vox.d} · {vox.solid.reduce((a, b) => a + b, 0)} voxels. Depth bands use your shoulder/hip markers.</div>}
        </Section>}
        <Section title="Camera">
          <Row label="Projection"><Btn small active={cam.ortho} onClick={() => set({ ortho: true })}>Orthographic</Btn><Btn small active={!cam.ortho} onClick={() => set({ ortho: false })}>Perspective</Btn></Row>
          <Row label="Yaw°"><Slider min={-180} max={180} value={Math.round((cam.yaw * 180) / Math.PI)} onChange={(v) => set({ yaw: (v * Math.PI) / 180 })} /><span className="w-9 text-right">{Math.round((cam.yaw * 180) / Math.PI)}</span></Row>
          <Row label="Pitch°"><Slider min={-60} max={60} value={Math.round((cam.pitch * 180) / Math.PI)} onChange={(v) => set({ pitch: (v * Math.PI) / 180 })} /><span className="w-9 text-right">{Math.round((cam.pitch * 180) / Math.PI)}</span></Row>
          <Row label="Camera zoom"><Slider min={0.25} max={4} step={0.01} value={cam.zoom} onChange={(v) => set({ zoom: v })} /><span className="w-11 text-right tabular-nums">{Math.round(cam.zoom * 100)}%</span></Row>
          <div className="flex flex-wrap gap-1">{DIRS.map((d, i) => <Btn key={d} small onClick={() => set({ yaw: [0, Math.PI, Math.PI / 2, -Math.PI / 2][i], pitch: 0, ortho: true })}>{d}</Btn>)}<Btn small active={turn} icon="rot" onClick={() => setTurn(!turn)}>Turntable</Btn><Btn small title="Reset camera" onClick={() => setCam(defaultCam())}>Reset</Btn></div>
        </Section>
        <Section title="Lighting & inspection">
          <Row label="Light az°"><Slider min={-180} max={180} value={Math.round((cam.light[0] * 180) / Math.PI)} onChange={(v) => set({ light: [(v * Math.PI) / 180, cam.light[1]] })} /></Row>
          <Row label="Light el°"><Slider min={-10} max={90} value={Math.round((cam.light[1] * 180) / Math.PI)} onChange={(v) => set({ light: [cam.light[0], (v * Math.PI) / 180] })} /></Row>
          <Row label="Ambient"><Slider min={0} max={1} step={0.05} value={cam.ambient} onChange={(v) => set({ ambient: v })} /></Row>
          <div className="flex gap-3"><Check checked={cam.flat} onChange={(v) => set({ flat: v })} label="Unlit (colours only)" /><Check checked={depth} onChange={setDepth} label="Depth view" /></div>
        </Section>
        <Section title="Render pixel-art reference">
          <Row label="Resolution"><Select value={res} onChange={setRes} options={RES} /></Row>
          <div className="flex flex-wrap gap-1"><Btn small icon="export" onClick={exportPng}>Export PNG</Btn><Btn small icon="export" onClick={four}>4 directions (zip)</Btn><Btn small icon="layers" onClick={sendRef}>Send to reference layer</Btn></div>
          <div className="text-[11px] text-zinc-500">Output is point-sampled (no smoothing) at the chosen size. Use it as a guide to redraw frames; it is never inserted into your art automatically.</div>
        </Section>
        <Section title="Limitations" open={false}><div className="text-[11px] text-zinc-500 space-y-1"><p>• Imported models render in their authored pose; 3D skeletal posing is not implemented.</p><p>• Blender cannot be launched from this browser build; export OBJ/GLB from Blender and import them here.</p><p>• Models are flat-shaded; textures and skinning are ignored.</p></div></Section>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        {!shown ? <Empty icon="cube" title="Nothing to preview yet" text={src === 'voxel' ? 'Load a front view and at least one side view in Character Setup (or open a sample project), then return here.' : 'Import an OBJ or GLB model to preview it.'} /> :
          <Stage w={ow} h={oh} draw={(ctx) => drawData(ctx, shown.data, shown.w, shown.h)} deps={[shown]} bg={s.bg} fitKey={`3d${res}`} cursor="grab">
            <div className="absolute left-2 top-2 rounded bg-black/50 px-2 py-1 text-[11px] text-zinc-300 pointer-events-none">Wheel: smooth zoom at cursor · Drag / Space + drag: pan</div>
          </Stage>}
      </div>
    </div>
  );
}
export const _y = _d;
