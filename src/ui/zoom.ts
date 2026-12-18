export const LEVELS = [0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64];
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = LEVELS[LEVELS.length - 1];

export interface ZoomView { zoom: number; ox: number; oy: number }

export const clampZoom = (zoom: number) => Number.isFinite(zoom) ? Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)) : 1;

/** Keep the image point below the cursor stationary while zooming. */
export function zoomAround(view: ZoomView, cx: number, cy: number, requestedZoom: number): ZoomView {
  const zoom = clampZoom(requestedZoom);
  if (zoom === view.zoom) return view;
  const ix = (cx - view.ox) / view.zoom, iy = (cy - view.oy) / view.zoom;
  return { zoom, ox: cx - ix * zoom, oy: cy - iy * zoom };
}

/** Buttons and keyboard shortcuts retain predictable steps; wheel input is continuous. */
export function stepZoom(zoom: number, direction: number): number {
  if (direction > 0) return LEVELS.find((level) => level > zoom + 1e-6) ?? MAX_ZOOM;
  if (direction < 0) return [...LEVELS].reverse().find((level) => level < zoom - 1e-6) ?? MIN_ZOOM;
  return clampZoom(zoom);
}

/**
 * Convert mouse, trackpad, line/page and Ctrl+wheel pinch deltas to a small
 * multiplicative zoom. The cap prevents one coerced event from jumping across
 * the whole zoom range.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0, pinch = false, viewportHeight = 800): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? Math.max(1, viewportHeight) : 1;
  const sensitivity = pinch ? 0.01 : 0.0015;
  const amount = Math.max(-0.35, Math.min(0.35, -deltaY * unit * sensitivity));
  return Math.exp(amount);
}

export function formatZoom(zoom: number): string {
  const percent = zoom * 100;
  return `${Math.abs(percent - Math.round(percent)) < 0.05 ? Math.round(percent) : percent.toFixed(1)}%`;
}
