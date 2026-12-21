/** Figma shows its pixel grid once a pixel of the design covers eight of the screen's. */
const MIN_SCREEN_PIXELS = 8

/** Whether the pixel grid shows at this zoom, on a screen with `dpr` device pixels per pixel. */
export const pixelGridVisible = (zoom: number, dpr: number): boolean =>
  zoom * dpr >= MIN_SCREEN_PIXELS
