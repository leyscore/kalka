import type { VariableScope, VariableType } from '@kalka/scene-graph'

/**
 * The fields a variable of each type can be limited to, as Figma lists them, with the message
 * that names each. A token's scopes also decide its Tailwind namespace.
 */
export const TOKEN_SCOPES = {
  COLOR: [
    { scope: 'ALL_FILLS', label: 'scopeAllFills' },
    { scope: 'FRAME_FILL', label: 'scopeFrameFill' },
    { scope: 'SHAPE_FILL', label: 'scopeShapeFill' },
    { scope: 'TEXT_FILL', label: 'scopeTextFill' },
    { scope: 'STROKE', label: 'scopeStroke' },
    { scope: 'EFFECT_COLOR', label: 'scopeEffectColor' }
  ],
  FLOAT: [
    { scope: 'CORNER_RADIUS', label: 'scopeCornerRadius' },
    { scope: 'WIDTH_HEIGHT', label: 'scopeWidthHeight' },
    { scope: 'GAP', label: 'scopeGap' },
    { scope: 'STROKE_FLOAT', label: 'scopeStrokeFloat' },
    { scope: 'OPACITY', label: 'scopeOpacity' },
    { scope: 'EFFECT_FLOAT', label: 'scopeEffectFloat' },
    { scope: 'FONT_STYLE', label: 'scopeFontStyle' },
    { scope: 'FONT_SIZE', label: 'scopeFontSize' },
    { scope: 'LINE_HEIGHT', label: 'scopeLineHeight' },
    { scope: 'LETTER_SPACING', label: 'scopeLetterSpacing' },
    { scope: 'PARAGRAPH_SPACING', label: 'scopeParagraphSpacing' },
    { scope: 'PARAGRAPH_INDENT', label: 'scopeParagraphIndent' }
  ],
  STRING: [
    { scope: 'TEXT_CONTENT', label: 'scopeTextContent' },
    { scope: 'FONT_FAMILY', label: 'scopeFontFamily' },
    { scope: 'FONT_STYLE', label: 'scopeFontStyle' }
  ],
  BOOLEAN: []
} as const satisfies Record<VariableType, ReadonlyArray<{ scope: VariableScope; label: string }>>

/** A field a variable can be limited to, whichever its type. */
export type TokenScope = (typeof TOKEN_SCOPES)[VariableType][number]

/** The places a variable is most often limited to; the others are finer, or rarer. */
const USUAL: ReadonlySet<VariableScope> = new Set<VariableScope>([
  'ALL_FILLS',
  'TEXT_FILL',
  'STROKE',
  'CORNER_RADIUS',
  'WIDTH_HEIGHT',
  'GAP',
  'FONT_SIZE',
  'FONT_FAMILY',
  'TEXT_CONTENT'
])

/** The fields to offer first for a type: the usual ones, and any a token already has. */
export function offeredScopes(
  type: VariableType,
  chosen: readonly VariableScope[] = []
): TokenScope[] {
  const all: readonly TokenScope[] = TOKEN_SCOPES[type]
  return all.filter(({ scope }) => USUAL.has(scope) || chosen.includes(scope))
}

/** A token's scopes with one more or one less; none left means every field again. */
export function withScope(
  scopes: readonly VariableScope[] | undefined,
  scope: VariableScope,
  included: boolean
): VariableScope[] | undefined {
  const kept = (scopes ?? []).filter((other) => other !== 'ALL_SCOPES' && other !== scope)
  if (included) kept.push(scope)
  return kept.length === 0 ? undefined : kept
}
