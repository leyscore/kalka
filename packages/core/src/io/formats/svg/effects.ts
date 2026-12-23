import { sumBy } from 'es-toolkit/math'

import type { Effect, SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import { computeDescendantVisualBounds, Extent } from '@kalka/scene-graph/geometry'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect } from '@kalka/scene-graph/primitives'

import type { SVGDrawing } from './drawing'
import { renderSVGNode, svg, type SVGNode } from './node'
import { round } from './paths'
import { boxElement } from './shapes'

/** CSS and SVG measure a blur by its standard deviation, half the radius designers set. */
const deviation = (radius: number) => round(radius / 2)

/** How many standard deviations away from an edge a blur has faded. */
const FADED_AFTER = 3

/** Names of the steps every filter starts from. */
const OUTLINE = 'outline'
const DRAWN = 'drawn'

const isBackdrop = ({ type }: Effect) => type === 'BACKGROUND_BLUR'
const isBlur = ({ type }: Effect) => type === 'LAYER_BLUR' || type === 'FOREGROUND_BLUR'

/** Whether a layer has fills and light goes through every one of them. */
function isTranslucent({ fills }: SceneNode): boolean {
  const drawn = fills.filter(({ visible }) => visible)
  return (
    drawn.length > 0 &&
    drawn.every(({ type, color, opacity, gradientStops = [] }) => {
      if (opacity < 1) return true
      return type === 'SOLID' ? color.a < 1 : gradientStops.some((stop) => stop.color.a < 1)
    })
  )
}

/** The outline grown, or shrunk, by `amount`, blurred and moved as `effect` says. */
function castOutline(effect: Effect, amount: number, result: string): SVGNode[] {
  const { offset, radius } = effect
  const steps: SVGNode[] = []
  let from = OUTLINE
  if (amount !== 0) {
    from = `${result}Spread`
    const operator = amount > 0 ? 'dilate' : 'erode'
    steps.push(
      svg('feMorphology', { in: OUTLINE, operator, radius: round(Math.abs(amount)), result: from })
    )
  }
  return [
    ...steps,
    svg('feOffset', { in: from, dx: round(offset.x), dy: round(offset.y) }),
    svg('feGaussianBlur', { stdDeviation: deviation(radius), result })
  ]
}

/** The shadow's color where the step `within` has something, less what `without` covers. */
function shade(
  { color }: Effect,
  within: string,
  without: string | null,
  result: string,
  drawing: SVGDrawing
): SVGNode[] {
  const flood = {
    'flood-color': drawing.color({ ...color, a: 1 }),
    'flood-opacity': round(color.a),
    result: `${result}Color`
  }
  const cut = `${result}Cut`
  return [
    ...(without
      ? [svg('feComposite', { in: within, in2: without, operator: 'out', result: cut })]
      : []),
    svg('feFlood', flood),
    svg('feComposite', { in2: without ? cut : within, operator: 'in', result })
  ]
}

/** Steps drawn over each other, the first at the bottom. */
function stacked(layers: readonly string[], result: string): SVGNode {
  return svg('feMerge', { result }, ...layers.map((step) => svg('feMergeNode', { in: step })))
}

/**
 * The layer with its shadows, as `DRAWN`. Each is cast by the layer's outline and by no other
 * shadow; the first of the list is on top, as in `box-shadow`. A translucent layer casts them as
 * if it were opaque, and one behind a translucent box does not show through it.
 */
function shadowSteps(node: SceneNode, effects: readonly Effect[], drawing: SVGDrawing): SVGNode[] {
  const translucent = isTranslucent(node)
  const hidden = translucent && node.type !== 'TEXT' ? OUTLINE : null
  const steps: SVGNode[] = []
  const behind: string[] = []
  const inside: string[] = []
  for (const [index, effect] of effects.entries()) {
    const cast = `cast${index}`
    const shadow = `shadow${index}`
    if (effect.type === 'DROP_SHADOW') {
      steps.push(...castOutline(effect, effect.spread, cast))
      steps.push(...shade(effect, cast, hidden, shadow, drawing))
      behind.unshift(shadow)
    } else if (effect.type === 'INNER_SHADOW') {
      steps.push(...castOutline(effect, -effect.spread, cast))
      steps.push(...shade(effect, OUTLINE, cast, shadow, drawing))
      inside.unshift(shadow)
    }
  }
  if (steps.length === 0) return []
  // Turns any alpha into all of it.
  const values = `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${translucent ? 255 : 1} 0`
  return [
    svg('feColorMatrix', { in: 'SourceAlpha', type: 'matrix', values, result: OUTLINE }),
    ...steps,
    stacked([...behind, 'SourceGraphic', ...inside], DRAWN)
  ]
}

/** Opaque where a progressive blur ends and clear where it starts, over all of `area`. */
function blurRamp(effect: Effect, node: SceneNode, area: Rect): string {
  const { startOffset: from = { x: 0.5, y: 0 }, endOffset: to = { x: 0.5, y: 1 } } = effect
  const line = {
    x1: round(from.x * node.width),
    y1: round(from.y * node.height),
    x2: round(to.x * node.width),
    y2: round(to.y * node.height)
  }
  const { x, y, width, height } = area
  const image = svg(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width,
      height,
      viewBox: `${x} ${y} ${width} ${height}`
    },
    svg(
      'linearGradient',
      { id: 'r', gradientUnits: 'userSpaceOnUse', ...line },
      svg('stop', { offset: 0, 'stop-color': '#FFFFFF', 'stop-opacity': 0 }),
      svg('stop', { offset: 1, 'stop-color': '#FFFFFF' })
    ),
    svg('rect', { ...area, fill: 'url(#r)' })
  )
  return `data:image/svg+xml,${encodeURIComponent(renderSVGNode(image))}`
}

/** What the step `from` shows, blurred; `index` tells the steps of one blur from another's. */
function blurSteps(
  effect: Effect,
  { from, index, node, area }: { from: string; index: number; node: SceneNode; area: Rect }
): SVGNode[] {
  const result = `blur${index}`
  const blurred = (radius: number, name: string) =>
    svg('feGaussianBlur', { in: from, stdDeviation: deviation(radius), result: name })
  if (effect.blurType !== 'PROGRESSIVE') return [blurred(effect.radius, result)]
  const [weak, strong, ramp] = ['Weak', 'Strong', 'Ramp'].map((part) => `${result}${part}`)
  return [
    blurred(effect.startRadius ?? 0, weak),
    blurred(effect.radius, strong),
    svg('feImage', {
      href: blurRamp(effect, node, area),
      ...area,
      preserveAspectRatio: 'none',
      result: ramp
    }),
    svg('feComposite', { in: strong, in2: ramp, operator: 'in', result: `${strong}Part` }),
    svg('feComposite', { in: weak, in2: ramp, operator: 'out', result: `${weak}Part` }),
    svg('feComposite', {
      in: `${strong}Part`,
      in2: `${weak}Part`,
      operator: 'arithmetic',
      k2: 1,
      k3: 1,
      result
    })
  ]
}

/** Where a layer with everything in it draws, in its own coordinates and before its effects. */
function drawnArea(node: SceneNode, { graph }: SVGDrawing): Extent {
  const area = new Extent()
  area.addEdges(0, 0, node.width, node.height)
  const drawn = computeDescendantVisualBounds(
    [node.id],
    (id) => graph.getNode(id),
    (id) => graph.getAbsolutePosition(id)
  )
  const own = graph.getNode(node.id)
  const toLayer = own && Matrix.invert(getWorldMatrix(own, graph))
  if (!drawn || !toLayer) return area
  for (const x of [drawn.minX, drawn.maxX])
    for (const y of [drawn.minY, drawn.maxY]) {
      const corner = Matrix.mapPoint(toLayer, { x, y })
      area.addPoint(corner.x, corner.y)
    }
  return area
}

/** The area a layer's filter works on: what it draws, and as far as its effects reach from it. */
function filterArea(node: SceneNode, effects: readonly Effect[], drawing: SVGDrawing): Rect {
  const reach = sumBy(effects, ({ radius, startRadius = 0, spread, offset }) => {
    const moved = Math.max(Math.abs(offset.x), Math.abs(offset.y))
    return (Math.max(radius, startRadius) / 2) * FADED_AFTER + Math.max(0, spread) + moved
  })
  const { minX, minY, maxX, maxY } = drawnArea(node, drawing).toBounds()
  const left = Math.floor(minX - reach)
  const top = Math.floor(minY - reach)
  const width = Math.max(1, Math.ceil(maxX + reach) - left)
  return { x: left, y: top, width, height: Math.max(1, Math.ceil(maxY + reach) - top) }
}

/** A layer's shadows and blurs as one filter, referenced by the `url()` this returns. */
export function effectsFilter(node: SceneNode, drawing: SVGDrawing): string | undefined {
  const applied = node.effects.filter((effect) => effect.visible && !isBackdrop(effect))
  const steps = shadowSteps(node, applied, drawing)
  let from = steps.length > 0 ? DRAWN : 'SourceGraphic'
  const blurs = applied.filter(isBlur)
  if (steps.length === 0 && blurs.length === 0) return undefined

  const area = filterArea(node, applied, drawing)
  for (const [index, effect] of blurs.entries()) {
    steps.push(...blurSteps(effect, { from, index, node, area }))
    from = `blur${index}`
  }
  const units = { filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }
  return drawing.define(svg('filter', { id: drawing.nextId('fx'), ...area, ...units }, ...steps))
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
