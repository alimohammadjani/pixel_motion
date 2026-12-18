// Core data model for PixelMotion Studio. Pure data, no UI imports.
export type Dir = 'front' | 'back' | 'left' | 'right';
export const DIRS: Dir[] = ['front', 'back', 'left', 'right'];
export type RGBA = [number, number, number, number];
export interface Img { w: number; h: number; data: Uint8ClampedArray }

export const uid = () => Math.random().toString(36).slice(2, 10);

export interface Layer {
  id: string; name: string; visible: boolean; locked: boolean; alphaLock: boolean; opacity: number;
  kind: 'normal' | 'reference' | 'background' | 'group' | 'effect'; parent: string | null;
  /** Default settings for an editable effect layer. Frame.effects can override them per cel. */
  effect?: EffectSettings;
  /** Provenance for an independent raster stack created by one Bake operation. */
  rigRender?: { clipId: string; dir: Dir; animId: string };
  /** Present when this raster layer was baked from a rig-clip effect. animId is optional for older projects. */
  rigEffect?: { clipId: string; effectId: string; dir: Dir; animId?: string };
}
export interface Frame {
  id: string; duration: number; cels: Record<string, Uint8ClampedArray>;
  /** Editable effect settings keyed by effect layer id; cels contain their rendered pixels. */
  effects?: Record<string, EffectSettings>;
}
export interface Anim {
  id: string; name: string; fps: number; mode: 'loop' | 'once' | 'pingpong'; dir: Dir | 'none';
  frames: Frame[]; tags: { name: string; from: number; to: number }[]; source?: string;
}
export interface Palette { name: string; colors: string[]; locked: boolean }

export const MARKERS = [
  ['head', 'Head position'], ['body', 'Body center'],
  ['shoulderL', 'Left shoulder'], ['shoulderR', 'Right shoulder'],
  ['handL', 'Left hand'], ['handR', 'Right hand'],
  ['hipL', 'Left hip'], ['hipR', 'Right hip'],
  ['footL', 'Left foot'], ['footR', 'Right foot'],
] as const;

export interface View {
  img: Img | null; name: string; visible: boolean; opacity: number;
  ox: number; oy: number; scale: number;
  markers: Record<string, { x: number; y: number }>;
  centerX: number | null; groundY: number | null;
}
export type PartCat = 'head' | 'hair' | 'torso' | 'armUpper' | 'armLower' | 'legUpper' | 'legLower' | 'clothing' | 'accessory' | 'custom';
export interface Part {
  id: string; name: string; cat: PartCat; side: '' | 'L' | 'R';
  x: number; y: number; w: number; h: number;
  px: Uint8ClampedArray; mask: Uint8Array;
  pivot: { x: number; y: number }; bone: string | null; z: number; visible: boolean;
}
export interface Bone {
  id: string; name: string; parent: string | null;
  x: number; y: number; rot: number; len: number; locked: boolean; hidden: boolean;
}
export interface ImageBinding {
  width: number; height: number; mode: 'regions' | 'rigid';
  /** Ordered bone ids. labels contains index + 1; zero means unassigned/transparent. */
  bones: string[]; labels: Uint8Array;
  /** Immutable bound source copy; makes saved/mirrored rigs independent of the reference View. */
  pixels?: Uint8ClampedArray;
}
export interface Rig { bones: Bone[]; parts: Part[]; imageBinding?: ImageBinding | null; source?: 'parts' | 'image' }
export interface PoseVal { dx: number; dy: number; rot: number; sx: number; sy: number }
export type Ease = 'step' | 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';
export interface Key { t: number; v: number; ease: Ease }
export type Tracks = Record<string, Key[]>;
export interface MotionSettings {
  strength: number; bob: number; swing: number; secondary: number; overshoot: number;
  anticipation: number; keyStep: number; ease: Ease;
}
export interface ClipEffect {
  id: string; enabled: boolean; settings: EffectSettings;
}
export interface RigClip {
  id: string; name: string; template: string; fps: number; length: number; loop: boolean;
  tracks: Record<Dir, Tracks>; settings: MotionSettings;
  /** Procedural effects evaluated on the same timeline as the rig, in stack order. */
  effects?: ClipEffect[];
}
export interface ExportSettings {
  layout: 'horizontal' | 'vertical' | 'grid'; columns: number; padding: number; spacing: number;
  scale: number; bg: string; preset: 'generic' | 'godot' | 'unity'; metadata: boolean; includeBackground: boolean;
}
export interface Ref3D { depthHead: number; depthTorso: number; depthLegs: number; round: boolean }
export interface AssistSettings { provider: 'none' | 'ollama' | 'http'; endpoint: string; model: string }
export type EffectKind = 'glow' | 'sparkles' | 'smoke' | 'flash' | 'speedLines' | 'magic';
export interface EffectSettings {
  id: string; name: string; kind: EffectKind; color: string; secondary: string;
  intensity: number; speed: number; density: number; size: number; seed: number;
}
export interface Project {
  version: number; name: string; w: number; h: number; created: number;
  palette: Palette; layers: Layer[]; anims: Anim[];
  character: { name: string; views: Record<Dir, View>; rigs: Record<Dir, Rig> };
  rigClips: RigClip[]; export: ExportSettings; ref3d: Ref3D; assist: AssistSettings;
  /** User-created presets; built-in effects live in core/effects.ts. */
  effectPresets: EffectSettings[];
}
export const PROJECT_VERSION = 1;
