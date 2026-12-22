import { compact, uniq } from 'es-toolkit/array'

import type { Effect, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import { isFlex, paddings, solidFill } from './subject'

/** Layers in a few words each, in the vocabulary of the JSX the agent writes them with. */

/** The fill color, and the variable it comes from. */
function inkOf(layer: SceneNode, graph: SceneGraph): string | null {
  const fill = solidFill(layer)
  if (!fill) return null
  const hex = colorToHex(fill.color)
  const variableId = layer.boundVariables[`fills/${layer.fills.indexOf(fill)}/color`]
  if (!variableId) return hex
  return `${hex} (bound: ${graph.variables.get(variableId)?.name ?? 'variable'})`
}

function strokeOf({ strokes }: SceneNode): string | null {
  const shown = strokes.find((stroke) => stroke.visible)
  return shown
    ? `${colorToHex(shown.color)} ${Math.round(shown.weight * 100) / 100}px stroke`
    : null
}

const cornersOf = ({ cornerRadius }: SceneNode): string | null =>
  cornerRadius > 0 ? 'rounded' : null

const EFFECT_WORDS: Partial<Record<Effect['type'], string>> = {
  DROP_SHADOW: 'drop shadow',
  INNER_SHADOW: 'inner shadow',
  LAYER_BLUR: 'blurred',
  FOREGROUND_BLUR: 'blurred'
}

export function describeVisual(layer: SceneNode, graph: SceneGraph): string {
  const ink = inkOf(layer, graph)
  const effects = layer.effects.filter((effect) => effect.visible)
  const traits = compact([
    ink && `${ink} fill`,
    strokeOf(layer),
    cornersOf(layer),
    layer.clipsContent && 'clipped',
    ...effects.map(({ type }) => EFFECT_WORDS[type] ?? 'backdrop blur')
  ])
  return traits.join(', ') || 'no visual styles'
}

const alignmentWord = (alignment: string): string =>
  ({ MIN: 'start', MAX: 'end', SPACE_BETWEEN: 'between' })[alignment] ?? alignment.toLowerCase()

function paddingOf(layer: SceneNode): string | null {
  const sides = paddings(layer)
  if (sides.every((side) => side <= 0)) return null
  return uniq(sides).length === 1 ? `${sides[0]}px padding` : `padding ${sides.join('/')}`
}

export function describeLayout(layer: SceneNode): string | null {
  if (!isFlex(layer)) return null
  const { primaryAxisAlign: justify, counterAxisAlign: items } = layer
  const { primaryAxisSizing: main, counterAxisSizing: cross } = layer
  return compact([
    layer.layoutMode === 'HORIZONTAL' ? 'horizontal' : 'vertical',
    justify !== 'MIN' && `justify=${alignmentWord(justify)}`,
    items !== 'MIN' && `items=${alignmentWord(items)}`,
    layer.itemSpacing > 0 && `${layer.itemSpacing}px gap`,
    paddingOf(layer),
    main !== 'FIXED' && `${main.toLowerCase()} main`,
    cross !== 'FIXED' && `${cross.toLowerCase()} cross`,
    layer.layoutWrap === 'WRAP' && 'wrap'
  ]).join(', ')
}

function summarizeContainer(layer: SceneNode, graph: SceneGraph): string {
  const size = `${layer.width}×${layer.height}`
  const look = [inkOf(layer, graph), strokeOf(layer), cornersOf(layer)]
  return compact([size, ...look, describeLayout(layer)]).join(', ')
}

function weightWord(weight: number): string {
  if (weight < 500) return ''
  return weight < 700 ? ' medium' : ' bold'
}

const RESIZE_WORDS: Partial<Record<SceneNode['textAutoResize'], string>> = {
  HEIGHT: 'wraps',
  NONE: 'fixed-size'
}

function summarizeText(layer: SceneNode, graph: SceneGraph): string {
  const font = `${layer.fontSize}px ${layer.fontFamily}${weightWord(layer.fontWeight)}`
  return compact([
    `"${layer.text.slice(0, 60)}" ${font}`,
    inkOf(layer, graph),
    RESIZE_WORDS[layer.textAutoResize],
    layer.maxLines && layer.maxLines > 0 && `max ${layer.maxLines} lines`
  ]).join(', ')
}

export const summarize = (layer: SceneNode, graph: SceneGraph): string =>
  layer.type === 'TEXT' ? summarizeText(layer, graph) : summarizeContainer(layer, graph)
