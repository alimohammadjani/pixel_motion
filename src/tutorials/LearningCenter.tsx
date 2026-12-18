import { useEffect, useMemo, useState } from 'react';
import { COURSES, LESSONS, type Lesson } from './lessons';
import { Exercise, Illustration } from './Visuals';
import { ShortcutTable } from '../ui/Dialogs';
import { emit, ui, useEvents, useUI } from '../app/ui';
import { loadSample } from '../app/actions';
import { Btn, Icon } from '../ui/kit';

const UI_TXT = {
  fa: { search: 'جستجو در درس‌ها…', progress: 'پیشرفت', start: 'شروع', next: 'درس بعد', prev: 'درس قبل', restart: 'شروع دوباره', done: 'علامت‌گذاری به‌عنوان انجام‌شده', undone: 'انجام شد ✓ (لغو)', steps: 'مراحل عملی', try: 'باز کردن در برنامه', home: 'مرکز آموزش', shortcuts: 'میان‌برهای صفحه‌کلید', none: 'درسی پیدا نشد.', auto: 'خودکار تشخیص داده می‌شود', samples: 'پروژه‌های نمونه', intro: 'دوره‌های تعاملی و تصویری. هر درس را می‌توانید بارها تکرار کنید؛ پیشرفت شما ذخیره می‌شود.' },
  en: { search: 'Search lessons…', progress: 'Progress', start: 'Start', next: 'Next lesson', prev: 'Previous lesson', restart: 'Restart lesson', done: 'Mark as completed', undone: 'Completed ✓ (undo)', steps: 'Hands-on steps', try: 'Open in the app', home: 'Learning Center', shortcuts: 'Keyboard shortcuts', none: 'No lessons found.', auto: 'detected automatically', samples: 'Sample projects', intro: 'Interactive, illustrated courses. Every lesson is repeatable and your progress is saved.' },
};
export default function LearningCenter() {
  const s = useUI(); const seen = useEvents(); const lang = s.lang; const t = UI_TXT[lang]; const [q, setQ] = useState(''); const ticks = s.lessonTicks; const start = s.lessonStarts;
  const lesson = LESSONS.find((l) => l.id === s.lessonId) ?? null; const special = s.lessonId === '__shortcuts';
  useEffect(() => { if (lesson && start[lesson.id] === undefined) ui.set({ lessonStarts: { ...ui.get().lessonStarts, [lesson.id]: Date.now() } }); }, [lesson?.id]);
  const idx = lesson ? LESSONS.indexOf(lesson) : -1; const doneCount = s.completed.length;
  const results = useMemo(() => { const k = q.trim().toLowerCase(); if (!k) return null; return LESSONS.filter((l) => [l.fa, l.en].some((x) => (x.title + ' ' + x.body + ' ' + x.steps.join(' ')).toLowerCase().includes(k))); }, [q]);
  const open = (id: string | null) => ui.set({ lessonId: id });
  const toggleDone = (l: Lesson) => ui.set({ completed: s.completed.includes(l.id) ? s.completed.filter((x) => x !== l.id) : [...s.completed, l.id] });
  const stepDone = (l: Lesson, i: number) => { const ev = l.events[i]; return !!(ticks[l.id]?.[i] || (ev && (seen.get(ev) ?? 0) >= (start[l.id] ?? Infinity))); };
  const rtl = lang === 'fa';
  const Item = ({ l }: { l: Lesson }) => <button onClick={() => open(l.id)} className={`w-full flex items-center gap-2 px-3 py-1.5 text-start text-[12px] rounded ${s.lessonId === l.id ? 'bg-cyan-500/20 text-cyan-100' : 'text-zinc-300 hover:bg-white/5'}`}><span className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${s.completed.includes(l.id) ? 'bg-emerald-500 border-emerald-400 text-black' : 'border-white/25'}`}>{s.completed.includes(l.id) && <Icon n="check" s={10} />}</span><span className="truncate">{l[lang].title}</span></button>;
  return (
    <div className="flex flex-1 min-h-0">
      <div dir={rtl ? 'rtl' : 'ltr'} className="w-72 shrink-0 border-e border-white/10 bg-[#1a1b20] flex flex-col min-h-0">
        <div className="p-3 space-y-2 border-b border-white/10">
          <div className="flex items-center gap-2"><button onClick={() => open(null)} className="font-medium text-zinc-100 flex items-center gap-1.5"><Icon n="book" s={16} />{t.home}</button><span className="ms-auto flex gap-1"><Btn small active={lang === 'fa'} onClick={() => ui.set({ lang: 'fa' })}>فارسی</Btn><Btn small active={lang === 'en'} onClick={() => ui.set({ lang: 'en' })}>EN</Btn></span></div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} className="w-full h-8 rounded bg-black/30 border border-white/10 px-2 text-[12px] outline-none focus:border-cyan-500/60" />
          <div><div className="flex justify-between text-[11px] text-zinc-400"><span>{t.progress}</span><span dir="ltr">{doneCount}/{LESSONS.length}</span></div><div className="h-1.5 bg-white/10 rounded mt-1"><div className="h-full bg-emerald-400 rounded" style={{ width: `${(doneCount / LESSONS.length) * 100}%` }} /></div></div>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {results ? (results.length ? results.map((l) => <Item key={l.id} l={l} />) : <div className="p-3 text-zinc-500 text-[12px]">{t.none}</div>) : COURSES.map((c) => <div key={c.n} className="mb-2"><div className="px-3 py-1 text-[11px] uppercase tracking-wide text-cyan-400/80">{c[lang]}</div>{LESSONS.filter((l) => l.course === c.n).map((l) => <Item key={l.id} l={l} />)}</div>)}
          <button onClick={() => open('__shortcuts')} className={`w-full flex items-center gap-2 px-3 py-1.5 text-start text-[12px] rounded ${special ? 'bg-cyan-500/20' : 'hover:bg-white/5'} text-zinc-300`}><Icon n="key" s={13} />{t.shortcuts}</button>
        </div>
      </div>
      <div className="flex-1 min-w-0 overflow-y-auto">
        {special ? <div className="max-w-4xl mx-auto p-6"><h1 className="text-xl font-semibold mb-4">{t.shortcuts}</h1><ShortcutTable /></div>
          : !lesson ? (
            <div dir={rtl ? 'rtl' : 'ltr'} className="max-w-3xl mx-auto p-8 space-y-6">
              <div><h1 className="text-2xl font-semibold text-zinc-100">{t.home}</h1><p className="text-zinc-400 mt-2 leading-7">{t.intro}</p></div>
              <div className="grid sm:grid-cols-2 gap-3">{COURSES.map((c) => { const ls = LESSONS.filter((l) => l.course === c.n); const d = ls.filter((l) => s.completed.includes(l.id)).length; return <button key={c.n} onClick={() => open(ls.find((l) => !s.completed.includes(l.id))?.id ?? ls[0].id)} className="text-start rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] p-4"><div className="font-medium text-zinc-100">{c[lang]}</div><div className="text-[12px] text-zinc-500 mt-1" dir="ltr">{d}/{ls.length}</div><div className="h-1 bg-white/10 rounded mt-2"><div className="h-full bg-emerald-400 rounded" style={{ width: `${(d / ls.length) * 100}%` }} /></div></button>; })}</div>
              <div><div className="text-zinc-300 mb-2">{t.samples}</div><div className="flex gap-2 flex-wrap" dir="ltr"><Btn onClick={() => loadSample('knight')}>Knight</Btn><Btn onClick={() => loadSample('mage')}>Mage</Btn><Btn onClick={() => loadSample('practice')}>Practice canvas</Btn></div></div>
              <Btn active icon="play" onClick={() => open('c1-start')}>{t.start}</Btn>
            </div>
          ) : (
            <div dir={rtl ? 'rtl' : 'ltr'} className="max-w-4xl mx-auto p-6 space-y-4">
              <div className="text-[12px] text-cyan-400">{COURSES[lesson.course - 1][lang]}</div>
              <h1 className="text-2xl font-semibold text-zinc-100">{lesson[lang].title}</h1>
              <p className="text-zinc-300 leading-8 text-[14px]">{lesson[lang].body}</p>
              <div className="space-y-3">{lesson.illus.map((i) => <Illustration key={i} id={i} lang={lang} />)}</div>
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-4"><div className="flex items-center gap-2 mb-2"><span className="font-medium text-zinc-100">{t.steps}</span>{lesson.go && <span className="ms-auto" dir="ltr"><Btn small icon="right" onClick={() => { ui.set({ ws: lesson.go! }); emit('ws:' + lesson.go); }}>{t.try}</Btn></span>}</div>
                <div className="space-y-1.5">{lesson[lang].steps.map((st, i) => { const d = stepDone(lesson, i); const ev = lesson.events[i]; return <label key={i} className="flex items-start gap-2 text-[13px] text-zinc-300 cursor-pointer"><input type="checkbox" checked={d} onChange={(e) => { const a = [...(ticks[lesson.id] ?? [])]; a[i] = e.target.checked; ui.set({ lessonTicks: { ...ui.get().lessonTicks, [lesson.id]: a } }); }} className="mt-1 accent-emerald-400" /><span className={d ? 'line-through text-zinc-500' : ''}>{st}{ev && !d && <em className="text-[10px] text-cyan-400/70 not-italic ms-2">({t.auto})</em>}</span></label>; })}</div></div>
              {lesson.ex && <div dir="ltr"><Exercise id={lesson.ex} /></div>}
              <div className="flex flex-wrap items-center gap-2 pt-2" dir={rtl ? 'rtl' : 'ltr'}>
                <Btn disabled={idx <= 0} onClick={() => open(LESSONS[idx - 1].id)}>{rtl ? '→' : '←'} {t.prev}</Btn>
                <Btn onClick={() => ui.set({ lessonStarts: { ...ui.get().lessonStarts, [lesson.id]: Date.now() }, lessonTicks: { ...ui.get().lessonTicks, [lesson.id]: [] } })} icon="rot">{t.restart}</Btn>
                <Btn active={s.completed.includes(lesson.id)} icon="check" onClick={() => toggleDone(lesson)}>{s.completed.includes(lesson.id) ? t.undone : t.done}</Btn>
                <Btn disabled={idx >= LESSONS.length - 1} onClick={() => open(LESSONS[idx + 1].id)}>{t.next} {rtl ? '←' : '→'}</Btn>
              </div>
            </div>
          )}
      </div>
    </div>
  );
}
