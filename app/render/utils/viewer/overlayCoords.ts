import type { ViewportAabb } from './viewportGeometryCache';

/** Visible image AABB (+ optional screen/dpr/rotation for Redux). */
export type VisibleImageCoordinates = {
  image: ViewportAabb;
  screen: { x: number; y: number; width: number; height: number };
  dpr: number;
  rotation: number;
};

/** Full slide AABB in image pixels — used for one-shot centroid requests. */
export function getFullImageAabb(viewer: any): ViewportAabb | null {
  const tiledImage = viewer?.world?.getItemAt?.(0);
  const size = tiledImage?.getContentSize?.();
  if (!size || !(size.x > 0) || !(size.y > 0)) return null;
  return { x1: 0, y1: 0, x2: Math.ceil(size.x), y2: Math.ceil(size.y) };
}

/** Placeholder screen rect for callers that only need the image AABB. */
const NO_SCREEN: VisibleImageCoordinates['screen'] = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

/**
 * `includeScreen: false` skips the screen rect: it costs a getBoundingClientRect()
 * (a forced layout) and only the coordinate feed reads it, while the overlay
 * session calls this on every pan/zoom frame.
 */
export function getVisibleImageCoordinates(
  viewer: any,
  { includeScreen = true }: { includeScreen?: boolean } = {},
): VisibleImageCoordinates | null {
  if (!viewer?.viewport) return null;
  // Prefer current (true) bounds so mid-animation / settled frames match what's on screen.
  const viewportBounds =
    typeof viewer.viewport.getBounds === 'function'
      ? viewer.viewport.getBounds(true)
      : viewer.viewport.getBounds();
  const tiledImage = viewer.world?.getItemAt?.(0);
  // OSD bounds are a rotated Rect. Opposite corners alone can collapse one
  // axis at 45 degrees and exclude cells that are still visible on screen.
  const corners = [viewportBounds.getTopLeft(), viewportBounds.getTopRight(),
    viewportBounds.getBottomRight(), viewportBounds.getBottomLeft()].map((point: any) => tiledImage
      ? tiledImage.viewportToImageCoordinates(point)
      : viewer.viewport.viewportToImageCoordinates(point));
  const xs = corners.map((point: any) => point.x), ys = corners.map((point: any) => point.y);

  const dpr = 1;
  // @ts-ignore - getRotation(current) exists at runtime
  const rotation = viewer.viewport.getRotation?.(true) || 0;

  // floor/ceil so rounding never shrinks the visible AABB (edge cells would drop out).
  return {
    image: {
      x1: Math.floor(Math.min(...xs)),
      y1: Math.floor(Math.min(...ys)),
      x2: Math.ceil(Math.max(...xs)),
      y2: Math.ceil(Math.max(...ys)),
    },
    screen: includeScreen ? screenRectOf(viewer, dpr) : NO_SCREEN,
    dpr,
    rotation,
  };
}

function screenRectOf(viewer: any, dpr: number): VisibleImageCoordinates['screen'] {
  const viewerRect = viewer.element?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 0, height: 0 };
  return {
    x: Math.round((window.screenLeft + viewerRect.left) * dpr),
    y: Math.round((window.screenTop + viewerRect.top) * dpr),
    width: Math.round(viewerRect.width * dpr),
    height: Math.round(viewerRect.height * dpr),
  };
}

/** True when OSD springs are still moving (current ≠ target). */
export function isViewportAnimating(viewer: any): boolean {
  const v = viewer?.viewport;
  if (!v?.getCenter || !v?.getZoom) return false;
  const cCur = v.getCenter(true);
  const cTgt = v.getCenter(false);
  const zCur = v.getZoom(true);
  const zTgt = v.getZoom(false);
  const dx = cCur.x - cTgt.x;
  const dy = cCur.y - cTgt.y;
  return dx * dx + dy * dy > 1e-12 || Math.abs(zCur - zTgt) > 1e-9;
}
