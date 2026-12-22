import type { Paragraph } from 'canvaskit-wasm'
import { isEqual, omitBy, pick } from 'es-toolkit'

import { textLayerName, type SceneNode, type StyleRun } from '@kalka/scene-graph'

/** What typing changes on a text layer, and the size it gives it. */
export type TypedText = Pick<SceneNode, 'text' | 'styleRuns' | 'listLines' | 'width' | 'height'>

/** The outlines of a text on a path and the curve they follow, which an edit sets anew. */
type PathLettering = Pick<
  SceneNode,
  'derivedTextGlyphs' | 'strokeGeometry' | 'textPathData' | 'textPathBox'
>

/** A text edit in progress: the layer, and what it held before. */
export interface TextEditSession {
  nodeId: string
  typed: TypedText
  /** Null when the text is not on a path. */
  lettering: PathLettering | null
}

export const typedText = (layer: SceneNode): TypedText =>
  structuredClone(pick(layer, ['text', 'styleRuns', 'listLines', 'width', 'height']))

export const pathLettering = (layer: SceneNode): PathLettering =>
  structuredClone(
    pick(layer, ['derivedTextGlyphs', 'strokeGeometry', 'textPathData', 'textPathBox'])
  )

export function startSession(layer: SceneNode): TextEditSession {
  return {
    nodeId: layer.id,
    typed: typedText(layer),
    lettering: layer.textPathData ? pathLettering(layer) : null
  }
}

/** The size a text that sizes itself takes from its paragraph, where that is another one. */
export function sizeFromParagraph(
  { textAutoResize, width, height }: SceneNode,
  paragraph: Paragraph | null
): Partial<Pick<SceneNode, 'width' | 'height'>> {
  if (!paragraph || !['WIDTH_AND_HEIGHT', 'HEIGHT'].includes(textAutoResize)) return {}
  const wanted = {
    width: textAutoResize === 'HEIGHT' ? width : Math.ceil(paragraph.getLongestLine()),
    height: Math.ceil(paragraph.getHeight())
  }
  return {
    ...(wanted.width > 0 && wanted.width !== width && { width: wanted.width }),
    ...(wanted.height > 0 && wanted.height !== height && { height: wanted.height })
  }
}

/** A run without the fields it leaves to its layer, however they are written. */
const ownStyle = ({ style, ...range }: StyleRun) => ({
  ...range,
  style: omitBy(style, (value, field) =>
    field === 'fills' ? isEqual(value, []) || value === undefined : value === undefined
  )
})

/** Whether an edit left a text as it was. */
export function isSameText(before: TypedText, after: TypedText): boolean {
  const comparable = (typed: TypedText) => ({ ...typed, styleRuns: typed.styleRuns.map(ownStyle) })
  return isEqual(comparable(before), comparable(after))
}

/**
 * The name a layer takes when its text changes from `before` to `after`. One named after its text,
 * as Figma's auto-renamed layers and a new text on a path are, follows it; one renamed by hand
 * keeps its name, and gets null here.
 */
export function followedTextName(layer: SceneNode, before: string, after: string): string | null {
  const followsText =
    layer.type === 'TEXT' && layer.autoRename && layer.name === textLayerName(before)
  const name = followsText ? textLayerName(after) : null
  return name && name !== layer.name ? name : null
}
