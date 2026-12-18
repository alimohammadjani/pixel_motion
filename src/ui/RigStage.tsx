import { useRef } from 'react';
import type { Bone, Img, PoseVal, Rig } from '../core/types';
import { D2R, IDM, MAX_DEPTH_SHARE, angleOf, apM, boneTip, depthOfScale, depthScale, invM, newPose, renderRig, solveIK2, worldMats, type M } from '../core/rig';
import Stage, { drawData, type PtrEvt } from './Stage';
import { toast } from '../app/ui';

interface Props {
  rig: Rig; w: number; h: number; pose: Record<string, PoseVal>; opacity?: Record<string, number>; mode: 'edit' | 'pose'; tool: 'select' | 'create' | 'ik' | 'depth';
  selBone: string | null; onSelect: (id: string | null) => void; onBegin: (label: string) => void; onPose: (pose: Record<string, PoseVal>, changed: string[]) => void; onRestChange: () => void;
  onCreate: (jx: number, jy: number, tx: number, ty: number, parent: string | null) => void; ghost?: Img | null; showGhost?: boolean; snap?: number; bend?: 1 | -1; fitKey: string; showParts?: boolean; extraDeps?: unknown[]; bg?: 'checker' | 'dark' | 'light' | 'green';
  /** Source-to-canvas placement for artwork, overlays, and pointer hit-testing. */
  ox?: number; oy?: number;
  /** Optional shared clip renderer; when present it replaces the default rig render on the same canvas. */
  renderFrame?: () => Img;
  /** Extra overlay in image coordinates (e.g. the 3D skeleton guide). */
  guide?: ((ctx: CanvasRenderingContext2D, zoom: number) => void) | null;
}
type Hit = { id: string; part: 'tip' | 'joint' | 'body' } | null;
const norm = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));

export default function RigStage(props: Props) {
  const P = useRef(props); P.current = props; const { w, h, mode, tool } = props;
  const drag = useRef<{ id: string; part: 'tip' | 'joint' | 'body' | 'create' | 'depth'; start?: [number, number]; parent?: string | null; cur?: [number, number]; shift: boolean; depth0?: number } | null>(null); const redraw = useRef<(() => void) | null>(null);
  const mats = (pr: Props) => worldMats(pr.rig.bones, pr.mode === 'pose' ? pr.pose : undefined);
  const hit = (x: number, y: number): Hit => {
    const pr = P.current; const W = mats(pr); const R = 2.4; let best: Hit = null; let bd = 1e9;
    const order = [...pr.rig.bones].sort((a) => (a.id === pr.selBone ? -1 : 1));
    for (const b of order) {
      if (b.hidden) continue; const J = apM(W[b.id], 0, 0), T = boneTip(W[b.id], b); const dt = Math.hypot(x - T[0], y - T[1]), dj = Math.hypot(x - J[0], y - J[1]);
      if (dt < R && dt < bd) { bd = dt; best = { id: b.id, part: 'tip' }; } if (dj < R && dj < bd) { bd = dj; best = { id: b.id, part: 'joint' }; }
      const vx = T[0] - J[0], vy = T[1] - J[1]; const l2 = vx * vx + vy * vy || 1; const t = Math.max(0, Math.min(1, ((x - J[0]) * vx + (y - J[1]) * vy) / l2)); const ds = Math.hypot(x - (J[0] + vx * t), y - (J[1] + vy * t));
      if (ds < R * 0.6 && ds + 1 < bd) { bd = ds + 1; best = { id: b.id, part: 'body' }; }
    }
    return best;
  };
  const onPointer = (evt: PtrEvt) => {
    const pr = P.current;
    const e: PtrEvt = { ...evt, x: evt.x - (pr.ox ?? 0), y: evt.y - (pr.oy ?? 0), ix: evt.ix - (pr.ox ?? 0), iy: evt.iy - (pr.oy ?? 0) };
    const bones = pr.rig.bones; const byId = (id: string) => bones.find((b) => b.id === id)!;
    if (e.type === 'down' && e.button === 0) {
      const ht = hit(e.x, e.y);
      if (pr.tool === 'create' && pr.mode === 'edit') {
        const W = worldMats(bones); const sb = pr.selBone ? byId(pr.selBone) : null; let parent: string | null = null; let start: [number, number] = [e.x, e.y];
        if (ht && ht.part !== 'body') { const b = byId(ht.id); const T = boneTip(W[b.id], b); if (ht.part === 'tip') { parent = b.id; start = T; } } else if (sb && Math.hypot(e.x - boneTip(W[sb.id], sb)[0], e.y - boneTip(W[sb.id], sb)[1]) < 3) { parent = sb.id; start = boneTip(W[sb.id], sb); }
        drag.current = { id: '', part: 'create', start, parent, cur: [e.x, e.y], shift: e.shift }; return;
      }
      if (pr.tool === 'depth' && pr.mode === 'pose') {
        // Step works on the bone under the pointer, or on the selected bone when the drag starts off a bone.
        const id = ht?.id ?? pr.selBone; const b = id ? bones.find((x) => x.id === id) : undefined;
        if (!b) { pr.onSelect(null); return; }
        pr.onSelect(b.id);
        if (b.locked) { toast(`"${b.name}" is locked.`, 'error'); return; }
        pr.onBegin('Step depth');
        drag.current = { id: b.id, part: 'depth', start: [e.x, e.y], depth0: depthOfScale(b.len, (pr.pose[b.id] ?? newPose()).sx), shift: e.shift };
        redraw.current?.(); return;
      }
      if (!ht) { pr.onSelect(null); return; } pr.onSelect(ht.id); const b = byId(ht.id);
      if (ht.part === 'body') return; if (b.locked) { toast(`"${b.name}" is locked.`, 'error'); return; }
      pr.onBegin(pr.mode === 'edit' ? 'Edit bone' : 'Pose'); drag.current = { id: ht.id, part: ht.part, shift: e.shift }; return;
    }
    if (e.type === 'move' && drag.current) {
      const d = drag.current; if (d.part === 'create') { d.cur = [e.x, e.y]; redraw.current?.(); return; }
      if (d.part === 'depth') {
        const b = byId(d.id); const cur = pr.pose[b.id] ?? newPose();
        const base = d.depth0 ?? 0; const up = (d.start ? d.start[1] : e.y) - e.y;
        const nd = Math.max(0, Math.min(Math.abs(b.len) * MAX_DEPTH_SHARE, base + up));
        pr.onPose({ ...pr.pose, [b.id]: { ...cur, sx: depthScale(b.len, nd) } }, [b.id]); return;
      }
      const b = byId(d.id); const W = mats(pr); const par = b.parent ? W[b.parent] : IDM; const J = apM(W[b.id], 0, 0);
      if (pr.mode === 'edit') {
        const W0 = worldMats(bones); const pm = b.parent ? W0[b.parent] : IDM;
        if (d.part === 'joint') { const l = apM(invM(pm), e.x, e.y); b.x = l[0]; b.y = l[1]; }
        else { const J0 = apM(W0[b.id], 0, 0); b.rot = norm(Math.atan2(e.y - J0[1], e.x - J0[0]) - angleOf(pm)); b.len = Math.max(1, Math.hypot(e.x - J0[0], e.y - J0[1])); }
        pr.onRestChange(); return;
      }
      const pose = { ...pr.pose }; const pv: PoseVal = { ...(pose[b.id] ?? newPose()) }; pose[b.id] = pv; let changed = [b.id];
      if (d.part === 'joint' || d.shift) { const l = apM(invM(par), e.x, e.y); const p0 = d.shift && d.part === 'tip' ? 0 : 0; void p0; pv.dx = l[0] - b.x; pv.dy = l[1] - b.y; }
      else if (pr.tool === 'ik' && b.parent) { const cp = Object.fromEntries(Object.entries(pose).map(([k, v]) => [k, { ...v }])); if (!solveIK2(bones, cp, b.parent, b.id, e.x, e.y, pr.bend ?? 1)) { toast('IK needs an unlocked parent bone.', 'error'); return; } pr.onPose(cp, [b.parent, b.id]); return; }
      else { pv.rot = norm(Math.atan2(e.y - J[1], e.x - J[0]) - angleOf(par) - b.rot); }
      pr.onPose(pose, changed); return;
    }
    if (e.type === 'up' && drag.current) {
      const d = drag.current; drag.current = null;
      if (d.part === 'create' && d.start) { const L = Math.hypot(e.x - d.start[0], e.y - d.start[1]); if (L >= 1) pr.onCreate(d.start[0], d.start[1], e.x, e.y, d.parent ?? null); else toast('Drag to define the bone direction and length.', 'info'); }
    }
  };
  const draw = (ctx: CanvasRenderingContext2D) => {
    const pr = P.current; const imageMode = pr.rig.source === 'image' || (!pr.rig.source && !!pr.rig.imageBinding && !pr.rig.parts.length);
    if (pr.ghost && pr.showGhost && !imageMode) drawData(ctx, pr.ghost.data, pr.ghost.w, pr.ghost.h, pr.ox ?? 0, pr.oy ?? 0, 0.3);
    if (pr.renderFrame) { const out = pr.renderFrame(); drawData(ctx, out.data, out.w, out.h); return; }
    const pose = pr.mode === 'pose' ? pr.pose : {};
    const rendered = renderRig(pr.rig, pose, pr.w, pr.h, { ox: pr.ox, oy: pr.oy, snap: pr.snap, opacity: pr.opacity, image: pr.ghost });
    drawData(ctx, rendered, pr.w, pr.h);
  };
  const overlay = (ctx: CanvasRenderingContext2D, zoom: number) => {
    const pr = P.current; ctx.save(); ctx.translate(pr.ox ?? 0, pr.oy ?? 0);
    const W: Record<string, M> = mats(pr); ctx.lineWidth = 1.3 / zoom; ctx.font = `${10 / zoom}px sans-serif`;
    if (pr.showParts) for (const pt of pr.rig.parts) { const bone = pt.bone ? W[pt.bone] : null; void bone; }
    for (const b of pr.rig.bones) {
      if (b.hidden) continue; const J = apM(W[b.id], 0, 0), T = boneTip(W[b.id], b); const sel = b.id === pr.selBone; const ang = Math.atan2(T[1] - J[1], T[0] - J[0]); const L = Math.hypot(T[0] - J[0], T[1] - J[1]); const wd = Math.min(1.6, L * 0.18);
      ctx.fillStyle = sel ? 'rgba(34,211,238,0.35)' : b.locked ? 'rgba(251,146,60,0.28)' : 'rgba(255,255,255,0.16)'; ctx.strokeStyle = sel ? '#22d3ee' : b.locked ? '#fb923c' : 'rgba(255,255,255,0.75)';
      const nx = -Math.sin(ang) * wd, ny = Math.cos(ang) * wd; const mx = J[0] + (T[0] - J[0]) * 0.2, my = J[1] + (T[1] - J[1]) * 0.2;
      ctx.beginPath(); ctx.moveTo(J[0], J[1]); ctx.lineTo(mx + nx, my + ny); ctx.lineTo(T[0], T[1]); ctx.lineTo(mx - nx, my - ny); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(J[0], J[1], 0.9, 0, 7); ctx.fillStyle = sel ? '#22d3ee' : '#fff'; ctx.fill(); ctx.beginPath(); ctx.arc(T[0], T[1], 0.6, 0, 7); ctx.fillStyle = '#ffd34d'; ctx.fill();
      if (sel) { ctx.fillStyle = '#fff'; ctx.fillText(b.name, J[0] + 1.5, J[1] - 1.5); }
    }
    for (const pt of pr.rig.parts) { const W0 = worldMats(pr.rig.bones); const M0 = pt.bone && W[pt.bone] && W0[pt.bone] ? mixM(W[pt.bone], invM(W0[pt.bone])) : IDM; const [x, y] = apM(M0, pt.pivot.x, pt.pivot.y); ctx.strokeStyle = 'rgba(255,211,77,0.8)'; ctx.beginPath(); ctx.moveTo(x - 1.2, y); ctx.lineTo(x + 1.2, y); ctx.moveTo(x, y - 1.2); ctx.lineTo(x, y + 1.2); ctx.stroke(); }
    if (pr.guide) { ctx.save(); pr.guide(ctx, zoom); ctx.restore(); }
    const dd = drag.current;
    if (dd?.part === 'depth') {
      const b = pr.rig.bones.find((x) => x.id === dd.id);
      if (b) {
        const k = (pr.pose[b.id] ?? newPose()).sx, dep = depthOfScale(b.len, k);
        const J = apM(mats(pr)[b.id] ?? IDM, 0, 0);
        ctx.font = '4px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#67e8f9';
        ctx.fillText(`${dep.toFixed(1)}px in`, J[0], J[1] - 3.5);
        ctx.fillStyle = '#e2e8f0'; ctx.fillText(`${Math.round(k * 100)}% long`, J[0], J[1] - 8.5); ctx.textAlign = 'start';
      }
    }
    const d = drag.current; if (d?.part === 'create' && d.start && d.cur) { ctx.strokeStyle = '#22d3ee'; ctx.setLineDash([2 / zoom, 2 / zoom]); ctx.beginPath(); ctx.moveTo(d.start[0], d.start[1]); ctx.lineTo(d.cur[0], d.cur[1]); ctx.stroke(); ctx.setLineDash([]); }
    ctx.restore();
  };
  void D2R;
  return <Stage w={w} h={h} draw={draw} overlay={overlay} deps={props.extraDeps ?? []} onPointer={onPointer} bg={props.bg ?? 'checker'} grid cursor={tool === 'create' && mode === 'edit' ? 'crosshair' : 'pointer'} fitKey={props.fitKey} redrawRef={redraw} />;
}
const mixM = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export type { Bone };
