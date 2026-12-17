// Pixel consistency checks: report issues, never modify artwork.
import type { Anim, Project } from './types';
import { compositeFrame, countColors, hexToRgba, opaqueBBox } from './pixels';

export type CheckKind = 'palette' | 'unexpected-color' | 'transparency' | 'antialias' | 'outline' | 'alignment' | 'dimension';
export interface Issue { kind: CheckKind; frame: number; message: string; pixels: [number, number][] }
export const CHECK_LABEL: Record<CheckKind, string> = { palette: 'Palette deviation', 'unexpected-color': 'Unexpected color', transparency: 'Unexpected transparency', antialias: 'Possible antialiasing', outline: 'Inconsistent outline', alignment: 'Pixel alignment', dimension: 'Frame dimensions' };

export function runChecks(p: Project, anim: Anim, enabled: Set<CheckKind> = new Set(['palette', 'unexpected-color', 'transparency', 'antialias', 'outline', 'alignment', 'dimension'])): Issue[] {
  const issues: Issue[] = []; const w = p.w, h = p.h; const pal = new Set(p.palette.colors.map((c) => c.toLowerCase()));
  const imgs = anim.frames.map((f) => compositeFrame(p, f, { includeBackground: false })); const colorSets = imgs.map((d) => new Set([...countColors(d).keys()].map((k) => k.slice(0, 7))));
  const hexAt = (d: Uint8ClampedArray, i: number) => '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  // dominant outline colour = most common colour among edge pixels over the whole animation
  const edge = new Map<string, number>(); const edgePix = (d: Uint8ClampedArray, cb: (x: number, y: number, i: number) => void) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (!d[i + 3]) continue; const n = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].some(([nx, ny]) => nx < 0 || ny < 0 || nx >= w || ny >= h || !d[(ny * w + nx) * 4 + 3]); if (n) cb(x, y, i); }
  };
  imgs.forEach((d) => edgePix(d, (_x, _y, i) => { const k = hexAt(d, i); edge.set(k, (edge.get(k) || 0) + 1); }));
  const outlineHex = [...edge.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const b0 = imgs[0] && opaqueBBox(imgs[0], w, h);
  imgs.forEach((d, fi) => {
    const bad: Record<CheckKind, [number, number][]> = { palette: [], 'unexpected-color': [], transparency: [], antialias: [], outline: [], alignment: [], dimension: [] };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; if (!d[i + 3]) continue; const hx = hexAt(d, i);
      if (d[i + 3] < 255) bad.transparency.push([x, y]);
      if (pal.size && !pal.has(hx)) bad.palette.push([x, y]);
      if (anim.frames.length > 1 && !colorSets.some((s, j) => j !== fi && s.has(hx))) bad['unexpected-color'].push([x, y]);
      for (const [a, b] of [[[x - 1, y], [x + 1, y]], [[x, y - 1], [x, y + 1]]]) {
        if (a[0] < 0 || b[0] >= w || a[1] < 0 || b[1] >= h) continue; const ia = (a[1] * w + a[0]) * 4, ib = (b[1] * w + b[0]) * 4;
        if (d[ia + 3] === 255 && d[ib + 3] === 255 && !(d[ia] === d[ib] && d[ia + 1] === d[ib + 1] && d[ia + 2] === d[ib + 2]) && [0, 1, 2].every((c) => Math.abs((d[ia + c] + d[ib + c]) / 2 - d[i + c]) <= 1) && d[i + 3] === 255) { bad.antialias.push([x, y]); break; }
      }
    }
    if (outlineHex) edgePix(d, (x, y, i) => { if (hexAt(d, i) !== outlineHex) bad.outline.push([x, y]); });
    const bb = opaqueBBox(d, w, h);
    if (b0 && bb) {
      const dBottom = bb.y + bb.h - (b0.y + b0.h), dCenter = bb.x + bb.w / 2 - (b0.x + b0.w / 2);
      if (Math.abs(dBottom) >= 1 || Math.abs(dCenter) >= 2) issues.push({ kind: 'alignment', frame: fi, message: `Feet/center drift vs frame 1: ${dBottom >= 0 ? '+' : ''}${dBottom}px vertical, ${dCenter >= 0 ? '+' : ''}${dCenter}px horizontal.`, pixels: [] });
      if (b0.h > 0 && Math.abs(bb.h - b0.h) / b0.h > 0.15) issues.push({ kind: 'dimension', frame: fi, message: `Silhouette height ${bb.h}px differs from frame 1 (${b0.h}px) by more than 15%.`, pixels: [] });
    }
    const msg: Record<string, string> = { palette: 'pixels use colours outside the palette', 'unexpected-color': 'pixels use a colour found in no other frame', transparency: 'semi-transparent pixels', antialias: 'pixels look like blended (antialiased) colours', outline: `edge pixels differ from the dominant outline colour ${outlineHex ?? ''}` };
    for (const k of Object.keys(msg) as CheckKind[]) if (bad[k].length) issues.push({ kind: k, frame: fi, message: `${bad[k].length} ${msg[k]}.`, pixels: bad[k] });
  });
  return issues.filter((i) => enabled.has(i.kind));
}
export const issueColor = (k: CheckKind) => ({ palette: '#ff3b6b', 'unexpected-color': '#ffb020', transparency: '#20c0ff', antialias: '#c060ff', outline: '#ff7a30', alignment: '#ffffff', dimension: '#ffffff' }[k]);
export const _hex = hexToRgba;
