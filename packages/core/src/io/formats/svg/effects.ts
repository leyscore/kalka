import type { Effect, SceneNode } from '@kalka/scene-graph'

import type { SVGDrawing } from './drawing'
import { svg, type SVGNode } from './node'
import { round } from './paths'
import { boxElement } from './shapes'

/** CSS and SVG measure a blur by its standard deviation, half the radius designers set. */
const deviation = (radius: number) => round(radius / 2)

const shift = ({ offset }: Effect) => ({ dx: round(offset.x), dy: round(offset.y) })

function flood({ color }: Effect, drawing: SVGDrawing) {
  return { 'flood-color': drawing.color(color), 'flood-opacity': round(color.a) }
}

/**
 * A shadow inside the layer, which SVG has no primitive for: what the blurred, moved outline
 * leaves of the layer, in the shadow's color, over the layer. `scope` starts the names of the
 * steps in between.
 */
function innerShadow(effect: Effect, scope: string, drawing: SVGDrawing): SVGNode[] {
  const blurred = `${scope}_blur`
  const moved = `${scope}_off`
  const uncovered = `${scope}_inv`
  const shadow = `${scope}_shadow`
  const stdDeviation = deviation(effect.radius)
  return [
    svg('feGaussianBlur', { in: 'SourceAlpha', stdDeviation, result: blurred }),
    svg('feOffset', { ...shift(effect), result: moved }),
    svg('feComposite', { in: 'SourceAlpha', in2: moved, operator: 'out', result: uncovered }),
    svg('feFlood', flood(effect, drawing)),
    svg('feComposite', { in2: uncovered, operator: 'in', result: shadow }),
    svg('feComposite', { in: shadow, in2: 'SourceGraphic', operator: 'over' })
  ]
}

function filterSteps(effect: Effect, id: string, drawing: SVGDrawing): SVGNode[] {
  const stdDeviation = deviation(effect.radius)
  switch (effect.type) {
    case 'DROP_SHADOW': {
      const attrs = { ...shift(effect), stdDeviation, ...flood(effect, drawing) }
      return [svg('feDropShadow', attrs)]
    }
    case 'INNER_SHADOW':
      return innerShadow(effect, `${id}_is`, drawing)
    case 'LAYER_BLUR':
    case 'FOREGROUND_BLUR':
      return [svg('feGaussianBlur', { stdDeviation })]
    default:
      return []
  }
}

const isBackdrop = (effect: Effect) => effect.type === 'BACKGROUND_BLUR'

/** A layer's shadows and blurs as one filter, referenced by the `url()` this returns. */
export function effectsFilter(effects: readonly Effect[], drawing: SVGDrawing): string | undefined {
  const applied = effects.filter((effect) => effect.visible && !isBackdrop(effect))
  if (applied.length === 0) return undefined
  const id = drawing.nextId('fx')
  const steps = applied.flatMap((effect) => filterSteps(effect, id, drawing))
  return steps.length > 0 ? drawing.define(svg('filter', { id }, ...steps)) : undefined
}

/**
 * A background blur as Figma's SVG export draws one: an HTML box under the layer whose CSS
 * `backdrop-filter` blurs what lies behind it, clipped to the layer's outline. SVG filters cannot
 * read what lies behind a layer.
 */
export function backdropBlur(node: SceneNode, drawing: SVGDrawing): SVGNode | null {
  let blur = 0
  for (const effect of node.effects) {
    if (effect.visible && isBackdrop(effect)) blur = Math.max(blur, effect.radius)
  }
  if (blur <= 0) return null
  const pad = round(blur)
  const id = drawing.nextId('bgblur')
  const clip = drawing.define(
    svg('clipPath', { id, transform: `translate(${pad} ${pad})` }, boxElement(node, {}))
  )
  const style = [
    `backdrop-filter:blur(${deviation(blur)}px)`,
    `clip-path:${clip}`,
    'height:100%',
    'width:100%'
  ].join(';')
  return svg(
    'foreignObject',
    {
      x: -pad,
      y: -pad,
      width: round(node.width + pad * 2),
      height: round(node.height + pad * 2)
    },
    svg('div', { xmlns: 'http://www.w3.org/1999/xhtml', style })
  )
}
