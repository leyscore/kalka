import { clamp } from 'es-toolkit/math'

/**
 * How far an export can shrink or grow a layer. Past these, the canvas it is drawn on takes more
 * memory than there is, so a scale is held to them wherever it comes in: from a field or a file.
 */
export const MIN_EXPORT_SCALE = 0.01
export const MAX_EXPORT_SCALE = 1024

export function clampExportScale(scale: number): number {
  return clamp(scale, MIN_EXPORT_SCALE, MAX_EXPORT_SCALE)
}

/** Whether a scale can be used as it is; a script that asks for another one is told so. */
export function isValidExportScale(scale: number): boolean {
  return clampExportScale(scale) === scale
}
