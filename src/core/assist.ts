// Optional assistance layer. Nothing here is required by the core app; every provider is user-configured and opt-in.
// Honest capability model: a text LLM can suggest *parameters*; it cannot segment images. Image models need a separate service (not bundled).
import type { AssistSettings, MotionSettings } from './types';
import type { Issue } from './checks';

export const CAPABILITIES: { id: string; label: string; needs: string; status: 'built-in' | 'text-llm' | 'not-available' }[] = [
  { id: 'seg-heuristic', label: 'Suggest body-part segmentation (marker-driven heuristic)', needs: 'Nothing (CPU, offline)', status: 'built-in' },
  { id: 'joints', label: 'Suggest joint positions (part pivots → bones)', needs: 'Nothing (CPU, offline)', status: 'built-in' },
  { id: 'cleanup', label: 'Identify inconsistent frames / suggest cleanup', needs: 'Nothing (rule based checks)', status: 'built-in' },
  { id: 'motion-text', label: 'Generate movement instructions → motion settings', needs: 'Local Ollama (or compatible HTTP endpoint) with a text model', status: 'text-llm' },
  { id: 'seg-ai', label: 'AI image segmentation', needs: 'Image-segmentation model (e.g. ONNX SAM). No model is bundled or downloaded automatically.', status: 'not-available' },
  { id: 'pose-ai', label: 'AI pose / keyframe generation from images', needs: 'External model service. Extension point only.', status: 'not-available' },
];
export interface ConnStatus { ok: boolean; message: string; models?: string[] }
export async function testConnection(s: AssistSettings): Promise<ConnStatus> {
  if (s.provider === 'none') return { ok: false, message: 'Assistant is disabled (offline mode).' };
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(s.provider === 'ollama' ? s.endpoint.replace(/\/$/, '') + '/api/tags' : s.endpoint, { signal: ctl.signal }); clearTimeout(t);
    if (!r.ok) return { ok: false, message: `Service responded with HTTP ${r.status}.` };
    if (s.provider === 'ollama') { const j = await r.json(); const models = (j.models ?? []).map((m: { name: string }) => m.name); return { ok: true, message: `Connected. ${models.length} model(s) available.`, models }; }
    return { ok: true, message: 'Endpoint reachable.' };
  } catch (e) { return { ok: false, message: `Cannot reach ${s.endpoint}: ${(e as Error).message}. Is the local service running (and CORS allowed)?` }; }
}
const clamp = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.max(a, Math.min(b, v)) : d);
/** Validates arbitrary model output into safe motion settings (never trust raw LLM output). */
export function sanitizeSettings(raw: Record<string, unknown>, base: MotionSettings): MotionSettings {
  const ease = ['step', 'linear', 'easeIn', 'easeOut', 'easeInOut'];
  return { strength: clamp(raw.strength, 0.2, 3, base.strength), bob: clamp(raw.bob, 0, 4, base.bob), swing: clamp(raw.swing, 0.1, 3, base.swing), secondary: clamp(raw.secondary, 0, 3, base.secondary), overshoot: clamp(raw.overshoot, 0, 1, base.overshoot), anticipation: clamp(raw.anticipation, 0, 2, base.anticipation), keyStep: Math.round(clamp(raw.keyStep, 1, 4, base.keyStep)), ease: (ease.includes(raw.ease as string) ? raw.ease : base.ease) as MotionSettings['ease'] };
}
export async function suggestMotionSettings(s: AssistSettings, instruction: string, template: string, base: MotionSettings): Promise<MotionSettings> {
  if (s.provider !== 'ollama' && s.provider !== 'http') throw new Error('Enable a local assistant provider in Settings first.');
  const prompt = `You tune a 2D pixel-art ${template} animation. Reply ONLY with JSON using these numeric keys: strength(0.2-3), bob(0-4), swing(0.1-3), secondary(0-3), overshoot(0-1), anticipation(0-2), keyStep(1-4), ease(one of step|linear|easeIn|easeOut|easeInOut). Instruction: ${instruction}`;
  const url = s.provider === 'ollama' ? s.endpoint.replace(/\/$/, '') + '/api/generate' : s.endpoint;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s.provider === 'ollama' ? { model: s.model, prompt, stream: false, format: 'json' } : { prompt, model: s.model }) });
  if (!r.ok) throw new Error(`Assistant service returned HTTP ${r.status}.`);
  const j = await r.json(); const text: string = j.response ?? j.text ?? j.output ?? JSON.stringify(j); const m = text.match(/\{[\s\S]*\}/); if (!m) throw new Error('The model did not return JSON.');
  return sanitizeSettings(JSON.parse(m[0]), base);
}
/** Rule-based cleanup suggestions derived from consistency checks (no AI needed). */
export function cleanupSuggestions(issues: Issue[]): string[] {
  const out = new Set<string>(); for (const i of issues) {
    if (i.kind === 'palette') out.add('Use Palette → "Snap to palette" to map off-palette colours to the closest palette entry (review the result).');
    if (i.kind === 'transparency') out.add('Semi-transparent pixels found. Re-draw them opaque or use Reduce colours.');
    if (i.kind === 'antialias') out.add('Blended pixels found. Redraw those edges by hand or run "Snap to palette".');
    if (i.kind === 'outline') out.add('Run Outline cleanup, then compare edge colours with the reference frame.');
    if (i.kind === 'alignment') out.add('Use the Move tool on the whole frame to re-align feet to frame 1.');
    if (i.kind === 'dimension') out.add('Compare silhouettes using onion skin and correct the frame manually.');
    if (i.kind === 'unexpected-color') out.add('A colour exists in only one frame – likely a stray pixel or a palette mismatch.');
  } return [...out];
}
