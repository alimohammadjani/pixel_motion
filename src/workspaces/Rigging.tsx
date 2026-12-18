import { useState } from 'react';
import { store, useProject } from '../core/store';
import { DIRS, type Bone, type Dir, type PoseVal } from '../core/types';
import { D2R, addBoneWorld, autoRig, deleteBone, depthOfScale, depthScale, mirrorRig, newPose, reparent, swapLR, descendants } from '../core/rig';
import { autoImageRig, autoRigidImageRig, bindImageToRig, boundPixelCount } from '../core/imageRig';
import { confirmDo } from '../app/actions';
import { emit, toast, ui, useUI } from '../app/ui';
import RigStage from '../ui/RigStage';
import { Btn, Check, Empty, Icon, Num, Row, Section, Select, Slider, TextIn } from '../ui/kit';

export function DirTabs({ dir, onChange }: { dir: Dir; onChange: (d: Dir) => void }) {
  const p = useProject();
  return <div className="flex gap-1">{DIRS.map((d) => <Btn key={d} small active={dir === d} onClick={() => onChange(d)} title={p.character.views[d].img ? '' : 'No reference image for this direction'}>{d[0].toUpperCase() + d.slice(1)}{p.character.rigs[d].bones.length ? ` · ${p.character.rigs[d].bones.length}` : ''}</Btn>)}</div>;
}
const RAD = 180 / Math.PI;
export function mirrorPoseOf(rig: { bones: Bone[] }, pose: Record<string, PoseVal>) {
  const out: Record<string, PoseVal> = {}; const byName = new Map(rig.bones.map((b) => [b.name, b.id]));
  for (const b of rig.bones) { const pv = pose[b.id] ?? newPose(); const other = byName.get(swapLR(b.name)) ?? b.id; out[other] = { ...pv, dx: -pv.dx, rot: -pv.rot }; }
  return out;
}
export default function Rigging() {
  const p = useProject(); const s = useUI(); const dir = s.dir; const view = p.character.views[dir]; const rig = p.character.rigs[dir];
  const [mode, setMode] = useState<'edit' | 'pose'>('edit'); const [tool, setTool] = useState<'select' | 'create' | 'ik' | 'depth'>('select'); const [ghost, setGhost] = useState(true); const [snap, setSnap] = useState(0); const [bend, setBend] = useState<1 | -1>(1);
  const [bindMode, setBindMode] = useState<'regions' | 'rigid'>('regions');
  const bone = rig.bones.find((b) => b.id === s.selBone) ?? null; const pose = s.tempPose;
  const imageMode = rig.source === 'image' || (!rig.source && !!rig.imageBinding && !rig.parts.length);
  const w = view.img?.w ?? rig.imageBinding?.width ?? 32, h = view.img?.h ?? rig.imageBinding?.height ?? 48;
  const selBone = (id: string | null) => ui.set({ selBone: id });
  const kids = (parent: string | null) => rig.bones.filter((b) => b.parent === parent);
  const Tree = ({ parent, depth }: { parent: string | null; depth: number }) => <>{kids(parent).map((b) => (
    <div key={b.id}>
      <div onClick={() => selBone(b.id)} className={`flex items-center gap-1 h-6 rounded px-1 text-[12px] cursor-pointer ${b.id === s.selBone ? 'bg-cyan-500/20' : 'hover:bg-white/5'}`} style={{ paddingLeft: 4 + depth * 12 }}>
        <Icon n="bone" s={12} /><span className="flex-1 truncate">{b.name}</span>
        <button title="Lock" onClick={(e) => { e.stopPropagation(); store.commit('Lock bone'); b.locked = !b.locked; store.touch(); }} className={b.locked ? 'text-amber-400' : 'text-zinc-600'}><Icon n={b.locked ? 'lock' : 'unlock'} s={12} /></button>
        <button title="Hide in overlay" onClick={(e) => { e.stopPropagation(); store.commit('Hide bone'); b.hidden = !b.hidden; store.touch(); }} className={b.hidden ? 'text-zinc-600' : 'text-zinc-300'}><Icon n={b.hidden ? 'eyeoff' : 'eye'} s={12} /></button>
      </div><Tree parent={b.id} depth={depth + 1} />
    </div>))}</>;
  const setP = (id: string, patch: Partial<PoseVal>) => ui.set({ tempPose: { ...pose, [id]: { ...(pose[id] ?? newPose()), ...patch } } });
  const pv = bone ? pose[bone.id] ?? newPose() : newPose();
  const other = dir === 'left' ? 'right' : dir === 'right' ? 'left' : null;
  const confirmReplace = () => !rig.bones.length || confirmDo('Replace the current skeleton and image binding? Existing parts are kept but will be inactive in image mode.');
  const autoRegions = () => {
    if (!view.img) return toast('Load a reference image first. No Parts are needed.', 'error'); if (!confirmReplace()) return;
    try { store.commit('Auto image rig'); autoImageRig(rig, view, dir); store.touch(); ui.set({ tempPose: {}, selBone: null }); emit('rig:image'); emit('rig:auto'); toast(`Image rig created: ${rig.bones.length} bones, direct pixel regions, 0 Parts required.`, 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  const bindCurrent = (mode: 'regions' | 'rigid' = bindMode, boneId = s.selBone) => {
    const img = view.img ?? (rig.imageBinding?.pixels ? { w: rig.imageBinding.width, h: rig.imageBinding.height, data: rig.imageBinding.pixels } : null);
    if (!img) return toast('Load a reference image first.', 'error'); if (!rig.bones.length) return toast('Create bones or use Auto image rig first.', 'error');
    if (!imageMode && rig.parts.length && !confirmDo('Bind the image directly? Existing parts are kept but inactive until you switch back to Parts mode.')) return;
    try { store.commit('Bind image pixels'); bindImageToRig(rig, img, { mode, boneId: boneId ?? undefined }); store.touch(); emit('rig:image'); toast(mode === 'rigid' ? 'Whole image rigidly bound to one bone.' : 'Opaque pixels bound to automatic bone regions.', 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  const objectRig = () => {
    if (!view.img) return toast('Load an object image first.', 'error'); if (!confirmReplace()) return;
    try { store.commit('Rigid object image rig'); autoRigidImageRig(rig, view); store.touch(); ui.set({ tempPose: {}, selBone: rig.bones[0]?.id ?? null }); emit('rig:image'); toast('Object rig created with one centre-pivot bone and no Parts.', 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  const chooseSource = (source: 'parts' | 'image') => {
    if (source === 'image' && !rig.imageBinding) return toast('Bind the image first.', 'error'); if (source === 'parts' && !rig.parts.length) return toast('This rig has no Parts.', 'error');
    store.commit('Switch rig source'); rig.source = source; store.touch(); ui.set({ tempPose: {} });
  };
  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-64 shrink-0 border-r border-white/10 bg-[#1a1b20] overflow-y-auto">
        <Section title="Skeleton" right={<Btn small icon="bone" title="Build a humanoid skeleton from extracted parts" onClick={() => { if (!rig.parts.length) return toast('Extract parts in Character Setup first, or use Auto image rig below.', 'error'); if (rig.bones.length && !confirmDo('Replace the current skeleton?')) return; store.commit('Auto rig'); autoRig(rig); store.touch(); ui.set({ tempPose: {} }); emit('rig:auto'); }}>From parts</Btn>}>
          {rig.bones.length ? <Tree parent={null} depth={0} /> : <div className="text-[11px] text-zinc-500">No bones. Use Auto image rig directly from a picture, create an object rig, or drag with Create bone.</div>}
        </Section>
        <Section title="Image rig — no Parts">
          <div className="text-[11px] text-zinc-500">Bind the reference image itself. Markers improve the suggested skeleton, but extracted Parts are never required. Rebind after changing the skeleton or source image.</div>
          {!view.img && <Btn small icon="import" onClick={() => ui.set({ modal: 'import' })}>Load reference image</Btn>}
          <Btn small icon="bone" disabled={!view.img} onClick={autoRegions}>Auto regions + skeleton</Btn>
          <Row label="Bind mode"><Select value={bindMode} onChange={(v) => setBindMode(v as 'regions' | 'rigid')} options={[['regions', 'Automatic regions'], ['rigid', 'Whole image / one bone']]} /></Row>
          <div className="flex flex-wrap gap-1"><Btn small disabled={!view.img && !rig.imageBinding?.pixels || !rig.bones.length} onClick={() => bindCurrent()}>Bind current bones</Btn><Btn small disabled={!view.img} onClick={objectRig}>Object: one bone</Btn></div>
          {rig.imageBinding && <div className="text-[11px] text-emerald-300/80">{rig.imageBinding.mode === 'rigid' ? 'Rigid whole-image bind' : 'Automatic pixel regions'} · {rig.imageBinding.bones.length} bound bone(s)</div>}
          {rig.imageBinding && rig.parts.length > 0 && <Row label="Render source"><Select value={imageMode ? 'image' : 'parts'} onChange={(v) => chooseSource(v as 'parts' | 'image')} options={[['image', 'Image pixels'], ['parts', 'Existing Parts']]} /></Row>}
        </Section>
        <Section title={`Parts (${rig.parts.length})${imageMode && rig.parts.length ? ' · inactive' : ''}`}>
          {rig.parts.map((pt) => <div key={pt.id} className={`flex items-center gap-1 text-[11px] ${pt.id === s.selPart ? 'text-cyan-300' : 'text-zinc-400'}`}><span className="flex-1 truncate cursor-pointer" onClick={() => ui.set({ selPart: pt.id })}>{pt.name}</span>
            <Select w="w-24" value={pt.bone ?? ''} onChange={(v) => { store.commit('Attach part'); pt.bone = v || null; store.touch(); emit(v ? 'part:attach' : 'part:detach'); }} options={[['', '— detached —'], ...rig.bones.map((b) => [b.id, b.name] as [string, string])]} /></div>)}
          {!rig.parts.length && <div className="text-[11px] text-zinc-500">No Parts — image rigging works without them.</div>}
        </Section>
        <Section title="Mirror rig">
          <div className="text-[11px] text-zinc-500">Creates the opposite side view's skeleton, parts, and direct image binding by mirroring across the centreline.</div>
          {other ? <Btn small icon="mirror" onClick={() => { const src = p.character.rigs[other]; if (!src.bones.length) return toast(`The ${other} rig is empty.`, 'error'); if (rig.bones.length && !confirmDo(`Replace the ${dir} rig with a mirrored ${other} rig?`)) return; store.commit('Mirror rig'); const cx = p.character.views[other].centerX ?? (p.character.views[other].img?.w ?? 32) / 2; p.character.rigs[dir] = mirrorRig(src, cx).rig; store.touch(); emit('rig:mirror'); }}>From {other} → {dir}</Btn> : <div className="text-[11px] text-zinc-600">Available for left/right directions.</div>}
        </Section>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-white/10 bg-[#17181c] text-[12px]">
          <DirTabs dir={dir} onChange={(d) => ui.set({ dir: d, selBone: null, selPart: null, tempPose: {} })} />
          <span className="w-px h-5 bg-white/10" />
          <Btn small active={mode === 'edit'} onClick={() => setMode('edit')} title="Edit the rest pose: move joints and tips">Rest pose</Btn><Btn small active={mode === 'pose'} onClick={() => setMode('pose')} title="Rotate / translate bones to pose the character">Pose</Btn>
          <span className="w-px h-5 bg-white/10" />
          <Btn small icon="move" active={tool === 'select'} onClick={() => setTool('select')} title="Select bones. Edit mode: drag joint (move) / tip (rotate+length). Pose mode: drag tip rotates, Shift = translate">Select</Btn>
          <Btn small icon="bone" active={tool === 'create'} disabled={mode !== 'edit'} onClick={() => setTool('create')} title="Drag on canvas to create a bone. Start at another bone's tip to connect it as a child">Create bone</Btn>
          <Btn small icon="ik" active={tool === 'ik'} disabled={mode !== 'pose'} onClick={() => setTool('ik')} title="Inverse kinematics: drag the tip of a lower arm/leg bone and its parent follows">IK</Btn>
          <Btn small icon="cube" active={tool === 'depth'} disabled={mode !== 'pose'} onClick={() => setTool('depth')} title="Step depth: drag up on a limb to push it towards the camera (it gets shorter and rises, like a leg stepping at the viewer), drag down to bring it back. Works in all four views and is keyable in Animation Studio.">Step</Btn>
          {tool === 'ik' && <Btn small onClick={() => setBend(bend === 1 ? -1 : 1)} title="Flip the elbow/knee bend direction">Bend {bend === 1 ? '↻' : '↺'}</Btn>}
          <Check checked={ghost} onChange={setGhost} label="Source ghost" />
          <span className="ml-auto text-zinc-500 flex items-center gap-1">Rotation snap <Select w="w-20" value={String(snap)} onChange={(v) => setSnap(+v)} options={[['0', 'Free'], ['15', '15°'], ['22.5', '22.5°'], ['45', '45°']]} /></span>
        </div>
        {!view.img && !rig.parts.length && !rig.bones.length && !rig.imageBinding ? <Empty icon="bone" title={`No ${dir} character yet`} text="Load a reference image and use Auto regions or Object: one bone. Parts are optional; you can also open a saved project from File → Open." /> :
          <RigStage rig={rig} w={w} h={h} pose={pose} mode={mode} tool={tool} selBone={s.selBone} onSelect={selBone} ghost={view.img} showGhost={ghost} snap={snap} bend={bend} fitKey={`rig${dir}${w}x${h}`}
            onBegin={(l) => store.commit(l)} onPose={(np, ch) => { ui.set({ tempPose: np }); void ch; emit('pose:set'); }} onRestChange={() => store.soft()}
            onCreate={(jx, jy, tx, ty, parent) => { store.commit('Create bone'); const b = addBoneWorld(rig, parent ? `Bone ${rig.bones.length + 1}` : rig.bones.length ? `Bone ${rig.bones.length + 1}` : 'Root', jx, jy, tx, ty, parent); store.touch(); selBone(b.id); emit('bone:create'); if (parent) emit('bone:connect'); }} extraDeps={[mode, tool, s.selBone]} />}
      </div>
      <div className="w-72 shrink-0 border-l border-white/10 bg-[#1a1b20] overflow-y-auto">
        {!bone ? <div className="p-4 text-[12px] text-zinc-500">Select a bone to edit its properties. In Pose mode you can drag bone tips directly on the canvas.</div> : <>
          <Section title="Bone">
            <Row label="Name"><TextIn value={bone.name} onChange={(v) => { store.commit('Rename bone'); bone.name = v; store.touch(); emit('bone:rename'); }} /></Row>
            <Row label="Parent"><Select value={bone.parent ?? ''} onChange={(v) => { store.commit('Reparent'); if (!reparent(rig, bone.id, v || null)) toast('A bone cannot be its own descendant.', 'error'); store.touch(); emit('bone:parent'); }} options={[['', '— none (root) —'], ...rig.bones.filter((b) => b.id !== bone.id && !descendants(rig.bones, bone.id).includes(b.id)).map((b) => [b.id, b.name] as [string, string])]} /></Row>
            <Row label="Joint x,y"><Num w="w-14" step={0.5} value={bone.x} onChange={(v) => { store.commit('Bone'); bone.x = v; store.touch(); }} /><Num w="w-14" step={0.5} value={bone.y} onChange={(v) => { store.commit('Bone'); bone.y = v; store.touch(); }} /></Row>
            <Row label="Rest rot°"><Num w="w-16" value={Math.round(bone.rot * RAD * 10) / 10} onChange={(v) => { store.commit('Bone'); bone.rot = v * D2R; store.touch(); }} /></Row>
            <Row label="Length"><Num w="w-16" min={1} value={bone.len} onChange={(v) => { store.commit('Bone'); bone.len = v; store.touch(); }} /></Row>
            <div className="flex gap-1 flex-wrap"><Check checked={bone.locked} onChange={(v) => { store.commit('Bone'); bone.locked = v; store.touch(); }} label="Locked" /><Check checked={bone.hidden} onChange={(v) => { store.commit('Bone'); bone.hidden = v; store.touch(); }} label="Hidden" /><Btn small danger icon="trash" onClick={() => { if (confirmDo(`Delete bone "${bone.name}"? Children are re-parented.`)) { store.commit('Delete bone'); deleteBone(rig, bone.id); store.touch(); selBone(null); } }}>Delete</Btn></div>
          </Section>
          {rig.imageBinding && <Section title="Direct image binding">
            <div className="text-[11px] text-zinc-400">{boundPixelCount(rig.imageBinding, bone.id)} source pixels assigned to <b className="text-zinc-200">{bone.name}</b>.</div>
            <div className="text-[11px] text-zinc-500">Mode: {rig.imageBinding.mode === 'rigid' ? 'whole image, rigid' : 'automatic regions'}. Pose this bone to transform its actual image pixels.</div>
            <Btn small disabled={!view.img && !rig.imageBinding.pixels} onClick={() => bindCurrent('rigid', bone.id)}>Bind whole image to this bone</Btn>
          </Section>}
          <Section title="Attached parts">
            {rig.parts.filter((x) => x.bone === bone.id).map((x) => <div key={x.id} className="flex items-center gap-1 text-[12px]"><span className="flex-1">{x.name}</span><Btn small onClick={() => { store.commit('Detach'); x.bone = null; store.touch(); emit('part:detach'); }}>Detach</Btn></div>)}
            <Select value="" onChange={(v) => { if (!v) return; store.commit('Attach part'); const x = rig.parts.find((q) => q.id === v)!; x.bone = bone.id; store.touch(); emit('part:attach'); }} options={[['', 'Attach part…'], ...rig.parts.filter((x) => x.bone !== bone.id).map((x) => [x.id, x.name + (x.bone ? ' (move)' : '')] as [string, string])]} />
          </Section>
          <Section title="Pose (preview only – key it in Animation Studio)">
            <Row label="Rotate°"><Num w="w-16" value={Math.round(pv.rot * RAD * 10) / 10} onChange={(v) => setP(bone.id, { rot: v * D2R })} /></Row>
            <Row label="Move x,y"><Num w="w-14" step={0.5} value={pv.dx} onChange={(v) => setP(bone.id, { dx: v })} /><Num w="w-14" step={0.5} value={pv.dy} onChange={(v) => setP(bone.id, { dy: v })} /></Row>
            <Row label="Step depth"><Slider min={0} max={Math.max(2, Math.round(Math.abs(bone.len)))} step={0.5} value={Math.round(depthOfScale(bone.len, pv.sx) * 10) / 10} onChange={(v) => setP(bone.id, { sx: depthScale(bone.len, v) })} /><span className="w-10 text-right tabular-nums text-zinc-400">{Math.round(pv.sx * 100)}%</span></Row>
            <div className="text-[11px] text-zinc-500">Step depth = how much of this bone points at the camera. {Math.round(pv.sx * 100)}% long means a limb stepping towards the viewer; 100% lies flat in the picture. Front/back views cannot show a forward/back swing any other way.</div>
            <Row label="Scale x,y"><Num w="w-14" step={0.05} min={0.1} value={pv.sx} onChange={(v) => setP(bone.id, { sx: v })} /><Num w="w-14" step={0.05} min={0.1} value={pv.sy} onChange={(v) => setP(bone.id, { sy: v })} /></Row>
            <div className="text-[11px] text-zinc-500">Scaling stretches pixels; rigid cutout is recommended for pixel art.</div>
          </Section>
        </>}
        <Section title="Pose tools">
          <div className="flex flex-wrap gap-1"><Btn small onClick={() => ui.set({ tempPose: {} })}>Reset pose</Btn><Btn small icon="mirror" onClick={() => ui.set({ tempPose: mirrorPoseOf(rig, pose) })} title="Mirror the pose left ↔ right">Mirror pose</Btn></div>
          <div className="text-[11px] text-zinc-500">{rig.bones.length} bones · {rig.parts.filter((x) => !x.bone).length} detached parts · {dir}</div>
        </Section>
      </div>
    </div>
  );
}
