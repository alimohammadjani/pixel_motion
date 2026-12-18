import { useEffect, useRef, useState } from 'react';
import { store, useProject } from '../core/store';
import { uid, type ClipEffect, type EffectKind, type EffectSettings } from '../core/types';
import { BUILTIN_EFFECTS, EFFECT_KINDS, applyEffect, clearEffect, compositeEffectPreview, createClipEffect, createEffectLayer, defaultEffect, freshEffectDraft, normalizeEffect } from '../core/effects';
import { bakeClip, frameAtTime, renderClipFrame } from '../core/anim';
import { confirmDo, deleteLayer, toggleEffectPlay, updateLayer } from '../app/actions';
import { emit, toast, ui, useUI } from '../app/ui';
import Stage, { drawData } from '../ui/Stage';
import { Btn, Icon, Num, Row, Section, Select, Slider, TextIn } from '../ui/kit';
import { DirTabs } from './Rigging';

const ColorDot = ({ color, size }: { color: string; size: number }) => <span aria-hidden="true" className="rounded-sm border border-white/20 shrink-0" style={{ background: color, width: size, height: size }} />;

export default function Effects() {
  const p = useProject(); const s = useUI();
  const raster = p.anims.find((a) => a.id === s.animId) ?? p.anims[0];
  const clip = s.effectClipId ? p.rigClips.find((c) => c.id === s.effectClipId) ?? null : null;
  const length = Math.max(1, clip?.length ?? raster.frames.length), fps = clip?.fps ?? raster.fps;
  const mode: 'loop' | 'once' | 'pingpong' = clip ? clip.loop ? 'loop' : 'once' : raster.mode;
  const frameIdx = Math.max(0, Math.min(length - 1, s.frameIdx)); const frame = clip ? null : raster.frames[frameIdx];
  const targetId = clip ? `clip:${clip.id}` : `anim:${raster.id}`;
  const [draft, setDraft] = useState<EffectSettings>(() => defaultEffect('glow'));
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [selectedClipEffectId, setSelectedClipEffectId] = useState<string | null>(null);
  const [presetId, setPresetId] = useState('builtin:glow');
  const draftSerials = useRef<Partial<Record<EffectKind, number>>>({});
  const selectedLayer = !clip ? p.layers.find((l) => l.id === selectedLayerId && l.kind === 'effect') ?? null : null;
  const selectedClipEffect = clip?.effects?.find((e) => e.id === selectedClipEffectId) ?? null;
  const effectLayers = p.layers.filter((l) => l.kind === 'effect'); const clipEffects = clip?.effects ?? [];
  const patch = (v: Partial<EffectSettings>) => { setDraft((d) => ({ ...d, ...v })); emit('effect:edit'); };
  const clearSelection = () => { setSelectedLayerId(null); setSelectedClipEffectId(null); };

  // Load editable settings only when the selected instance/target changes, not on every playback frame.
  useEffect(() => {
    if (clip) {
      if (!selectedClipEffectId) return; const e = clip.effects?.find((x) => x.id === selectedClipEffectId);
      if (!e) { setSelectedClipEffectId(null); return; } setDraft(normalizeEffect(e.settings, e.settings)); return;
    }
    if (!selectedLayerId) return; const layer = p.layers.find((l) => l.id === selectedLayerId && l.kind === 'effect');
    if (!layer) { setSelectedLayerId(null); return; }
    const e = raster.frames[frameIdx]?.effects?.[layer.id] ?? layer.effect; if (e) setDraft(normalizeEffect(e, e));
  }, [clip?.id, selectedClipEffectId, selectedLayerId, raster.id]);

  // Both target types use their real timing; rig effects receive this same frame index below.
  const durations = clip ? Array.from({ length }, () => Math.round(1000 / fps)) : raster.frames.map((f) => f.duration);
  const durationsKey = durations.join(',');
  useEffect(() => {
    if (!s.effectPlaying) return; let raf = 0; const start = performance.now();
    const base = durations.slice(0, frameIdx).reduce((a, b) => a + b, 0); let last = frameIdx;
    const tick = (now: number) => {
      const r = frameAtTime(durations, base + now - start, mode);
      if (r.index !== last) { last = r.index; ui.set({ frameIdx: r.index }); }
      if (r.finished) { ui.set({ effectPlaying: false }); return; } raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [s.effectPlaying, targetId, mode, durationsKey]);

  const choosePreset = (id: string) => {
    const e = [...BUILTIN_EFFECTS, ...p.effectPresets].find((x) => x.id === id); if (!e) return;
    setPresetId(id); clearSelection(); setDraft(normalizeEffect(e, e)); emit('effect:choose');
  };
  const chooseLayer = (id: string) => {
    if (clip || !frame) return; const layer = p.layers.find((l) => l.id === id && l.kind === 'effect'); if (!layer) return;
    setSelectedLayerId(id); setSelectedClipEffectId(null); setPresetId(''); ui.set({ layerId: id, effectPlaying: false });
    const e = frame.effects?.[id] ?? layer.effect; if (e) setDraft(normalizeEffect(e, e));
  };
  const chooseClipEffect = (id: string) => {
    const e = clip?.effects?.find((x) => x.id === id); if (!clip || !e) return;
    setSelectedClipEffectId(id); setSelectedLayerId(null); setPresetId(''); ui.set({ effectPlaying: false }); setDraft(normalizeEffect(e.settings, e.settings));
  };
  const chooseTarget = (value: string) => {
    clearSelection(); setPresetId('');
    if (value.startsWith('clip:')) ui.set({ effectClipId: value.slice(5), frameIdx: 0, effectPlaying: false, clipPlaying: false });
    else ui.set({ effectClipId: null, animId: value.slice(5), frameIdx: 0, effectPlaying: false, clipPlaying: false });
    emit('effect:target');
  };
  const newDraft = () => {
    const used = [...BUILTIN_EFFECTS, ...p.effectPresets].map((e) => e.name)
      .concat(p.layers.filter((l) => l.kind === 'effect').map((l) => l.name), p.rigClips.flatMap((c) => c.effects ?? []).map((e) => e.settings.name));
    const fresh = freshEffectDraft(draft.kind, used, draftSerials.current[draft.kind]);
    draftSerials.current[draft.kind] = fresh.nextSerial;
    clearSelection(); setPresetId(''); setDraft(fresh.draft); ui.set({ effectPlaying: false });
    emit('effect:new'); toast(`New effect draft “${fresh.draft.name}” created. Tune it, then Apply or Add it to the target.`, 'ok');
  };
  const savePreset = () => {
    const name = draft.name.trim(); if (!name) return toast('Give the preset a name first.', 'error');
    store.commit('Save effect preset'); const existing = p.effectPresets.find((e) => e.id === presetId);
    const saved = normalizeEffect({ ...draft, id: existing?.id ?? `preset:${uid()}`, name }, draft);
    if (existing) Object.assign(existing, saved); else p.effectPresets.push(saved);
    setPresetId(saved.id); setDraft({ ...saved }); store.touch(); emit('effect:preset'); toast(`Preset “${name}” saved in this project.`, 'ok');
  };
  const removePreset = (id = presetId) => {
    const existing = p.effectPresets.find((e) => e.id === id); if (!existing) return;
    if (!confirmDo(`Delete custom preset “${existing.name}”? Clip effects and applied layers are not changed.`)) return;
    store.commit('Delete effect preset'); p.effectPresets = p.effectPresets.filter((e) => e.id !== existing.id); store.touch();
    clearSelection(); setPresetId(''); setDraft(defaultEffect(draft.kind)); emit('effect:preset'); toast('Preset deleted. The current target and applied effects were not changed.', 'ok');
  };

  const applyClip = () => {
    if (!clip) return; store.commit(selectedClipEffect ? 'Update clip effect' : 'Add clip effect');
    if (selectedClipEffect) selectedClipEffect.settings = normalizeEffect({ ...draft, id: selectedClipEffect.settings.id }, draft);
    else { const item = createClipEffect(draft); (clip.effects ??= []).push(item); setSelectedClipEffectId(item.id); setDraft({ ...item.settings }); }
    setPresetId(''); store.touch(); ui.set({ effectClipId: clip.id, effectPlaying: false, clipPlaying: false }); emit('effect:apply');
    toast(`${draft.name} is synchronized with all ${clip.length} rig frames. Bake to create editable pixel layers.`, 'ok');
  };
  const apply = (all: boolean) => {
    if (clip || !frame) return; const indices = all ? raster.frames.map((_, i) => i) : [frameIdx];
    store.commit(all ? 'Apply effect to animation' : 'Apply effect to frame');
    try {
      let layer = selectedLayer;
      if (!layer) { layer = createEffectLayer(p, draft); setSelectedLayerId(layer.id); setPresetId(''); }
      layer.name = draft.name.trim() || 'Effect'; applyEffect(p, raster, layer, draft, indices);
      store.touch(); ui.set({ layerId: layer.id, effectPlaying: false }); emit('effect:apply');
      toast(`${draft.name} applied to ${all ? `all ${indices.length} frames` : `frame ${frameIdx + 1}`} as an editable pixel layer.`, 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  const updateApplied = () => {
    if (clip) { if (!selectedClipEffect) return toast('Select a clip effect first.', 'error'); applyClip(); return; }
    if (!selectedLayer) return toast('Select an applied effect layer first.', 'error');
    const indices = raster.frames.map((f, i) => f.effects?.[selectedLayer.id] ? i : -1).filter((i) => i >= 0);
    if (!indices.length) return toast('This layer has no applied cels in the current animation. Use Apply first.', 'info');
    store.commit('Update effect cels'); selectedLayer.name = draft.name.trim() || 'Effect'; applyEffect(p, raster, selectedLayer, draft, indices); store.touch(); emit('effect:update');
    toast(`Updated ${indices.length} editable effect cel(s).`, 'ok');
  };
  const removeClipEffect = (id: string) => {
    if (!clip) return; store.commit('Remove clip effect'); clip.effects = (clip.effects ?? []).filter((e) => e.id !== id);
    if (selectedClipEffectId === id) setSelectedClipEffectId(null); store.touch(); emit('effect:clear');
  };
  const clear = (all: boolean) => {
    if (clip) { if (!selectedClipEffect) return toast('Select a clip effect first.', 'error'); removeClipEffect(selectedClipEffect.id); return; }
    if (!selectedLayer) return toast('Select an applied effect layer first.', 'error');
    store.commit('Clear effect cels'); clearEffect(p, raster, selectedLayer.id, all ? raster.frames.map((_, i) => i) : [frameIdx]); store.touch(); emit('effect:clear');
  };
  const removeLayer = () => {
    if (clip || !selectedLayer) return; const id = selectedLayer.id; deleteLayer(id); setSelectedLayerId(null); setPresetId(''); emit('effect:clear');
  };
  const toggleClipEffect = (id: string) => {
    const e = clip?.effects?.find((x) => x.id === id); if (!e) return;
    store.commit('Toggle clip effect'); e.enabled = !e.enabled; store.touch();
  };
  const setKind = (kind: EffectKind) => { const d = defaultEffect(kind); setDraft({ ...d, id: draft.id, name: draft.name }); setPresetId(''); emit('effect:edit'); };
  const goFrame = (i: number) => {
    const next = Math.max(0, Math.min(length - 1, i)); ui.set({ frameIdx: next, effectPlaying: false });
    if (!clip && selectedLayer) { const e = raster.frames[next].effects?.[selectedLayer.id] ?? selectedLayer.effect; if (e) setDraft(normalizeEffect(e, e)); }
  };
  const bakeCurrentClip = () => {
    if (!clip) return; const rig = p.character.rigs[s.dir], view = p.character.views[s.dir];
    const imageMode = rig.source === 'image' || (!rig.source && !!rig.imageBinding && !rig.parts.length);
    const renderable = !!rig.bones.length && (imageMode ? !!rig.imageBinding && (!!rig.imageBinding.pixels || !!view.img) : rig.parts.length > 0);
    if (!renderable) return toast(`No renderable rig for ${s.dir}. Create an image or part rig first.`, 'error');
    store.commit('Bake clip with effects');
    try {
      const a = bakeClip(p, clip, s.dir); p.anims.push(a); store.touch(); emit('bake');
      const fxLayer = [...p.layers].reverse().find((l) => l.rigEffect?.animId === a.id);
      const rigLayer = p.layers.find((l) => l.rigRender?.animId === a.id);
      ui.set({ ws: 'pixel', animId: a.id, layerId: fxLayer?.id ?? rigLayer?.id ?? p.layers[0].id, frameIdx: 0, effectClipId: null, effectPlaying: false, clipPlaying: false, playing: false });
      toast(`Baked ${clip.length} frames with ${clip.effects?.filter((e) => e.enabled !== false).length ?? 0} synchronized effect(s).`, 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  const clipPreviewEffects = (): ClipEffect[] => {
    if (!clip) return []; const stack: ClipEffect[] = (clip.effects ?? []).map((e) => e.id === selectedClipEffect?.id ? { ...e, settings: { ...draft } } : e);
    if (!selectedClipEffect) stack.push({ id: '__effect_draft__', enabled: true, settings: draft }); return stack;
  };
  const rig = p.character.rigs[s.dir];
  const stageW = p.w, stageH = p.h;
  const SL = ({ k, label, min, max, step }: { k: 'intensity' | 'speed' | 'density' | 'size'; label: string; min: number; max: number; step: number }) => <Row label={label}><Slider value={draft[k]} min={min} max={max} step={step} onChange={(v) => patch({ [k]: v })} /><span className="w-9 text-right tabular-nums text-zinc-300">{draft[k].toFixed(k === 'size' ? 0 : 2)}</span></Row>;

  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-60 shrink-0 border-r border-white/10 bg-[#1a1b20] overflow-y-auto">
        <Section title="Ready-made / test effects" right={<Btn small icon="plus" title="New draft" aria-label="New draft" onClick={newDraft} />}>
          <div className="space-y-1">{BUILTIN_EFFECTS.map((e) => <button key={e.id} onClick={() => choosePreset(e.id)} className={`w-full flex items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] ${presetId === e.id ? 'bg-cyan-500/20 text-cyan-100' : 'hover:bg-white/5 text-zinc-300'}`}><ColorDot color={e.color} size={14} /><span className="flex-1">{e.name}</span><Icon n="wand" s={12} /></button>)}</div>
          <div className="text-[11px] text-zinc-500">Every built-in and test preset works on both rig clips and raster animations.</div>
        </Section>
        <Section title={`Custom presets (${p.effectPresets.length})`} right={<Btn small icon="save" title="Save current draft as a project preset" onClick={savePreset} />}>
          {p.effectPresets.map((e) => <div key={e.id} className={`flex items-center rounded ${presetId === e.id ? 'bg-cyan-500/15' : ''}`}><button onClick={() => choosePreset(e.id)} className="flex-1 flex items-center gap-2 px-2 py-1 text-left text-[12px] hover:bg-white/5"><ColorDot color={e.color} size={12} /><span className="flex-1 truncate">{e.name}</span></button><button title="Delete preset" onClick={() => removePreset(e.id)} className="px-1.5 text-zinc-600 hover:text-red-300"><Icon n="trash" s={12} /></button></div>)}
          {!p.effectPresets.length && <div className="text-[11px] text-zinc-500">No custom presets yet. Tune a draft and press Save preset.</div>}
          <Btn small icon="save" onClick={savePreset}>Save preset</Btn>
          {p.effectPresets.some((e) => e.id === presetId) && <Btn small danger icon="trash" onClick={() => removePreset()}>Delete selected preset</Btn>}
        </Section>
        {clip ? <Section title={`Rig clip effects (${clipEffects.length})`}>
          {clipEffects.map((e) => <div key={e.id} onClick={() => chooseClipEffect(e.id)} className={`flex items-center gap-1 rounded px-1.5 py-1 cursor-pointer text-[12px] ${selectedClipEffectId === e.id ? 'bg-cyan-500/20 text-cyan-100' : 'hover:bg-white/5 text-zinc-300'} ${!e.enabled ? 'opacity-45' : ''}`}>
            <Icon n="wand" s={13} /><span className="flex-1 truncate">{e.settings.name}</span><span className="text-[9px] text-zinc-500">FX</span>
            <button title={e.enabled ? 'Disable on clip' : 'Enable on clip'} onClick={(ev) => { ev.stopPropagation(); toggleClipEffect(e.id); }}><Icon n={e.enabled ? 'eye' : 'eyeoff'} s={12} /></button>
            <button title="Remove from clip" onClick={(ev) => { ev.stopPropagation(); removeClipEffect(e.id); }} className="text-zinc-600 hover:text-red-300"><Icon n="trash" s={12} /></button>
          </div>)}
          {!clipEffects.length && <div className="text-[11px] text-zinc-500">No effects on this rig clip. Choose any ready-made/test effect and choose “Add effect to rig clip”.</div>}
          {selectedClipEffect && <div className="flex flex-wrap gap-1 pt-1"><Btn small onClick={applyClip}>Update clip effect</Btn><Btn small danger icon="trash" onClick={() => removeClipEffect(selectedClipEffect.id)}>Remove</Btn></div>}
          <Btn small icon="film" onClick={() => ui.set({ ws: 'animation', clipId: clip.id, clipT: frameIdx, effectPlaying: false, clipPlaying: false })}>Open Animation Studio</Btn>
        </Section> : <Section title={`Applied pixel layers (${effectLayers.length})`}>
          {effectLayers.map((l) => <div key={l.id} onClick={() => chooseLayer(l.id)} className={`flex items-center gap-1 rounded px-1.5 py-1 cursor-pointer text-[12px] ${selectedLayerId === l.id ? 'bg-cyan-500/20 text-cyan-100' : 'hover:bg-white/5 text-zinc-300'}`}>
            <Icon n="layers" s={13} /><span className="flex-1 truncate">{l.name}</span>{frame?.effects?.[l.id] && <span title="Applied on this frame" className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
            <button title={l.visible ? 'Hide layer' : 'Show layer'} onClick={(e) => { e.stopPropagation(); updateLayer(l.id, { visible: !l.visible }); }} className={l.visible ? 'text-zinc-400' : 'text-zinc-600'}><Icon n={l.visible ? 'eye' : 'eyeoff'} s={12} /></button>
          </div>)}
          {!effectLayers.length && <div className="text-[11px] text-zinc-500">Applied effects appear here and in Pixel Editor → Layers. Their settings and pixels remain editable.</div>}
          {selectedLayer && <div className="flex flex-wrap gap-1 pt-1"><Btn small onClick={updateApplied}>Update applied</Btn><Btn small danger icon="trash" onClick={removeLayer}>Delete layer</Btn></div>}
        </Section>}
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-white/10 bg-[#17181c] text-[12px]">
          <span className="text-zinc-500">Target</span><Select w="w-64" value={targetId} onChange={chooseTarget} options={[...p.rigClips.map((c) => [`clip:${c.id}`, `Rig clip · ${c.name} · ${c.length}f`] as [string, string]), ...p.anims.map((a) => [`anim:${a.id}`, `Raster · ${a.name} · ${a.frames.length}f`] as [string, string])]} />
          {clip && <DirTabs dir={s.dir} onChange={(d) => ui.set({ dir: d, frameIdx: 0, effectPlaying: false })} />}
          <Btn small icon="left" title="Previous frame" onClick={() => goFrame(frameIdx - 1)} /><Btn small icon={s.effectPlaying ? 'pause' : 'play'} title={s.effectPlaying ? 'Pause effect preview' : 'Play effect preview'} aria-label={s.effectPlaying ? 'Pause effect preview' : 'Play effect preview'} active={s.effectPlaying} onClick={toggleEffectPlay} /><Btn small icon="right" title="Next frame" onClick={() => goFrame(frameIdx + 1)} />
          <span className="tabular-nums text-zinc-400">Frame {frameIdx + 1}/{length} · {fps} FPS</span>
          <span className="ml-auto text-cyan-300/80 text-[11px]">● {clip ? 'Rig + effects · synchronized' : 'Live draft preview'}</span>
        </div>
        {clip && !rig.bones.length && <div className="px-3 py-1 text-[11px] text-amber-300 bg-amber-500/10">No rig for {s.dir}; showing effects only. Select another direction or create a rig.</div>}
        <Stage w={stageW} h={stageH} fitKey={`effects-${targetId}-${s.dir}-${stageW}x${stageH}`} deps={[draft, frameIdx, targetId, selectedLayerId, selectedClipEffectId, s.dir, store.version]} bg={s.bg} grid={s.grid} draw={(ctx) => {
          if (clip) {
            const { data } = renderClipFrame(p, clip, s.dir, frameIdx, { w: stageW, h: stageH, effects: clipPreviewEffects() }); drawData(ctx, data, stageW, stageH);
          } else {
            const data = compositeEffectPreview(p, frame ?? raster.frames[0], selectedLayer?.id ?? null, draft, frameIdx / Math.max(1, fps)); drawData(ctx, data, p.w, p.h);
          }
        }} />
        <div className="shrink-0 border-t border-white/10 bg-[#17181c] p-2 space-y-2">
          <div className="flex gap-1 overflow-x-auto pb-1">{Array.from({ length }, (_, i) => <button key={clip ? `clip-${i}` : raster.frames[i]?.id ?? i} onClick={() => goFrame(i)} className={`shrink-0 w-8 h-7 rounded border text-[10px] tabular-nums ${i === frameIdx ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100' : 'border-white/10 text-zinc-500 hover:bg-white/5'}`}>{i + 1}</button>)}</div>
          {clip ? <div className="flex flex-wrap items-center gap-1.5"><Btn icon="plus" onClick={applyClip}>{selectedClipEffect ? 'Update clip effect' : 'Add effect to rig clip'}</Btn>{selectedClipEffect && <Btn small danger onClick={() => clear(true)}>Remove from clip</Btn>}<Btn icon="film" onClick={bakeCurrentClip}>Bake {s.dir} with effects</Btn><Btn small className="ml-auto" onClick={() => ui.set({ ws: 'animation', clipId: clip.id, clipT: frameIdx, effectPlaying: false, clipPlaying: false })}>Open Animation Studio</Btn></div> : <div className="flex flex-wrap items-center gap-1.5"><Btn icon="plus" onClick={() => apply(false)}>Apply to frame {frameIdx + 1}</Btn><Btn icon="film" onClick={() => apply(true)}>Apply to whole animation</Btn>{selectedLayer && <><Btn small onClick={updateApplied}>Update applied cels</Btn><Btn small onClick={() => clear(false)}>Clear frame</Btn><Btn small onClick={() => clear(true)}>Clear animation</Btn></>}<Btn small className="ml-auto" onClick={() => ui.set({ ws: 'pixel', effectPlaying: false, playing: false })}>Open Pixel Editor</Btn></div>}
          <div className="text-[11px] text-zinc-500">{clip ? 'The draft is composited on the exact project-canvas rig frame. Add/Update stores it on the clip; each Bake creates a new independent editable RGBA stack for export, preserving earlier Bakes and manual edits.' : 'The draft is live but not exported until applied. Applied effects are ordinary RGBA cels with editable settings, so sprite sheets and PNG exports include them.'}</div>
        </div>
      </div>

      <div className="w-72 shrink-0 border-l border-white/10 bg-[#1a1b20] overflow-y-auto">
        <Section title="Effect settings">
          <Row label="Name"><TextIn value={draft.name} onChange={(v) => patch({ name: v })} /></Row>
          <Row label="Type"><Select value={draft.kind} onChange={(v) => setKind(v as EffectKind)} options={EFFECT_KINDS.map((k) => [k.id, k.name] as [string, string])} /></Row>
          <div className="text-[11px] text-zinc-500 min-h-8">{EFFECT_KINDS.find((k) => k.id === draft.kind)?.description}</div>
          <Row label="Color"><input type="color" className="w-9 h-7 bg-transparent" value={draft.color} onChange={(e) => patch({ color: e.target.value })} /><span className="text-zinc-400 tabular-nums">{draft.color}</span></Row>
          <Row label="Secondary"><input type="color" className="w-9 h-7 bg-transparent" value={draft.secondary} onChange={(e) => patch({ secondary: e.target.value })} /><span className="text-zinc-400 tabular-nums">{draft.secondary}</span></Row>
          <SL k="intensity" label="Intensity" min={0} max={1} step={0.05} /><SL k="speed" label="Speed" min={0} max={5} step={0.05} /><SL k="density" label="Density" min={0} max={1} step={0.05} /><SL k="size" label="Size" min={1} max={32} step={1} />
          <Row label="Seed"><Num w="w-24" min={0} max={999999} value={draft.seed} onChange={(v) => patch({ seed: Math.round(v) })} /><Btn small icon="rot" title="Random seed" onClick={() => patch({ seed: Math.floor(Math.random() * 999999) })} /></Row>
        </Section>
        <Section title="Preset & target actions">
          <div className="flex flex-wrap gap-1"><Btn small icon="save" onClick={savePreset}>Save preset</Btn><Btn small icon="plus" onClick={newDraft}>New draft</Btn></div>
          <div className="text-[11px] text-zinc-500">{clip ? selectedClipEffect ? `Editing “${selectedClipEffect.settings.name}” on ${clip.name}. Change settings and choose Update clip effect; playback and Bake use the same timeline.` : `New draft for ${clip.name}. Add it to synchronize every built-in/test effect with the rig, then Bake with effects.` : selectedLayer ? `Editing “${selectedLayer.name}”. Change settings, then Update applied cels or Apply to another frame/animation.` : 'This is a new raster draft. Apply it to create a pixel layer, or choose a Rig clip target above to animate it with a skeleton.'}</div>
        </Section>
        <Section title="Workflow" open={false}>
          <div className="text-[11px] text-zinc-500 space-y-1"><div>1. Choose a Rig clip or Raster animation target.</div><div>2. Choose any ready-made/test effect and tune it while playing.</div><div>3. For rig clips, Add/Update then Bake with effects; for raster, Apply to a frame or animation.</div><div>4. Save the project to keep clip effects, presets, editable cels, and image bindings.</div></div>
        </Section>
      </div>
    </div>
  );
}
