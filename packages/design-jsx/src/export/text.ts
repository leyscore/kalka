import type { SceneNode } from '@kalka/scene-graph'
import { DEFAULT_FONT_FAMILY } from '@kalka/scene-graph/constants'
import { resolveNodeTextDirection } from '@kalka/scene-graph/text-direction'

import { flag, unless, type JSXProp } from './value'

const PLAIN_SIZE = 14
const PLAIN_WEIGHT = 400

/** The weights people call by name. */
const WEIGHT_NAMES: Partial<Record<number, string>> = { 500: 'medium', 700: 'bold' }

export function typographyProps(layer: SceneNode): JSXProp[] {
  const { fontFamily, fontWeight, maxLines } = layer
  return [
    ['size', unless(PLAIN_SIZE, layer.fontSize)],
    ['font', unless(DEFAULT_FONT_FAMILY, fontFamily) || undefined],
    ['weight', unless(PLAIN_WEIGHT, WEIGHT_NAMES[fontWeight] ?? fontWeight)],
    ['dir', resolveNodeTextDirection(layer) === 'RTL' ? 'rtl' : undefined],
    ['italic', flag(layer.italic)],
    ['textAlign', unless('left', layer.textAlignHorizontal.toLowerCase())],
    ['textAlignVertical', unless('top', layer.textAlignVertical.toLowerCase())],
    ['lineHeight', layer.lineHeight ?? undefined],
    ['letterSpacing', unless(0, layer.letterSpacing)],
    ['textDecoration', unless('none', layer.textDecoration.toLowerCase())],
    ['textCase', unless('original', layer.textCase.toLowerCase())],
    ['maxLines', maxLines ?? undefined],
    // A number of lines already says what happens past them.
    ['truncate', flag(layer.textTruncation === 'ENDING' && maxLines === null)]
  ]
}

const RESIZE_NAMES: Record<SceneNode['textAutoResize'], string> = {
  NONE: 'none',
  WIDTH_AND_HEIGHT: 'width',
  HEIGHT: 'height',
  TRUNCATE: 'truncate'
}

/**
 * How a text layer follows its content, when JSX would not work it out: text that is given a
 * width wraps and grows down, and other text grows wide.
 */
export function textResizeProp({ textAutoResize }: SceneNode, hasGivenWidth: boolean): JSXProp {
  const expected = hasGivenWidth ? 'HEIGHT' : 'WIDTH_AND_HEIGHT'
  const differs = textAutoResize !== expected
  return ['textAutoResize', differs ? RESIZE_NAMES[textAutoResize] : undefined]
}
