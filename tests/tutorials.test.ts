import { describe, expect, it } from 'vitest';
import { COURSES, CONTEXT_LESSON, LESSONS } from '../src/tutorials/lessons';

describe('Learning Center lesson data', () => {
  it('has unique lessons, valid courses/context links, and aligned bilingual steps', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    const courseNumbers = new Set(COURSES.map((c) => c.n));
    for (const lesson of LESSONS) {
      expect(courseNumbers.has(lesson.course), lesson.id).toBe(true);
      expect(lesson.en.steps, `${lesson.id} English steps`).toHaveLength(lesson.fa.steps.length);
      expect(lesson.fa.title.length).toBeGreaterThan(0); expect(lesson.en.title.length).toBeGreaterThan(0);
      expect(lesson.fa.body.length).toBeGreaterThan(0); expect(lesson.en.body.length).toBeGreaterThan(0);
    }
    for (const id of Object.values(CONTEXT_LESSON)) expect(LESSONS.some((l) => l.id === id), id).toBe(true);
    for (const course of COURSES) expect(LESSONS.some((l) => l.course === course.n), `course ${course.n}`).toBe(true);
  });

  it('provides a complete six-lesson practical Effects course', () => {
    const effects = LESSONS.filter((l) => l.course === 9);
    expect(effects.map((l) => l.id)).toEqual(['c9-effects', 'c9-draft', 'c9-presets', 'c9-raster', 'c9-rig', 'c9-save']);
    expect(LESSONS).toHaveLength(37);
    for (const lesson of effects) {
      expect(lesson.events, `${lesson.id} event count`).toHaveLength(lesson.fa.steps.length);
      expect(lesson.events, `${lesson.id} English event count`).toHaveLength(lesson.en.steps.length);
    }
    expect(effects.find((l) => l.id === 'c9-draft')?.events).toEqual(['effect:new', 'effect:edit', 'effect:apply']);
    expect(effects.find((l) => l.id === 'c9-raster')?.events).toEqual(['effect:target', 'effect:apply', 'effect:update', 'effect:clear']);
    expect(effects.find((l) => l.id === 'c9-rig')?.events).toEqual(['effect:target', 'effect:apply', 'effect:play', 'bake', 'export:png', 'export:sheet']);
    expect(CONTEXT_LESSON.effects).toBe('c9-effects');
    const bridge = LESSONS.find((l) => l.id === 'c8-bridge')!;
    expect(bridge.course).toBe(8); expect(bridge.go).toBe('animation');
    expect(bridge.events).toEqual(['clip:create', 'bridge:solve', '']);
  });
});
