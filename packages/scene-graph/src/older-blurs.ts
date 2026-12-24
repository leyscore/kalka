/** Effects whose `radius` is that of a blur, by the names layers and `.fig` records give them. */
const BLURRING = new Set<unknown>(['LAYER_BLUR', 'FOREGROUND_BLUR', 'BACKGROUND_BLUR', 'GLASS'])

/**
 * Doubles the radius of every blur in `value`, a layer's fields or a `.fig` record, and tells
 * whether there was one. Up to 0.2.4 Kalka drew blurs twice as strong as Figma: a file it saved
 * then keeps its look with twice the radius.
 */
export function doubleBlurRadii(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return false
  let found = false
  if (value instanceof Map || value instanceof Set || Array.isArray(value)) {
    for (const entry of value.values()) found = doubleBlurRadii(entry) || found
    return found
  }
  if ('type' in value && BLURRING.has(value.type)) {
    if ('radius' in value && typeof value.radius === 'number') value.radius *= 2
    if ('startRadius' in value && typeof value.startRadius === 'number') value.startRadius *= 2
    return true
  }
  for (const entry of Object.values(value)) found = doubleBlurRadii(entry) || found
  return found
}
