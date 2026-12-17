import { useEffect, useRef, useState, type ReactNode } from 'react';

const P: Record<string, string> = {
  pencil: 'M4 20l1-4L16 5l3 3L8 19z M14 7l3 3', eraser: 'M3 17l9-10 7 7-4 4H7z M9 11l7 7', picker: 'M4 20l1-4 9-9 3 3-9 9z M14 7l3-3 3 3-3 3', fill: 'M5 11l7-7 7 7-7 7z M19 15c1 2 1 3 0 4-1-1-1-2 0-4z',
  line: 'M5 19L19 5', rect: 'M5 6h14v12H5z', ellipse: 'M12 6c4 0 7 2.7 7 6s-3 6-7 6-7-2.7-7-6 3-6 7-6z', select: 'M5 6h14v12H5z', poly: 'M6 18L4 8l8-3 8 6-4 7z', lasso: 'M12 5c5 0 8 2 8 5s-4 5-9 5c-1 0-2 1-2 2s1 2 2 2',
  wand: 'M5 19L16 8 M16 4v4 M14 6h4 M19 12v3 M17.5 13.5h3', move: 'M12 3v18 M3 12h18 M12 3l-3 3 M12 3l3 3 M12 21l-3-3 M12 21l3-3 M3 12l3-3 M3 12l3 3 M21 12l-3-3 M21 12l-3 3', replace: 'M5 8h11l-3-3 M19 16H8l3 3',
  undo: 'M9 6L4 11l5 5 M4 11h10a5 5 0 010 10h-3', redo: 'M15 6l5 5-5 5 M20 11H10a5 5 0 000 10h3', new: 'M6 3h8l4 4v14H6z M14 3v4h4', open: 'M3 7h6l2 2h10v10H3z', save: 'M5 4h12l3 3v13H5z M8 4v5h8V4 M8 20v-6h8v6',
  export: 'M12 4v11 M7 9l5-5 5 5 M5 19h14', import: 'M12 15V4 M7 10l5 5 5-5 M5 19h14', settings: 'M12 9a3 3 0 100 6 3 3 0 000-6z M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1',
  help: 'M12 3a9 9 0 100 18 9 9 0 000-18z M9.5 9.5a2.5 2.5 0 115 0c0 1.8-2.5 2-2.5 4 M12 17v.5', search: 'M11 4a7 7 0 100 14 7 7 0 000-14z M16 16l5 5',
  play: 'M7 4l13 8-13 8z', pause: 'M7 5h3v14H7z M14 5h3v14h-3z', stop: 'M6 6h12v12H6z', rplay: 'M17 4L4 12l13 8z', plus: 'M12 5v14 M5 12h14', minus: 'M5 12h14', copy: 'M8 8h11v12H8z M5 16V4h11', paste: 'M8 5h8v3H8z M6 5h12v15H6z',
  trash: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13', up: 'M6 14l6-6 6 6', down: 'M6 10l6 6 6-6', left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 100 6 3 3 0 000-6z',
  eyeoff: 'M3 3l18 18 M10 6a9 9 0 0112 6 M6 8c-2 1-4 4-4 4s4 7 10 7c1 0 2 0 3-.5', lock: 'M6 11h12v9H6z M8 11V8a4 4 0 018 0v3', unlock: 'M6 11h12v9H6z M8 11V8a4 4 0 017-2',
  bone: 'M5 19l14-14 M3 17a2 2 0 104 4 M17 3a2 2 0 104 4', onion: 'M12 4a8 8 0 100 16 8 8 0 000-16z M12 8a4 4 0 100 8', grid: 'M4 4h16v16H4z M4 9h16 M4 15h16 M9 4v16 M15 4v16', fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  flipH: 'M12 3v18 M8 7L3 12l5 5z M16 7l5 5-5 5z', flipV: 'M3 12h18 M7 8l5-5 5 5z M7 16l5 5 5-5z', rot: 'M20 12a8 8 0 11-3-6 M20 4v5h-5', book: 'M4 5h7a3 3 0 013 3v12a2 2 0 00-2-2H4z M20 5h-6 M14 8a3 3 0 013-3h3v13h-5a2 2 0 00-1 .5',
  key: 'M12 4l6 8-6 8-6-8z', check: 'M5 12l5 5 9-10', x: 'M6 6l12 12 M18 6L6 18', cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5', user: 'M12 4a4 4 0 100 8 4 4 0 000-8z M5 21c0-4 3-6 7-6s7 2 7 6',
  film: 'M4 4h16v16H4z M8 4v16 M16 4v16 M4 9h4 M4 15h4 M16 9h4 M16 15h4', layers: 'M12 3l9 5-9 5-9-5z M3 13l9 5 9-5', pal: 'M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 003-3c0-6-4-11-8-11z',
  warn: 'M12 4l9 16H3z M12 10v4 M12 17v.5', link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1 M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1', tag: 'M4 4h8l8 8-8 8-8-8z M8 8h.5', mirror: 'M12 3v18 M5 8l4 4-4 4 M19 8l-4 4 4 4', ik: 'M5 19l5-9 6 3 4-8 M5 19a1.5 1.5 0 100 .1 M20 5a1.5 1.5 0 100 .1',
};
const FILLED = new Set(['play', 'pause', 'stop', 'rplay', 'key']);
export function Icon({ n, s = 16, fill = false, dash = false, className = '' }: { n: string; s?: number; fill?: boolean; dash?: boolean; className?: string }) {
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill={fill || FILLED.has(n) ? 'currentColor' : 'none'} fillOpacity={fill && !FILLED.has(n) ? 0.55 : 1} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash ? '3 2.5' : undefined} className={className}>
      <path d={P[n] ?? P.help} />
    </svg>
  );
}
export function Btn({ children, onClick, title, active, disabled, icon, small, danger, className = '', ...r }: { children?: ReactNode; onClick?: () => void; title?: string; active?: boolean; disabled?: boolean; icon?: string; small?: boolean; danger?: boolean; className?: string } & Record<string, unknown>) {
  return (
    <button {...r} title={title} disabled={disabled} onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 rounded border text-[12px] leading-none transition-colors select-none ${small ? 'h-6 px-1.5' : 'h-7 px-2'} ${disabled ? 'opacity-35 cursor-not-allowed border-transparent' : active ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200' : danger ? 'border-red-500/30 text-red-300 hover:bg-red-500/15' : 'border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white'} ${className}`}>
      {icon && <Icon n={icon} s={small ? 13 : 15} />}{children}
    </button>
  );
}
export function Section({ title, children, right, open = true }: { title: string; children: ReactNode; right?: ReactNode; open?: boolean }) {
  const [o, setO] = useState(open);
  return (
    <div className="border-b border-white/5">
      <div className="flex items-center justify-between px-3 py-1.5 cursor-pointer hover:bg-white/5" onClick={() => setO(!o)}>
        <span className="text-[11px] uppercase tracking-wider text-zinc-400 font-medium">{o ? '▾' : '▸'} {title}</span><span onClick={(e) => e.stopPropagation()}>{right}</span>
      </div>
      {o && <div className="px-3 pb-3 space-y-2">{children}</div>}
    </div>
  );
}
export const Row = ({ label, children, title }: { label?: string; children: ReactNode; title?: string }) => (
  <label className="flex items-center gap-2 text-[12px] text-zinc-400" title={title}>{label && <span className="w-20 shrink-0">{label}</span>}<span className="flex-1 flex items-center gap-1.5 min-w-0">{children}</span></label>
);
export function Num({ value, onChange, min, max, step = 1, w = 'w-16' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; w?: string }) {
  const [t, setT] = useState(String(value)); const f = useRef(false);
  useEffect(() => { if (!f.current) setT(String(Math.round(value * 1000) / 1000)); }, [value]);
  const commit = (s: string) => { const n = parseFloat(s); if (isFinite(n)) { let v = n; if (min !== undefined) v = Math.max(min, v); if (max !== undefined) v = Math.min(max, v); onChange(v); } };
  return <input type="number" className={`${w} h-6 rounded bg-black/30 border border-white/10 px-1.5 text-[12px] text-zinc-200 focus:border-cyan-500/60 outline-none`} value={t} step={step} min={min} max={max}
    onFocus={() => (f.current = true)} onBlur={() => { f.current = false; setT(String(Math.round(value * 1000) / 1000)); }} onChange={(e) => { setT(e.target.value); commit(e.target.value); }} />;
}
export const Slider = ({ value, onChange, min, max, step = 1 }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number }) => (
  <input type="range" className="flex-1 min-w-0 accent-cyan-400 h-1" value={value} min={min} max={max} step={step} onChange={(e) => onChange(parseFloat(e.target.value))} />
);
export const Select = ({ value, onChange, options, w = 'flex-1' }: { value: string; onChange: (v: string) => void; options: (string | [string, string])[]; w?: string }) => (
  <select className={`${w} min-w-0 h-6 rounded bg-black/30 border border-white/10 px-1 text-[12px] text-zinc-200 outline-none focus:border-cyan-500/60`} value={value} onChange={(e) => onChange(e.target.value)}>
    {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>))}
  </select>
);
export const Check = ({ checked, onChange, label, title }: { checked: boolean; onChange: (v: boolean) => void; label: string; title?: string }) => (
  <label className="flex items-center gap-1.5 text-[12px] text-zinc-300 cursor-pointer select-none" title={title}><input type="checkbox" className="accent-cyan-400" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
);
export const TextIn = ({ value, onChange, w = 'flex-1', placeholder }: { value: string; onChange: (v: string) => void; w?: string; placeholder?: string }) => {
  const [t, setT] = useState(value); useEffect(() => setT(value), [value]);
  return <input className={`${w} min-w-0 h-6 rounded bg-black/30 border border-white/10 px-1.5 text-[12px] text-zinc-200 outline-none focus:border-cyan-500/60`} value={t} placeholder={placeholder} onChange={(e) => setT(e.target.value)} onBlur={() => t !== value && onChange(t)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
};
export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) {
  return <div className="flex flex-wrap border-b border-white/10 bg-black/20">{tabs.map(([id, l]) => <button key={id} onClick={() => onChange(id)} className={`px-2.5 py-1.5 text-[11px] border-b-2 ${value === id ? 'border-cyan-400 text-cyan-200' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}>{l}</button>)}</div>;
}
export function Modal({ title, onClose, children, w = 'w-[520px]' }: { title: string; onClose: () => void; children: ReactNode; w?: string }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className={`${w} max-w-full max-h-[90vh] flex flex-col rounded-lg border border-white/10 bg-[#1c1d22] shadow-2xl`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 h-10 border-b border-white/10 shrink-0"><span className="text-sm font-medium text-zinc-100">{title}</span><button onClick={onClose} className="text-zinc-400 hover:text-white"><Icon n="x" /></button></div>
        <div className="p-4 overflow-auto">{children}</div>
      </div>
    </div>
  );
}
export function Resizer({ onDrag, vertical = false }: { onDrag: (delta: number) => void; vertical?: boolean }) {
  const down = (e: React.PointerEvent) => {
    let last = vertical ? e.clientY : e.clientX; const mv = (ev: PointerEvent) => { const c = vertical ? ev.clientY : ev.clientX; onDrag(c - last); last = c; };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  return <div onPointerDown={down} className={`${vertical ? 'h-1 cursor-row-resize' : 'w-1 cursor-col-resize'} shrink-0 bg-white/5 hover:bg-cyan-500/50 transition-colors`} />;
}
export const Empty = ({ icon, title, text, children }: { icon: string; title: string; text: string; children?: ReactNode }) => (
  <div className="flex flex-col items-center justify-center gap-2 text-center p-6 text-zinc-500"><Icon n={icon} s={32} /><div className="text-zinc-300 text-sm">{title}</div><div className="text-xs max-w-xs">{text}</div>{children}</div>
);
export const Swatch = ({ c, size = 18, active, onClick, onContext, title }: { c: string; size?: number; active?: boolean; onClick?: (e: React.MouseEvent) => void; onContext?: () => void; title?: string }) => (
  <button title={title ?? c} onClick={onClick} onContextMenu={(e) => { e.preventDefault(); onContext?.(); }} style={{ background: c, width: size, height: size }} className={`rounded-sm border ${active ? 'border-white ring-1 ring-cyan-400' : 'border-white/20'} shrink-0`} />
);
