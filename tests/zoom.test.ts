import { describe, expect, it } from 'vitest';
import { clampZoom, formatZoom, MAX_ZOOM, MIN_ZOOM, stepZoom, wheelZoomFactor, zoomAround } from '../src/ui/zoom';

describe('viewport zoom', () => {
  it('keeps the cursor anchor fixed during continuous zoom', () => {
    const view = { zoom: 2, ox: 10.25, oy: -4.5 };
    const next = zoomAround(view, 113.2, 87.8, 2.35);
    expect((113.2 - next.ox) / next.zoom).toBeCloseTo((113.2 - view.ox) / view.zoom, 10);
    expect((87.8 - next.oy) / next.zoom).toBeCloseTo((87.8 - view.oy) / view.zoom, 10);
    expect(next.ox % 1).not.toBe(0); // fractional offsets are intentional: no cursor jump from rounding
  });

  it('uses small normalized wheel deltas and clamps coerced events', () => {
    expect(wheelZoomFactor(-2)).toBeGreaterThan(1);
    expect(wheelZoomFactor(-2)).toBeLessThan(1.01);
    expect(wheelZoomFactor(2)).toBeLessThan(1);
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(wheelZoomFactor(-48), 10);
    expect(wheelZoomFactor(-2, 2, false, 500)).toBeCloseTo(wheelZoomFactor(-1000), 10);
    expect(wheelZoomFactor(-100000)).toBeCloseTo(Math.exp(0.35), 10);
    expect(wheelZoomFactor(100000)).toBeCloseTo(Math.exp(-0.35), 10);
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(-2, 0, true)).toBeGreaterThan(wheelZoomFactor(-2));
  });

  it('keeps button steps predictable from both exact and fractional zoom', () => {
    expect(stepZoom(4, 1)).toBe(5);
    expect(stepZoom(4, -1)).toBe(3);
    expect(stepZoom(4.2, 1)).toBe(5);
    expect(stepZoom(4.2, -1)).toBe(4);
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
    expect(clampZoom(Infinity)).toBe(1);
    expect(formatZoom(1.2346)).toBe('123.5%');
    expect(formatZoom(2)).toBe('200%');
  });
});
