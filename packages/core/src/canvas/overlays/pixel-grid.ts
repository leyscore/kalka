/** Device pixels one document pixel must cover before Figma shows the pixel grid: 800% at 1×. */
export const PIXEL_GRID_MIN_DEVICE_PIXELS = 8

/** Whether the grid shows at this zoom and pixel density. */
export function pixelGridVisible(zoom: number, dpr: number): boolean {
  return zoom * dpr >= PIXEL_GRID_MIN_DEVICE_PIXELS
}
