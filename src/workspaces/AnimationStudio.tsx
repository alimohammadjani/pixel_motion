import { useEffect, useRef, useState } from 'react';
import { store, useProject } from '../core/store';
import { DIRS, uid, type Dir, type Ease, type MotionSettings, type PoseVal, type RigClip } from '../core/types';
import { CHANNELS, EASES, TEMPLATES, TEMPLATE_NAMES, bakeClip, defaultSettings, evalPose, generateTracks, hasKeyAt, newRigClip, removeKey, renderClipFrame, sampleTrack, setKey, trackKey, type Channel, CHANNEL_DEFAULT } from '../core/anim';
import { remapTracks, snapPose, D2R, depthOfScale, depthScale, solveIK2 } from '../core/rig';
import { buildBridge, guideSkeleton, solveTracks } from '../core/rig3d';
import { suggestMotionSettings, CAPABILITIES } from '../core/assist';
import { BUILTIN_EFFECTS, createClipEffect } from '../core/effects';
import { confirmDo } from '../app/actions';
import { emit, toast, ui, useUI } from '../app/ui';
import RigStage from '../ui/RigStage';
import { DirTabs } from './Rigging';
import Stage, { drawData } from '../ui/Stage';
import { Btn, Check, Empty, Icon, Num, Row, Section, Select, Slider, TextIn } from '../ui/kit';

const CELL = 22; const RAD = 180 / Math.PI;
function keyBone(tr: RigClip['tracks'][Dir], id: string, pv: PoseVal, t: number, ease: Ease) {
  for (const ch of CHANNELS) { const k = trackKey(id, ch); if (tr[k] || Math.abs(pv[ch] - CHANNEL_DEFAULT[ch]) > 1e-6) setKey(tr, k, t, pv[ch], ease); }
}
function DirPreview({ clip, t, snap, onPick }: { clip: RigClip; t: number; snap: number; onPick: (d: Dir) => void }) {
  const p = useProject(); const s = useUI();
  return (
    <div className="flex gap-2 p-2 border-t border-white/10 bg-[#15161a] overflow-x-auto">
      {DIRS.map((d) => { const rig = p.character.rigs[d]; const w = p.w, h = p.h; const z = Math.max(1, Math.min(4, Math.floor(110 / h)));
        return (
          <div key={d} onClick={() => onPick(d)} className={`shrink-0 rounded border p-1 cursor-pointer ${s.dir === d ? 'border-cyan-500/60 bg-cyan-500/5' : 'border-white/10'}`}>
            <div className="text-[10px] uppercase text-zinc-500 mb-0.5">{d}</div>
            {rig.bones.length ? <MiniRig key={d + clip.id} d={d} t={t} z={z} w={w} h={h} snap={snap} clip={clip} /> : <div style={{ width: w * z, height: h * z }} className="flex items-center justify-center text-[10px] text-zinc-600 text-center">no rig</div>}
          </div>); })}
    </div>
  );
}
function MiniRig({ d, t, z, w, h, snap, clip }: { d: Dir; t: number; z: number; w: number; h: number; snap: number; clip: RigClip }) {
  const p = useProject(); const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const { data } = renderClipFrame(p, clip, d, t, { w, h, snapDeg: snap });
    const c = ref.current!; const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h; tmp.getContext('2d')!.putImageData(new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    const g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, w * z, h * z);
  });
  return <canvas ref={ref} width={w * z} height={h * z} className="block bg-[repeating-conic-gradient(#3a3b42_0%_25%,#2d2e34_0%_50%)] [background-size:8px_8px]" />;
}

export default function AnimationStudio() {
  const p = useProject(); const s = useUI(); const dir = s.dir; const rig = p.character.rigs[dir]; const view = p.character.views[dir];
  const clip = p.rigClips.find((c) => c.id === s.clipId) ?? p.rigClips[0] ?? null; const t = clip ? Math.min(s.clipT, clip.length - 1) : 0;
  const [tpl, setTpl] = useState('Walk'); const [snap, setSnap] = useState(0); const [bend, setBend] = useState<1 | -1>(1); const [tool, setTool] = useState<'select' | 'ik' | 'depth'>('select'); const [ch, setCh] = useState<Channel>('rot'); const [mirrorCopy, setMirrorCopy] = useState(false); const [fromDir, setFromDir] = useState<Dir>('left'); const [bakeAll, setBakeAll] = useState(false); const [prompt, setPrompt] = useState('A heavy, tired walk with lots of hair sway'); const [busy, setBusy] = useState(false); const [ghost, setGhost] = useState(false);
  const [effectPreset, setEffectPreset] = useState(BUILTIN_EFFECTS[0].id);
  const [bridgeFrom, setBridgeFrom] = useState<Dir>('left'); const [showGuide, setShowGuide] = useState(true); const [limbLift, setLimbLift] = useState(1.5);
  const bridge = buildBridge(p);
  const tracks = clip?.tracks[dir] ?? {}; const bone = rig.bones.find((b) => b.id === s.selBone) ?? null;
  useEffect(() => { if (!s.clipPlaying || !clip) return; const t0 = performance.now(), start = s.clipT; let raf = 0, last = -1; const tick = (now: number) => { let f = start + ((now - t0) * clip.fps) / 1000; if (clip.loop) f %= clip.length; else if (f >= clip.length - 1) { ui.set({ clipT: clip.length - 1, clipPlaying: false }); return; } const i = Math.floor(f); if (i !== last) { last = i; ui.set({ clipT: i }); } raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf); }, [s.clipPlaying, clip?.id]);
  if (!clip) return (
    <div className="flex-1 flex items-center justify-center"><Empty icon="film" title="No rig animations yet" text="Create a clip from a template (Idle, Walk, Run, Jump, Attack…). Clips are generated for every direction that has a rig; they are editable starting points.">
      <div className="flex gap-2 items-center"><Select value={tpl} onChange={setTpl} options={TEMPLATE_NAMES} w="w-36" /><Btn icon="plus" onClick={() => { if (!DIRS.some((d) => p.character.rigs[d].bones.length)) return toast('Build a rig first (Character Setup → Rigging), or open a sample project.', 'error'); store.commit('New clip'); const c = newRigClip(tpl, p.character.rigs); p.rigClips.push(c); store.touch(); ui.set({ clipId: c.id, clipT: 0 }); emit('clip:create'); }}>Create clip</Btn></div></Empty></div>
  );
  const evalNow = evalPose(rig, tracks, t, clip.loop, clip.length);
  const bridgePose = evalPose(p.character.rigs[bridgeFrom], clip.tracks[bridgeFrom] ?? {}, t, clip.loop, clip.length).pose;
  const guide = showGuide && bridge.order.length ? (ctx: CanvasRenderingContext2D) => {
    const segs = guideSkeleton(p, bridge, bridgeFrom, bridgePose, dir);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([2, 2]); ctx.lineWidth = 1.2;
    for (const s of segs) {
      ctx.strokeStyle = s.matched ? 'rgba(34,211,238,0.75)' : 'rgba(244,114,182,0.8)';
      ctx.beginPath(); ctx.moveTo(s.a[0], s.a[1]); ctx.lineTo(s.b[0], s.b[1]); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.fillStyle = 'rgba(34,211,238,0.95)';
    for (const s of segs) { ctx.beginPath(); ctx.arc(s.a[0], s.a[1], 0.75, 0, 7); ctx.fill(); }
  } : null;
  const stageW = p.w, stageH = p.h;
  const stagePose = snap ? snapPose(evalNow.pose, snap) : evalNow.pose;
  const modify = (label: string, fn: () => void) => { store.commit(label); fn(); store.touch(); };
  const addClipEffect = () => {
    const preset = [...BUILTIN_EFFECTS, ...p.effectPresets].find((e) => e.id === effectPreset); if (!preset) return toast('Choose an effect preset first.', 'error');
    modify('Add clip effect', () => { const e = createClipEffect(preset); (clip.effects ??= []).push(e); }); emit('effect:apply');
    toast(`${preset.name} added to the rig timeline. Press Play or edit it in Effects.`, 'ok');
  };
  const openClipEffects = () => { ui.set({ ws: 'effects', effectClipId: clip.id, frameIdx: t, effectPlaying: false, clipPlaying: false }); emit('ws:effects'); };
  const keyed = (id: string) => hasKeyAt(tracks, id, t);
  const setT = (n: number) => ui.set({ clipT: Math.max(0, Math.min(clip.length - 1, Math.round(n))), clipPlaying: false });
  const keySel = () => bone && modify('Key bone', () => { keyBone(tracks, bone.id, evalNow.pose[bone.id], t, clip.settings.ease); emit('key:set'); });
  const keyAll = () => modify('Key all', () => { rig.bones.forEach((b) => keyBone(tracks, b.id, evalNow.pose[b.id], t, clip.settings.ease)); emit('key:set'); });
  const delKey = () => bone && modify('Delete key', () => { CHANNELS.forEach((c) => removeKey(tracks, trackKey(bone.id, c), t)); });
  const setSet = (patch: Partial<MotionSettings>) => modify('Motion settings', () => { clip.settings = { ...clip.settings, ...patch }; });
  const regen = (all: boolean) => { if (!confirmDo(`Regenerate keyframes from the "${clip.template}" template${all ? ' for ALL directions' : ` for ${dir}`}? Existing keys will be replaced.`)) return; modify('Regenerate', () => { for (const d of all ? DIRS : [dir]) clip.tracks[d] = generateTracks(clip.template, p.character.rigs[d], d, clip.settings, clip.length); emit('clip:regen'); }); };
  const copyTracks = () => { const src = p.character.rigs[fromDir]; if (fromDir === dir) return toast('Pick a different source direction.', 'error'); modify('Copy animation', () => { clip.tracks[dir] = remapTracks(src, rig, clip.tracks[fromDir] ?? {}, mirrorCopy); emit('dir:copy'); }); toast(`Copied ${fromDir} → ${dir}${mirrorCopy ? ' (mirrored)' : ''}. You can still correct ${dir} independently.`, 'ok'); };
  const solveInto = (targets: Dir[]) => {
    if (!bridge.ok) { toast(bridge.warnings[0] ?? 'The 3D bridge needs one facing rig and one side rig.', 'error'); return; }
    const dirs = targets.filter((d) => d !== bridgeFrom && p.character.rigs[d].bones.length > 0);
    if (!dirs.length) return toast('Pick a source direction that differs from the target, or rig the target direction first.', 'error');
    if (!confirmDo(`Solve ${dirs.join(', ')} from ${bridgeFrom} in 3D? Their keys are replaced; other directions keep their animation.`)) return;
    modify('3D solve', () => { for (const d of dirs) clip.tracks[d] = solveTracks(p, bridge, clip, bridgeFrom, d, { maxShift: limbLift }); emit('bridge:solve'); });
    toast(`Solved ${dirs.join(', ')} from ${bridgeFrom}. The projection cannot foreshorten rigid parts: check each direction and fix what needs a redraw.`, 'ok');
  };
  const bake = () => {
    const renderable = (d: Dir) => { const r = p.character.rigs[d], imageMode = r.source === 'image' || (!r.source && !!r.imageBinding && !r.parts.length); return !!r.bones.length && (imageMode ? !!r.imageBinding && (!!r.imageBinding.pixels || !!p.character.views[d].img) : r.parts.length > 0); };
    const dirs = bakeAll ? DIRS.filter(renderable) : [dir]; if (!dirs.length || !renderable(dir) && !bakeAll) return toast('Nothing to bake: create a part-based or image-bound rig with a source image first.', 'error');
    store.commit('Bake clip'); let first = ''; for (const d of dirs) { const a = bakeClip(p, clip, d, snap); p.anims.push(a); first ||= a.id; } store.touch(); emit('bake');
    const fx = clip.effects?.filter((e) => e.enabled !== false).length ?? 0;
    toast(`Rendered ${dirs.length * clip.length} raster frames into ${dirs.length} animation(s)${fx ? ` with ${fx} synchronized effect(s)` : ''}. Open the Pixel Editor to refine them frame by frame.`, 'ok'); ui.set({ animId: first, frameIdx: 0 });
  };
  const askAI = async () => { setBusy(true); try { const r = await suggestMotionSettings(p.assist, prompt, clip.template, clip.settings); modify('AI motion settings', () => { clip.settings = r; }); toast('Suggested settings applied to the clip. Press Regenerate to build keys from them.', 'ok'); } catch (e) { toast((e as Error).message, 'error'); } setBusy(false); };
  const curveW = 340, curveH = 90; const keys = bone ? tracks[trackKey(bone.id, ch)] ?? [] : [];
  const vals = bone ? Array.from({ length: clip.length * 4 + 1 }, (_, i) => sampleTrack(keys, i / 4, clip.loop, clip.length) ?? CHANNEL_DEFAULT[ch]) : []; const vmin = Math.min(...vals, CHANNEL_DEFAULT[ch] - 0.2), vmax = Math.max(...vals, CHANNEL_DEFAULT[ch] + 0.2);
  const cx = (tt: number) => 8 + (tt / Math.max(1, clip.length - 1)) * (curveW - 16), cy = (v: number) => curveH - 8 - ((v - vmin) / (vmax - vmin || 1)) * (curveH - 16);
  const dragKey = (e: React.PointerEvent, kt: number) => { if (!bone) return; store.commit('Edit curve'); const el = (e.currentTarget as SVGElement).ownerSVGElement!; const mv = (ev: PointerEvent) => { const r = el.getBoundingClientRect(); const y = ((ev.clientY - r.top) / r.height) * curveH; const v = vmin + ((curveH - 8 - y) / (curveH - 16)) * (vmax - vmin); const k = tracks[trackKey(bone.id, ch)].find((q) => q.t === kt); if (k) { k.v = ch === 'rot' ? Math.round(v * 1000) / 1000 : Math.round(v * 20) / 20; store.soft(); } }; const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); store.notify(); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); };
  const dragDiamond = (e: React.PointerEvent, id: string, t0: number) => {
    e.stopPropagation(); ui.set({ selBone: id, clipT: t0, clipPlaying: false }); const startX = e.clientX; let cur = t0; let began = false;
    const mv = (ev: PointerEvent) => { const nt = Math.max(0, Math.min(clip.length - 1, t0 + Math.round((ev.clientX - startX) / CELL))); if (nt === cur) return; if (!began) { store.commit('Move keys'); began = true; } for (const c of CHANNELS) { const arr = tracks[trackKey(id, c)]; const k = arr?.find((q) => q.t === cur); if (k && !arr.some((q) => q.t === nt)) { k.t = nt; arr.sort((a, b) => a.t - b.t); } } cur = nt; store.soft(); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (began) store.notify(); ui.set({ clipT: cur }); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  const SL = ({ k, label, min, max, step }: { k: keyof MotionSettings; label: string; min: number; max: number; step: number }) => <Row label={label}><Slider min={min} max={max} step={step} value={clip.settings[k] as number} onChange={(v) => setSet({ [k]: v } as Partial<MotionSettings>)} /><span className="w-8 text-right text-zinc-300">{clip.settings[k] as number}</span></Row>;
  const bonePose = bone ? evalNow.pose[bone.id] : null;
  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-56 shrink-0 border-r border-white/10 bg-[#1a1b20] overflow-y-auto">
        <Section title="Rig clips">
          {p.rigClips.map((c) => <div key={c.id} onClick={() => ui.set({ clipId: c.id, clipT: 0, clipPlaying: false })} className={`flex items-center gap-1.5 h-7 px-2 rounded cursor-pointer text-[12px] ${c.id === clip.id ? 'bg-cyan-500/20' : 'hover:bg-white/5'}`}><Icon n="film" s={13} /><span className="flex-1 truncate">{c.name}</span><span className="text-zinc-500 text-[10px]">{c.length}f</span></div>)}
        </Section>
        <Section title="New from template">
          <Select value={tpl} onChange={setTpl} options={TEMPLATE_NAMES.map((n) => [n, `${n} (${TEMPLATES[n].length}f${TEMPLATES[n].loop ? ', loop' : ''})`] as [string, string])} />
          <div className="flex gap-1"><Btn icon="plus" onClick={() => { store.commit('New clip'); const c = newRigClip(tpl, p.character.rigs, p.rigClips.some((x) => x.name === tpl) ? `${tpl} ${p.rigClips.length + 1}` : tpl); p.rigClips.push(c); store.touch(); ui.set({ clipId: c.id, clipT: 0 }); emit('clip:create'); }}>Create</Btn>
            <Btn small icon="copy" title="Duplicate clip" onClick={() => modify('Duplicate clip', () => { const c = structuredClone(clip); c.id = uid(); c.name += ' copy'; p.rigClips.push(c); ui.set({ clipId: c.id }); })} /><Btn small danger icon="trash" title="Delete clip" onClick={() => { if (confirmDo(`Delete clip "${clip.name}"?`)) { modify('Delete clip', () => { p.rigClips = p.rigClips.filter((c) => c.id !== clip.id); }); ui.set({ clipId: p.rigClips[0]?.id ?? null }); } }} /></div>
          <div className="text-[11px] text-zinc-500">Templates are editable starting points, adapted to the bones named in each rig (e.g. “Left Thigh”, “Hair”).</div>
        </Section>
        <Section title="Clip">
          <Row label="Name"><TextIn value={clip.name} onChange={(v) => modify('Rename clip', () => { clip.name = v; })} /></Row>
          <Row label="FPS"><Num value={clip.fps} min={1} max={60} onChange={(v) => modify('Clip', () => { clip.fps = Math.round(v); })} /></Row>
          <Row label="Frames"><Num value={clip.length} min={2} max={120} onChange={(v) => modify('Clip length', () => { clip.length = Math.round(v); })} /></Row>
          <Check checked={clip.loop} onChange={(v) => modify('Clip', () => { clip.loop = v; })} label="Loop" />
          <div className="text-[11px] text-zinc-500 flex items-center gap-1"><Icon n="link" s={11} /> Timing (FPS, length, loop) is shared by all four directions so they stay in sync.</div>
        </Section>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-white/10 bg-[#17181c] text-[12px]">
          <DirTabs dir={dir} onChange={(d) => ui.set({ dir: d, selBone: null })} />
          <span className="w-px h-5 bg-white/10" />
          <Btn small icon="move" active={tool === 'select'} onClick={() => setTool('select')} title="Drag a bone tip to rotate (autokey). Shift+drag = translate.">Pose</Btn><Btn small icon="ik" active={tool === 'ik'} onClick={() => setTool('ik')} title="IK: drag lower arm/leg tip; keys are written for the chain">IK</Btn>
          <Btn small icon="cube" active={tool === 'depth'} onClick={() => setTool('depth')} title="Step depth: drag up on a limb to push it towards the camera (shorter + higher, how a leg stepping forward reads from the front), drag down to come back. Keys are written automatically.">Step</Btn>
          {tool === 'ik' && <Btn small onClick={() => setBend(bend === 1 ? -1 : 1)}>Bend {bend === 1 ? '↻' : '↺'}</Btn>}
          <Check checked={ghost} onChange={setGhost} label="Source ghost" /><span className="ml-auto text-zinc-500">Rotation snap <Select w="w-20" value={String(snap)} onChange={(v) => setSnap(+v)} options={[['0', 'Free'], ['15', '15°'], ['22.5', '22.5°'], ['45', '45°']]} /></span>
        </div>
        {!rig.bones.length ? <Empty icon="bone" title={`No rig for ${dir}`} text="Create bones in the Rigging workspace, mirror a rig, or copy the animation from a direction that has one." /> :
          <RigStage rig={rig} w={stageW} h={stageH} ox={view.ox} oy={view.oy} renderFrame={() => renderClipFrame(p, clip, dir, t, { w: stageW, h: stageH, snapDeg: snap })} pose={stagePose} opacity={evalNow.opacity} mode="pose" tool={tool} selBone={s.selBone} onSelect={(id) => ui.set({ selBone: id })} snap={snap} bend={bend} ghost={view.img} showGhost={ghost} fitKey={`anim${dir}${stageW}x${stageH}:${view.ox},${view.oy}`}
            onBegin={(l) => store.commit(l)} onRestChange={() => {}} onCreate={() => {}} guide={guide} extraDeps={[t, clip.id, clip.effects, guide, bridgeFrom, showGuide, limbLift]}
            onPose={(np, changed) => { const cp = snap ? snapPose(np, snap) : np; for (const id of changed) keyBone(tracks, id, cp[id] ?? np[id], t, clip.settings.ease); store.soft(); emit('pose:key'); }} />}
        <DirPreview clip={clip} t={t} snap={snap} onPick={(d) => ui.set({ dir: d, selBone: null })} />
        <div className="shrink-0 border-t border-white/10 bg-[#17181c]" style={{ height: 270 }}>
          <div className="flex items-center gap-1.5 px-2 py-1 border-b border-white/5 text-[12px]">
            <Btn small icon="left" onClick={() => setT(t - 1)} /><Btn small icon={s.clipPlaying ? 'pause' : 'play'} active={s.clipPlaying} title="Play clip" onClick={() => ui.set({ clipPlaying: !s.clipPlaying })} /><Btn small icon="right" onClick={() => setT(t + 1)} />
            <span className="tabular-nums text-zinc-400 w-24">Frame {t + 1}/{clip.length}</span>
            <Btn small icon="key" disabled={!bone} onClick={keySel} title="Insert keys for the selected bone at this frame">Key bone</Btn><Btn small onClick={keyAll}>Key all</Btn><Btn small icon="trash" disabled={!bone || !keyed(bone.id)} onClick={delKey}>Delete key</Btn>
            {bone && <><span className="text-zinc-500 ml-2">Interp. @frame</span><Select w="w-24" value={tracks[trackKey(bone.id, 'rot')]?.find((k) => k.t === t)?.ease ?? clip.settings.ease} onChange={(v) => modify('Interpolation', () => { CHANNELS.forEach((c) => tracks[trackKey(bone.id, c)]?.forEach((k) => { if (k.t === t) k.ease = v as Ease; })); })} options={EASES} /></>}
          </div>
          <div className="flex h-[calc(100%-30px)]">
            <div className="flex-1 overflow-auto relative">
              <div style={{ width: 120 + clip.length * CELL }}>
                <div className="flex sticky top-0 z-10 bg-[#17181c] border-b border-white/5 cursor-pointer" onPointerDown={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setT((e.clientX - r.left - 120) / CELL - 0.5); }}>
                  <div className="w-[120px] shrink-0 text-[10px] text-zinc-500 px-2 py-0.5">Bones / FX</div>{Array.from({ length: clip.length }, (_, i) => <div key={i} style={{ width: CELL }} className={`text-center text-[9px] py-0.5 ${i === t ? 'bg-cyan-500/30 text-cyan-200' : 'text-zinc-500'}`}>{i + 1}</div>)}
                </div>
                {rig.bones.map((b) => (
                  <div key={b.id} className={`flex h-5 items-center ${b.id === s.selBone ? 'bg-cyan-500/10' : ''}`}>
                    <div onClick={() => ui.set({ selBone: b.id })} className="w-[120px] shrink-0 truncate text-[11px] px-2 cursor-pointer text-zinc-300">{b.name}</div>
                    <div className="relative flex" style={{ width: clip.length * CELL }} onPointerDown={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); ui.set({ selBone: b.id, clipT: Math.max(0, Math.min(clip.length - 1, Math.floor((e.clientX - r.left) / CELL))), clipPlaying: false }); }}>
                      {Array.from({ length: clip.length }, (_, i) => <div key={i} style={{ width: CELL }} className={`h-5 border-l border-white/[0.04] ${i === t ? 'bg-cyan-400/10' : ''}`} />)}
                      {Array.from({ length: clip.length }, (_, i) => (hasKeyAt(tracks, b.id, i) ? <div key={'k' + i} onPointerDown={(e) => dragDiamond(e, b.id, i)} style={{ left: i * CELL + CELL / 2 - 5 }} className="absolute top-[5px] w-2.5 h-2.5 rotate-45 bg-amber-400 border border-amber-200 cursor-ew-resize" title="Keyframe (drag to retime)" /> : null))}
                    </div>
                  </div>))}
                {(clip.effects ?? []).map((e) => <div key={e.id} className={`flex h-5 items-center ${e.enabled ? '' : 'opacity-40'}`}>
                  <div onClick={openClipEffects} className="w-[120px] shrink-0 truncate text-[11px] px-2 cursor-pointer text-purple-300" title="Edit this full-clip effect in Effects">FX · {e.settings.name}</div>
                  <div className="flex" style={{ width: clip.length * CELL }}>{Array.from({ length: clip.length }, (_, i) => <div key={i} style={{ width: CELL }} className={`h-5 border-l border-white/[0.04] ${i === t ? 'bg-purple-400/35' : e.enabled ? 'bg-purple-400/15' : 'bg-white/5'}`} />)}</div>
                </div>)}
              </div>
            </div>
            <div className="w-[360px] shrink-0 border-l border-white/10 p-2 text-[11px]">
              {bone ? <>
                <div className="flex items-center gap-2 mb-1"><span className="text-zinc-300 truncate">{bone.name}</span><Select w="w-16" value={ch} onChange={(v) => setCh(v as Channel)} options={[...CHANNELS]} /><span className="text-zinc-500">curve</span></div>
                <svg width={curveW} height={curveH} className="bg-black/30 rounded block" viewBox={`0 0 ${curveW} ${curveH}`}>
                  <line x1={0} x2={curveW} y1={cy(CHANNEL_DEFAULT[ch])} y2={cy(CHANNEL_DEFAULT[ch])} stroke="#444" strokeDasharray="3 3" /><line x1={cx(t)} x2={cx(t)} y1={0} y2={curveH} stroke="#22d3ee" opacity={0.6} />
                  <polyline fill="none" stroke="#a78bfa" strokeWidth={1.5} points={vals.map((v, i) => `${cx(i / 4)},${cy(v)}`).join(' ')} />
                  {keys.map((k) => <circle key={k.t} cx={cx(k.t)} cy={cy(k.v)} r={4} fill="#fbbf24" stroke="#fff" strokeWidth={0.8} className="cursor-ns-resize" onPointerDown={(e) => dragKey(e, k.t)}><title>{`frame ${k.t + 1}: ${ch === 'rot' ? (k.v * RAD).toFixed(1) + '°' : k.v.toFixed(2)} · ${k.ease}`}</title></circle>)}
                </svg>
                <div className="text-zinc-500 mt-1">Drag yellow points vertically to change values. {keys.length ? `${keys.length} keys.` : 'No keys on this channel yet.'}</div>
                {bonePose && <div className="text-zinc-500">Now: rot {(bonePose.rot * RAD).toFixed(1)}° · move {bonePose.dx.toFixed(1)}, {bonePose.dy.toFixed(1)} · step depth {depthOfScale(bone.len, bonePose.sx).toFixed(1)}px ({Math.round(bonePose.sx * 100)}% long)</div>}
                {bone && bonePose && <Row label="Step depth"><Slider min={0} max={Math.max(2, Math.round(Math.abs(bone.len)))} step={0.5} value={Math.round(depthOfScale(bone.len, bonePose.sx) * 10) / 10} onChange={(v) => modify('Step depth', () => { keyBone(tracks, bone.id, { ...bonePose, sx: depthScale(bone.len, v) }, t, clip.settings.ease); emit('pose:key'); })} /><span className="w-10 text-right tabular-nums text-zinc-400">{Math.round(bonePose.sx * 100)}%</span></Row>}
              </> : <div className="text-zinc-500 p-2">Select a bone (click its name or drag it on the canvas) to see its curves.</div>}
            </div>
          </div>
        </div>
      </div>
      <div className="w-72 shrink-0 border-l border-white/10 bg-[#1a1b20] overflow-y-auto">
        <Section title="Procedural motion">
          <div className="text-[11px] text-zinc-500">Template: <b className="text-zinc-300">{clip.template}</b>. Adjust then regenerate. Hand-edited keys are replaced on regenerate.</div>
          <SL k="strength" label="Strength" min={0.2} max={3} step={0.1} /><SL k="bob" label="Body bob" min={0} max={4} step={0.1} /><SL k="swing" label="Limb swing" min={0.1} max={3} step={0.1} />
          <SL k="secondary" label="Hair/cloth" min={0} max={3} step={0.1} /><SL k="overshoot" label="Overshoot" min={0} max={1} step={0.05} /><SL k="anticipation" label="Anticipation" min={0} max={2} step={0.1} /><SL k="keyStep" label="Key every" min={1} max={4} step={1} />
          <Row label="Interpolation"><Select value={clip.settings.ease} onChange={(v) => setSet({ ease: v as Ease })} options={EASES} /></Row>
          <div className="flex gap-1"><Btn small icon="rot" onClick={() => regen(false)}>Regenerate {dir}</Btn><Btn small onClick={() => regen(true)}>All directions</Btn><Btn small onClick={() => setSet(defaultSettings())}>Defaults</Btn></div>
        </Section>
        <Section title="Four directions">
          <Check checked={true} onChange={() => {}} label="Timing linked (shared FPS/length)" />
          <Row label="Copy from"><Select value={fromDir} onChange={(v) => setFromDir(v as Dir)} options={DIRS.filter((d) => d !== dir)} /></Row>
          <Check checked={mirrorCopy} onChange={setMirrorCopy} label="Mirror (left ↔ right poses)" title="Flips rotations/offsets and swaps Left/Right bone names" />
          <Btn small icon="mirror" onClick={copyTracks}>Copy animation → {dir}</Btn>
          <div className="text-[11px] text-zinc-500">After copying, every direction can still be corrected independently. Compare all four in the strip below the canvas.</div>
        </Section>
        <Section title={`Clip effects (${clip.effects?.length ?? 0})`}>
          <div className="text-[11px] text-zinc-500">Effects play on the exact rig timeline here and in every direction preview. All ready-made/test presets are supported.</div>
          <Select value={effectPreset} onChange={setEffectPreset} options={[...BUILTIN_EFFECTS, ...p.effectPresets].map((e) => [e.id, e.name] as [string, string])} />
          <div className="flex gap-1"><Btn small icon="plus" onClick={addClipEffect}>Add to clip</Btn><Btn small icon="wand" onClick={openClipEffects}>Edit / preview in Effects</Btn></div>
          <div className="space-y-1">{(clip.effects ?? []).map((e) => <div key={e.id} className={`flex items-center gap-1 text-[11px] ${e.enabled ? 'text-zinc-300' : 'text-zinc-600'}`}><Icon n="wand" s={12} /><span className="flex-1 truncate">{e.settings.name}</span><Btn small icon={e.enabled ? 'eye' : 'eyeoff'} title={e.enabled ? 'Disable effect' : 'Enable effect'} onClick={() => modify('Toggle clip effect', () => { e.enabled = !e.enabled; })} /><Btn small danger icon="trash" title="Remove from clip" onClick={() => modify('Remove clip effect', () => { clip.effects = (clip.effects ?? []).filter((x) => x.id !== e.id); })} /></div>)}</div>
          {!!clip.effects?.length && <div className="text-[11px] text-zinc-500">FX rows below are full-clip tracks. Speed and seed animate inside each frame; Bake writes editable effect cels.</div>}
        </Section>
        <Section title="3D bridge (four directions)">
          {bridge.ok ? <div className="text-[11px] text-zinc-500">
            {bridge.bones.length} bones learned from <b className="text-zinc-300">{bridge.refDir}</b> (width/height) and <b className="text-zinc-300">{bridge.depthDir}</b> (depth). Animate one direction, then project it into the others.
          </div> : <div className="text-[11px] text-amber-300/90 space-y-1">{bridge.warnings.map((w) => <p key={w}>• {w}</p>)}</div>}
          <Row label="Use pose of"><Select value={bridgeFrom} onChange={(v) => setBridgeFrom(v as Dir)} options={DIRS.filter((d) => p.character.rigs[d].bones.length)} /></Row>
          <Check checked={showGuide} onChange={setShowGuide} label="Show 3D skeleton guide" title="Dashed cyan = the 3D pose projected into this direction. Pink = a bone this direction does not have." />
          <Row label="Limb lift"><Slider min={0} max={3} step={0.5} value={limbLift} onChange={setLimbLift} /><span className="w-8 text-right tabular-nums">{limbLift}</span></Row>
          <div className="flex flex-wrap gap-1">
            <Btn small icon="cube" disabled={!bridge.ok} onClick={() => solveInto(DIRS.filter((d) => d !== bridgeFrom))}>Solve all directions</Btn>
            <Btn small icon="cube" disabled={!bridge.ok || dir === bridgeFrom} onClick={() => solveInto([dir])}>Solve → {dir}</Btn>
          </div>
          <div className="text-[11px] text-zinc-500">Rotations are the true 3D projection, so a limb swinging towards the camera stays put (it cannot foreshorten with rigid parts); “Limb lift” adds the small translations that read as foreshortening in facing views. Set it to 0 for rotation only. Keys stay editable afterwards.</div>
        </Section>
        <Section title="Render to raster frames">
          <div className="text-[11px] text-zinc-500">Bakes the rig and all enabled clip effects into real pixel frames that you can refine in Pixel Editor. Rotation snap above is applied. Each Bake creates an independent layer stack, preserving earlier Bakes and manual edits.</div>
          <Check checked={bakeAll} onChange={setBakeAll} label="All directions with renderable rigs" />
          <div className="flex gap-1"><Btn icon="film" onClick={bake}>Render {bakeAll ? 'all directions' : dir}</Btn><Btn small onClick={() => ui.set({ ws: 'pixel' })}>Open Pixel Editor</Btn></div>
        </Section>
        <Section title="Assistant (optional)" open={false}>
          <div className="text-[11px] text-zinc-500">Provider: <b className="text-zinc-300">{p.assist.provider}</b>. Core animation never needs it. Configure in Settings.</div>
          {p.assist.provider !== 'none' ? <><textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} className="w-full rounded bg-black/30 border border-white/10 p-1.5 text-[12px]" /><Btn small disabled={busy} onClick={askAI}>{busy ? 'Asking…' : 'Suggest motion settings'}</Btn></> : <Btn small onClick={() => ui.set({ modal: 'settings' })}>Open settings</Btn>}
          <div className="space-y-1">{CAPABILITIES.map((c) => <div key={c.id} className="text-[10px] text-zinc-500"><span className={c.status === 'built-in' ? 'text-emerald-400' : c.status === 'text-llm' ? 'text-amber-300' : 'text-zinc-600'}>● {c.status}</span> {c.label}</div>)}</div>
        </Section>
      </div>
    </div>
  );
}
export const _k = [D2R, solveIK2, Stage, drawData];
