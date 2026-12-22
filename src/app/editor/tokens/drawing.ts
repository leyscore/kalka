import type { Variable } from '@kalka/scene-graph'

/** What a value can be drawn as: a bar, a corner, letters at a size, letters in a font. */
export type DrawingKind = 'length' | 'radius' | 'size' | 'family'

export interface TokenDrawing {
  kind: DrawingKind
  /** The CSS the drawing takes: a length, or the name of a font. */
  css: string
}

/** The most a drawing takes of its row, in pixels. */
const LARGEST = { length: 56, radius: 16, size: 24 } as const

/** Where a number goes says what it is; a unit of time or angle is not a size at all. */
function numberKind({ scopes = [], unit }: Variable): keyof typeof LARGEST | undefined {
  if (unit === 'ms' || unit === 's' || unit === 'deg' || unit === '%') return undefined
  if (scopes.includes('CORNER_RADIUS')) return 'radius'
  if (scopes.includes('FONT_SIZE')) return 'size'
  return scopes.includes('GAP') || scopes.includes('WIDTH_HEIGHT') ? 'length' : undefined
}

/** How a token's value in a mode is drawn, or nothing for what has no shape of its own. */
export function tokenDrawing(token: Variable, modeId: string): TokenDrawing | undefined {
  const value = token.valuesByMode[modeId]
  if (typeof value === 'string')
    return value && token.scopes?.includes('FONT_FAMILY')
      ? { kind: 'family', css: JSON.stringify(value) }
      : undefined
  const kind = typeof value === 'number' ? numberKind(token) : undefined
  if (kind === undefined || typeof value !== 'number' || value < 0) return undefined
  return { kind, css: `${Math.min(value, LARGEST[kind])}px` }
}
