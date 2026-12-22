import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { Vector } from '@kalka/scene-graph'

const scaledVector = (value: Vector, factor: number): Vector => ({
  x: value.x * factor,
  y: value.y * factor
})

/** Lengths a text is spaced and underlined with; those in percent follow its size. */
function scaleSpacing(props: NodeChange, factor: number): void {
  for (const field of ['paragraphSpacing', 'paragraphIndent', 'listSpacing'] as const) {
    const value = props[field]
    if (value !== undefined) props[field] = value * factor
  }
  for (const field of ['lineHeight', 'letterSpacing'] as const) {
    const value = props[field]
    if (value?.units === 'PIXELS') props[field] = { ...value, value: value.value * factor }
  }
  for (const field of ['textDecorationThickness', 'textUnderlineOffset'] as const) {
    const length = props[field]
    if (length?.units === 'PIXELS' && length.value !== undefined)
      props[field] = { ...length, value: length.value * factor }
  }
}

/** Scale positional text data, not font identity or normalized glyph outlines. */
export function scaleTextLayout(props: NodeChange, factor: number): void {
  if (props.fontSize !== undefined) props.fontSize *= factor
  scaleSpacing(props, factor)
  if (props.textData?.styleOverrideTable) {
    props.textData = structuredClone(props.textData)
    for (const style of props.textData.styleOverrideTable ?? []) scaleTextLayout(style, factor)
  }
  if (!props.derivedTextData) return
  const derived = structuredClone(props.derivedTextData)
  if (derived.layoutSize) derived.layoutSize = scaledVector(derived.layoutSize, factor)
  if (derived.truncatedHeight !== undefined) derived.truncatedHeight *= factor
  for (const glyph of derived.glyphs ?? []) {
    glyph.position = scaledVector(glyph.position, factor)
    glyph.fontSize *= factor
  }
  for (const baseline of derived.baselines ?? []) {
    baseline.position = scaledVector(baseline.position, factor)
    baseline.width *= factor
    baseline.lineHeight *= factor
    baseline.lineAscent *= factor
    if (baseline.lineY !== undefined) baseline.lineY *= factor
  }
  props.derivedTextData = derived
}
