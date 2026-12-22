import type { BlendMode } from '../types'

/**
 * The CSS `mix-blend-mode` that draws a blend mode, which goes by the same name. Normal and
 * pass-through layers are not blended on their own, so they have none.
 */
export function cssBlendMode(mode: BlendMode): string | undefined {
  if (mode === 'NORMAL' || mode === 'PASS_THROUGH') return undefined
  return mode.toLowerCase().replaceAll('_', '-')
}
