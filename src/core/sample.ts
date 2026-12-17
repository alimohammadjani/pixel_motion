// Procedurally drawn sample characters (4 directions) and ready-made sample projects.
import { DIRS, type Dir, type Img, type Project, type View } from './types';
import { blit, ellipsePts, flipH, hexToRgba, newImg, opaqueBBox, outline, rgbaToHex, setPx, applyPoints, defaultPaint, countColors } from './pixels';
import { autoSegment, colorRegion, extractPart } from './segment';
import { autoRig, mirrorRig } from './rig';
import { makeFrame, newProject } from './store';
import { newRigClip } from './anim';
import { uid } from './types';

export interface CharPal { outline: string; skin: string; skinS: string; hair: string; hairH: string; tunic: string; tunicS: string; belt: string; pants: string; pantsS: string; boots: string; eye: string }
export const KNIGHT: CharPal = { outline: '#1b1b2f', skin: '#f1c59b', skinS: '#d49e76', hair: '#6b3b2a', hairH: '#8e5a3b', tunic: '#3a6bd0', tunicS: '#2b4f9e', belt: '#5a3a1e', pants: '#4a4a63', pantsS: '#353549', boots: '#7a4a26', eye: '#1b1b2f' };
export const MAGE: CharPal = { outline: '#241334', skin: '#e8b88f', skinS: '#c98f6a', hair: '#e8e6f0', hairH: '#ffffff', tunic: '#7b3fb0', tunicS: '#582a85', belt: '#e0a21a', pants: '#3b2a63', pantsS: '#2a1d49', boots: '#2d2040', eye: '#241334' };

const CX = 16, W = 32, H = 48;
export const CHAR_MARKERS: Record<Dir, Record<string, { x: number; y: number }>> = {
  front: { head: { x: 16, y: 10 }, body: { x: 16, y: 22 }, shoulderL: { x: 22.5, y: 15 }, shoulderR: { x: 9.5, y: 15 }, handL: { x: 22.5, y: 27 }, handR: { x: 9.5, y: 27 }, hipL: { x: 18, y: 29 }, hipR: { x: 14, y: 29 }, footL: { x: 18, y: 45 }, footR: { x: 14, y: 45 } },
  back: { head: { x: 16, y: 10 }, body: { x: 16, y: 22 }, shoulderL: { x: 9.5, y: 15 }, shoulderR: { x: 22.5, y: 15 }, handL: { x: 9.5, y: 27 }, handR: { x: 22.5, y: 27 }, hipL: { x: 14, y: 29 }, hipR: { x: 18, y: 29 }, footL: { x: 14, y: 45 }, footR: { x: 18, y: 45 } },
  left: { head: { x: 15, y: 10 }, body: { x: 16, y: 22 }, shoulderL: { x: 16, y: 16 }, handL: { x: 16, y: 26 }, hipL: { x: 16, y: 29 }, footL: { x: 14, y: 45 } },
  right: { head: { x: 17, y: 10 }, body: { x: 16, y: 22 }, shoulderR: { x: 16, y: 16 }, handR: { x: 16, y: 26 }, hipR: { x: 16, y: 29 }, footR: { x: 18, y: 45 } },
};
export function drawCharacter(dir: Dir, pal: CharPal = KNIGHT): Img {
  if (dir === 'right') return flipH(drawCharacter('left', pal));
  const img = newImg(W, H); const rect = (x0: number, y0: number, x1: number, y1: number, c: string) => { const col = hexToRgba(c); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(img.data, W, x, y, col); };
  const px = (x: number, y: number, c: string) => setPx(img.data, W, x, y, hexToRgba(c));
  if (dir === 'front' || dir === 'back') {
    rect(12, 29, 19, 44, pal.pants); rect(15, 29, 16, 44, pal.pantsS); rect(12, 41, 15, 44, pal.boots); rect(16, 41, 19, 44, pal.boots);
    rect(11, 16, 20, 28, pal.tunic); rect(20, 16, 20, 27, pal.tunicS); rect(11, 26, 20, 27, pal.belt); rect(9, 26, 9, 26, pal.belt);
    rect(8, 16, 10, 23, pal.tunic); rect(8, 16, 8, 23, pal.tunicS); rect(8, 24, 10, 27, pal.skin);
    rect(21, 16, 23, 23, pal.tunic); rect(23, 16, 23, 23, pal.tunicS); rect(21, 24, 23, 27, pal.skin);
    rect(11, 5, 20, 14, pal.skin); rect(20, 5, 20, 14, pal.skinS);
    if (dir === 'front') { px(13, 10, pal.eye); px(18, 10, pal.eye); rect(10, 4, 21, 7, pal.hair); rect(10, 8, 11, 11, pal.hair); rect(20, 8, 21, 11, pal.hair); rect(12, 4, 15, 4, pal.hairH); }
    else { rect(10, 4, 21, 13, pal.hair); rect(12, 5, 16, 5, pal.hairH); rect(12, 14, 19, 14, pal.hair); rect(11, 27, 20, 28, pal.belt); }
  } else {
    rect(12, 29, 15, 44, pal.pants); rect(16, 29, 19, 44, pal.pantsS); rect(11, 42, 15, 44, pal.boots); rect(16, 42, 19, 44, pal.boots);
    rect(12, 16, 19, 28, pal.tunic); rect(12, 26, 19, 27, pal.belt); rect(14, 16, 17, 23, pal.tunicS); rect(14, 24, 17, 26, pal.skin);
    rect(11, 5, 20, 14, pal.skin); rect(10, 10, 10, 11, pal.skin); px(12, 9, pal.eye);
    rect(11, 4, 21, 7, pal.hair); rect(16, 8, 21, 12, pal.hair); rect(13, 4, 16, 4, pal.hairH);
  }
  outline(img.data, W, H, hexToRgba(pal.outline)); return img;
}
function dilateOutline(img: Img, mask: Uint8Array, outlineHex: string) {
  const oc = hexToRgba(outlineHex); const out = mask.slice();
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = y * img.w + x; if (mask[i]) continue; const d = img.data; const k = i * 4; if (!(d[k] === oc[0] && d[k + 1] === oc[1] && d[k + 2] === oc[2] && d[k + 3])) continue;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (nx >= 0 && ny >= 0 && nx < img.w && ny < img.h && mask[ny * img.w + nx]) { out[i] = 1; break; }
  }
  return out;
}
function seedHair(img: Img, pal: CharPal): Uint8Array {
  let m = new Uint8Array(img.w * img.h); const find = (hex: string) => { const c = hexToRgba(hex); for (let i = 0; i < img.w * img.h; i++) if (img.data[i * 4] === c[0] && img.data[i * 4 + 1] === c[1] && img.data[i * 4 + 2] === c[2] && img.data[i * 4 + 3]) return i; return -1; };
  for (const hex of [pal.hair, pal.hairH]) { const i = find(hex); if (i >= 0) { const r = colorRegion(img, i % img.w, (i / img.w) | 0, false); for (let k = 0; k < m.length; k++) if (r[k]) m[k] = 1; } }
  m = dilateOutline(img, m, pal.outline); return m;
}
export function sampleViews(pal: CharPal, ox = 8, oy = 12): Record<Dir, View> {
  const v = {} as Record<Dir, View>;
  for (const d of DIRS) v[d] = { img: drawCharacter(d, pal), name: d[0].toUpperCase() + d.slice(1), visible: true, opacity: 1, ox, oy, scale: 1, markers: structuredClone(CHAR_MARKERS[d]), centerX: CX, groundY: 45 };
  return v;
}
/** Segments + auto-rigs one direction (left rig is mirrored for the right direction). */
export function segmentAndRig(p: Project, dir: Dir, pal: CharPal) {
  const view = p.character.views[dir]; if (!view.img) return;
  const segs = autoSegment(view.img, view.markers, dir, view.centerX, { hairMask: seedHair(view.img, pal) });
  const parts = segs.map((s) => extractPart(view.img!, s.mask, s.cat, s.side)).filter((x) => !!x);
  p.character.rigs[dir] = { bones: [], parts: parts as NonNullable<typeof parts[number]>[] }; autoRig(p.character.rigs[dir]);
}
export function buildSampleProject(kind: 'knight' | 'mage' = 'knight'): Project {
  const pal = kind === 'knight' ? KNIGHT : MAGE; const p = newProject(kind === 'knight' ? 'Sample - Knight' : 'Sample - Mage', 48, 64);
  p.character.name = kind === 'knight' ? 'Knight' : 'Mage'; p.character.views = sampleViews(pal);
  for (const d of ['front', 'back', 'left'] as Dir[]) segmentAndRig(p, d, pal);
  const m = mirrorRig(p.character.rigs.left, CX); p.character.rigs.right = m.rig;
  p.layers[0].name = 'Character'; const shadow = { ...p.layers[0], id: uid(), name: 'Shadow' }; p.layers.unshift(shadow);
  const charLayer = p.layers[1]; const colors = [...countColors(drawCharacter('front', pal).data).keys()].map((c) => c.slice(0, 7));
  p.palette = { name: kind === 'knight' ? 'Knight palette' : 'Mage palette', colors: [...new Set(colors)], locked: false };
  const a = p.anims[0]; a.name = 'Front idle (hand-drawn)'; a.dir = 'front'; a.fps = 4; a.frames = [0, 1, 2].map(() => makeFrame(p, 250));
  const front = p.character.views.front.img!;
  a.frames.forEach((f, i) => {
    const sh = new Uint8ClampedArray(p.w * p.h * 4); const sp = ellipsePts(16, 55, 31, 58, true); applyPoints(sh, p.w, p.h, sp, { ...defaultPaint([0, 0, 0, 90]) }); f.cels[shadow.id] = sh;
    const cel = f.cels[charLayer.id]; const dy = i === 1 ? 1 : 0; const body = { w: front.w, h: front.h, data: front.data.slice() };
    if (dy) { const top = newImg(front.w, 29); top.data.set(front.data.subarray(0, front.w * 29 * 4)); const bot = newImg(front.w, front.h); bot.data.set(front.data.subarray(front.w * 29 * 4), front.w * 29 * 4); body.data.fill(0); blit(body.data, body.w, body.h, top.data, top.w, top.h, 0, 1); blit(body.data, body.w, body.h, bot.data, bot.w, bot.h, 0, 0); }
    blit(cel, p.w, p.h, body.data, body.w, body.h, 8, 12);
  });
  p.rigClips = [newRigClip('Idle', p.character.rigs, 'Idle'), newRigClip('Walk', p.character.rigs, 'Walk')];
  return p;
}
export const colorsOf = (img: Img) => [...countColors(img.data).keys()].map((k) => k.slice(0, 7));
export const bboxOf = (img: Img) => opaqueBBox(img.data, img.w, img.h);
export const hexOf = rgbaToHex;
