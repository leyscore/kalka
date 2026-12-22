import { pick } from 'es-toolkit/object'
import { isPlainObject } from 'es-toolkit/predicate'

import type { Effect, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { toFigmaEffect } from '#core/figma-api/effects'

import { pathName, placeTokens, tokenPath, tokenReference } from './paths'
import { KALKA_EXTENSION, kalkaExtension, type DesignToken, type DesignTokenIssue } from './types'
import { colorTokenValue, dimensionTokenValue, trimNumber } from './values'

/** The path of each variable's token, by the variable's id. */
export type TokenReferences = ReadonlyMap<string, readonly string[]>

/** A token with Kalka's own fields for it, added to those it has. */
function withKalkaFields(token: DesignToken, fields: Record<string, unknown>): DesignToken {
  const known = kalkaExtension(token.$extensions)
  const own = isPlainObject(known) ? { ...known, ...fields } : fields
  return { ...token, $extensions: { ...token.$extensions, [KALKA_EXTENSION]: own } }
}

/** Keeps in Kalka's extension a name the token's path does not spell, such as one with a `.`. */
export function withOriginalName(
  token: DesignToken,
  name: string,
  path: readonly string[]
): DesignToken {
  return pathName(path) === name ? token : withKalkaFields(token, { name })
}

// --- Typography ---

/** The fields of a text style a variable can set. */
export const TEXT_BINDINGS = ['fontFamily', 'fontSize', 'letterSpacing', 'lineHeight'] as const
export type TextBinding = (typeof TEXT_BINDINGS)[number]

/** Everything a text style sets. */
export const TEXT_STYLE_FIELDS = [
  'fontFamily',
  'fontWeight',
  'italic',
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'textDecoration',
  'textCase'
] as const satisfies ReadonlyArray<keyof SceneNode>

/** What browsers draw `line-height: normal` as, for text whose line height Figma calls auto. */
const AUTO_LINE_HEIGHT = 1.2

export type TypographyFields = Pick<
  SceneNode,
  'fontFamily' | 'fontSize' | 'fontWeight' | 'lineHeight' | 'letterSpacing'
>

/**
 * A typography token's value. A field a variable sets refers to the variable's token, apart from
 * line height, which DTCG only takes as a multiple of the font size.
 */
export function typographyValue(
  { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing }: TypographyFields,
  references: Partial<Record<TextBinding, string>>
) {
  const isAuto = lineHeight === null || fontSize <= 0
  return {
    fontFamily: references.fontFamily ?? fontFamily,
    fontSize: references.fontSize ?? dimensionTokenValue(fontSize),
    fontWeight,
    lineHeight: isAuto ? AUTO_LINE_HEIGHT : trimNumber(lineHeight / fontSize),
    letterSpacing: references.letterSpacing ?? dimensionTokenValue(letterSpacing)
  }
}

/** A text style as a token that also holds the style's exact fields, for Kalka to read back. */
function typographyToken(style: SceneNode, tokens: TokenReferences): DesignToken {
  const bindings: Partial<Record<TextBinding, string>> = {}
  for (const field of TEXT_BINDINGS) {
    const path = tokens.get(style.boundVariables[field] ?? '')
    if (path) bindings[field] = tokenReference(path)
  }
  const isBound = Object.keys(bindings).length > 0
  return withKalkaFields(
    { $type: 'typography', $value: typographyValue(style, bindings) },
    { text: pick(style, TEXT_STYLE_FIELDS), ...(isBound ? { bindings } : {}) }
  )
}

// --- Shadows ---

export function isVisibleShadow({ type, visible }: Effect): boolean {
  return visible && (type === 'DROP_SHADOW' || type === 'INNER_SHADOW')
}

/** A shadow token's value: one visible shadow, or a list of several; undefined without any. */
export function shadowTokenValue(effects: readonly Effect[]) {
  const shadows = effects.filter(isVisibleShadow).map(({ type, color, offset, radius, spread }) => {
    const value = {
      color: colorTokenValue(color),
      offsetX: dimensionTokenValue(offset.x),
      offsetY: dimensionTokenValue(offset.y),
      blur: dimensionTokenValue(radius),
      spread: dimensionTokenValue(spread)
    }
    return type === 'INNER_SHADOW' ? { ...value, inset: true } : value
  })
  return shadows.length > 1 ? shadows : shadows.at(0)
}

/** Whether a shadow token says all there is to an effect. */
function fitsShadowToken(effect: Effect): boolean {
  const { blendMode = 'NORMAL', showShadowBehindNode } = effect
  return isVisibleShadow(effect) && blendMode === 'NORMAL' && showShadowBehindNode !== true
}

/**
 * An effect style's visible shadows as a token, undefined when it has none. A style with effects
 * the token cannot hold, such as blurs, keeps them all in Kalka's extension, as plugins see them.
 */
function shadowToken({ effects }: SceneNode): DesignToken | undefined {
  const $value = shadowTokenValue(effects)
  if ($value === undefined) return undefined
  const token: DesignToken = { $type: 'shadow', $value }
  if (effects.every(fitsShadowToken)) return token
  return withKalkaFields(token, { effects: effects.map((effect) => toFigmaEffect(effect)) })
}

// --- Styles ---

/** The document's text and effect styles as tokens, each at the path its name spells. */
export function styleTokens(
  graph: SceneGraph,
  references: TokenReferences
): { tokens: Array<{ path: string[]; token: DesignToken }>; issues: DesignTokenIssue[] } {
  const issues: DesignTokenIssue[] = []
  const entries: Array<{ key: { name: string; token: DesignToken }; path: string[] }> = []
  for (const style of graph.nodesSetting('sharedStyleType')) {
    const { name, sharedStyleType: kind, source } = style
    if (source.id === null || (kind !== 'TEXT' && kind !== 'EFFECT')) continue
    const token = kind === 'TEXT' ? typographyToken(style, references) : shadowToken(style)
    if (token) entries.push({ key: { name, token }, path: tokenPath(name) })
    else issues.push({ kind: 'unsupported-effect', style: name })
  }
  const { placed, duplicates } = placeTokens(entries)
  for (const { name } of duplicates) {
    issues.push({ kind: 'duplicate-path', collection: 'Styles', token: name })
  }
  const tokens = Array.from(placed, ([{ name, token }, path]) => ({
    path,
    token: withOriginalName(token, name, path)
  }))
  return { tokens, issues }
}
