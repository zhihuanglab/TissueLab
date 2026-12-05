import { useSyncExternalStore } from 'react';

/**
 * The status bar's viewport readout (visible bounds, rotation, zoom), kept
 * outside React state.
 *
 * The gestures hook publishes these about 10 times a second while the user
 * pans or zooms. Holding them in OpenSeadragonContainer state re-rendered that
 * whole component — and its toolbar — on every update, although only the
 * status bar shows them. Now the gestures hook writes here and only the status
 * bar subscribes. One store per viewer instance, so hidden instances never
 * write into the visible one's readout.
 */
export type ViewportReadoutBounds = { x1: number; y1: number; x2: number; y2: number };

export type ViewportReadout = {
  bounds: ViewportReadoutBounds;
  rotation: number;
  magnification: number;
};

export type ViewportReadoutStore = {
  get: () => ViewportReadout;
  /** Same shapes as the former useState setters, so the gestures hook is unchanged. */
  setBounds: (bounds: ViewportReadoutBounds) => void;
  setRotation: (rotation: number) => void;
  setMagnification: (magnification: number) => void;
  subscribe: (listener: () => void) => () => void;
};

const INITIAL: ViewportReadout = {
  bounds: { x1: 0, y1: 0, x2: 0, y2: 0 },
  rotation: 0,
  magnification: 1,
};

function sameBounds(a: ViewportReadoutBounds, b: ViewportReadoutBounds): boolean {
  return a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;
}

export function createViewportReadoutStore(): ViewportReadoutStore {
  let current = INITIAL;
  const listeners = new Set<() => void>();
  const publish = (next: ViewportReadout) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => current,
    // By value: a settled viewport re-publishes identical numbers.
    setBounds: (bounds) => {
      if (sameBounds(current.bounds, bounds)) return;
      publish({ ...current, bounds: { x1: bounds.x1, y1: bounds.y1, x2: bounds.x2, y2: bounds.y2 } });
    },
    setRotation: (rotation) => {
      if (current.rotation === rotation) return;
      publish({ ...current, rotation });
    },
    setMagnification: (magnification) => {
      if (current.magnification === magnification) return;
      publish({ ...current, magnification });
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useViewportReadout(store: ViewportReadoutStore): ViewportReadout {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
