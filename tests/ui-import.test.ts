import { it, expect } from 'vitest';
it('workspace modules import cleanly', async () => {
  const mods = await Promise.all([
    import('../src/workspaces/AnimationStudio'),
    import('../src/workspaces/Reference3D'),
    import('../src/tutorials/LearningCenter'),
    import('../src/App'),
  ]);
  expect(mods.every((m) => !!m.default)).toBe(true);
});
