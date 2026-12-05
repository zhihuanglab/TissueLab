"use client";

import type { ComponentProps } from "react";

import ViewerStatusBar from "@/components/imageViewer/viewer/ViewerStatusBar";
import { useViewportReadout, type ViewportReadoutStore } from "@/utils/viewer/viewportReadoutStore";

type ViewportReadoutStatusBarProps = Omit<
  ComponentProps<typeof ViewerStatusBar>,
  "imageBounds" | "imageRotation" | "magnification"
> & {
  viewportReadout: ViewportReadoutStore;
};

/**
 * ViewerStatusBar fed from the per-instance viewport readout store, so a pan or
 * zoom re-renders only the status bar instead of OpenSeadragonContainer.
 */
export default function ViewportReadoutStatusBar({
  viewportReadout,
  ...rest
}: ViewportReadoutStatusBarProps) {
  const { bounds, rotation, magnification } = useViewportReadout(viewportReadout);
  return (
    <ViewerStatusBar
      {...rest}
      imageBounds={bounds}
      imageRotation={rotation}
      magnification={magnification}
    />
  );
}
