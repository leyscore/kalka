import type { Effect, Fill, SceneGraph, SceneNode, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { effect, fade, INK, line, RED, solid } from './canvas/stage'

type Fields = Partial<SceneNode>
type Field = keyof SceneNode

/** What some fields of a layer hold, for a test to write out and compare with what comes back. */
export interface PropertyCase {
  name: string
  /** The fields to compare. */
  fields: Field[]
  /** Draws a tree on a page, with one layer called `SUBJECT` that has them; gives its root. */
  draw(graph: SceneGraph, pageId: string): SceneNode
}

const SUBJECT = 'Subject'
const SKY: Color = { r: 0, g: 0, b: 1, a: 1 }
const CLEAR: Color = { r: 0, g: 0, b: 0, a: 0 }
/** Exported colors have two digits for the alpha: this one is 33 exactly. */
const SHADE: Color = { r: 0, g: 0, b: 0, a: 0.2 }

const inside = (weight: number, extra: Partial<Stroke> = {}) =>
  line(SKY, weight, { align: 'INSIDE', ...extra })
const shadow = (type: Effect['type'], extra: Partial<Effect>) =>
  effect(type, { color: SHADE, ...extra })
const blur = (type: Effect['type'], radius: number) => effect(type, { color: CLEAR, radius })
/** A gradient turned a quarter. */
const downward: Partial<Fill> = {
  color: CLEAR,
  gradientTransform: { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 }
}

const root = (graph: SceneGraph, pageId: string, fields: Fields = {}) =>
  graph.createNode('FRAME', pageId, { name: 'Board', width: 300, height: 200, ...fields })
const layer = (graph: SceneGraph, parent: SceneNode, type: SceneNode['type'], fields: Fields) =>
  graph.createNode(type, parent.id, { width: 40, height: 30, ...fields })

/** One layer of this type in a plain frame, for each name what it has set. */
function alone(type: SceneNode['type'], cases: Record<string, Fields>): PropertyCase[] {
  return Object.entries(cases).map(([name, set]) => ({
    name,
    fields: Object.keys(set) as Field[],
    draw(graph, pageId) {
      const board = root(graph, pageId)
      layer(graph, board, type, { name: SUBJECT, ...set })
      return board
    }
  }))
}

const SHAPES = alone('RECTANGLE', {
  hidden: { visible: false },
  locked: { locked: true },
  'moved and turned': { x: 12, y: 34, rotation: 15 },
  'opacity and blend mode': { opacity: 0.5, blendMode: 'MULTIPLY' },
  'held at the right, stretched down': {
    horizontalConstraint: 'MAX',
    verticalConstraint: 'STRETCH'
  },
  'scaled across, centered down': {
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'CENTER'
  },
  // A layer whose corners differ has no radius of its own in Figma.
  'four corners and their smoothing': {
    independentCorners: true,
    cornerRadius: 0,
    topLeftRadius: 4,
    topRightRadius: 8,
    bottomLeftRadius: 16,
    bottomRightRadius: 12,
    cornerSmoothing: 0.6
  },
  'a mask by luminance': { isMask: true, maskType: 'LUMINANCE' }
})

const FILLS = alone('RECTANGLE', {
  'a color': { fills: [solid(RED)] },
  'a color made lighter by its fill': { fills: [solid(RED, { opacity: 0.5 })] },
  'a hidden fill under a blended one': {
    fills: [solid(RED, { visible: false }), solid(SKY, { opacity: 0.5, blendMode: 'SCREEN' })]
  },
  'a turned gradient': { fills: [fade(RED, SKY, downward)] },
  'a gradient to nothing': {
    fills: [fade(SHADE, CLEAR, { type: 'GRADIENT_RADIAL', color: CLEAR })]
  },
  'a picture': {
    fills: [solid(INK, { type: 'IMAGE', imageHash: 'abc123', imageScaleMode: 'FIT' })]
  }
})

const STROKES = alone('RECTANGLE', {
  'a stroke with all its options': {
    strokes: [inside(3, { align: 'OUTSIDE', cap: 'ROUND', join: 'BEVEL', dashPattern: [4, 2] })]
  },
  'a stroke made lighter': { strokes: [inside(1, { opacity: 0.5 })] },
  'a stroke over a hidden one': {
    strokes: [inside(2), line(RED, 1, { visible: false })]
  },
  'a stroke that ends as its layer says': {
    strokes: [inside(2)],
    strokeCap: 'ROUND',
    strokeJoin: 'BEVEL'
  },
  'a stroke that ends otherwise than its layer says': {
    strokes: [inside(1, { cap: 'SQUARE' })],
    strokeCap: 'ROUND'
  },
  'a stroke dashed as its layer says': { strokes: [inside(1)], dashPattern: [6, 3] },
  'a weight for each side': {
    strokes: [inside(1)],
    independentStrokeWeights: true,
    borderTopWeight: 0,
    borderRightWeight: 1,
    borderBottomWeight: 2,
    borderLeftWeight: 0
  }
})

const EFFECTS = alone('RECTANGLE', {
  'effects that have a short form': {
    effects: [shadow('DROP_SHADOW', { offset: { x: 0, y: 4 }, radius: 8 }), blur('LAYER_BLUR', 4)]
  },
  'effects that need every option': {
    effects: [
      shadow('INNER_SHADOW', { offset: { x: 1, y: 2 }, radius: 3 }),
      shadow('DROP_SHADOW', { offset: { x: 0, y: 8 }, radius: 16, spread: 4, visible: false }),
      blur('BACKGROUND_BLUR', 12)
    ]
  }
})

const FRAMES = alone('FRAME', {
  'clipped content': { clipsContent: true },
  'limits to its size': { minWidth: 20, maxWidth: 400, minHeight: 10, maxHeight: 300 },
  'limits to a width its content decides': {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    minWidth: 40,
    maxWidth: 400
  }
})

const TEXTS = alone('TEXT', {
  'the style of a text': {
    text: 'Hello',
    fontSize: 20,
    fontWeight: 700,
    italic: true,
    lineHeight: 28,
    letterSpacing: 1,
    textCase: 'UPPER',
    textDecoration: 'UNDERLINE',
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'BOTTOM',
    textAutoResize: 'NONE'
  },
  'a text that wraps': { text: 'Wrapped', textAutoResize: 'HEIGHT' },
  'a text as large as its words': { text: 'Hug', textAutoResize: 'WIDTH_AND_HEIGHT' },
  'a text cut short': { text: 'Clipped', textAutoResize: 'TRUNCATE', textTruncation: 'ENDING' }
})

const ROW: Fields = {
  layoutMode: 'HORIZONTAL',
  itemSpacing: 12,
  paddingTop: 4,
  paddingBottom: 4,
  paddingLeft: 8,
  paddingRight: 8,
  primaryAxisAlign: 'SPACE_BETWEEN',
  counterAxisAlign: 'CENTER',
  width: 300,
  height: 200
}

/** The properties that take more than a layer to show. */
const TREES: PropertyCase[] = [
  {
    name: 'the layout of a row',
    fields: Object.keys(ROW) as Field[],
    draw(graph, pageId) {
      const sizing: Fields = { primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' }
      const row = root(graph, pageId, { name: SUBJECT, ...ROW, ...sizing })
      layer(graph, row, 'RECTANGLE', { name: 'Item' })
      return row
    }
  },
  {
    name: 'a layer that a column leaves where it is',
    fields: ['layoutPositioning', 'x', 'y', 'horizontalConstraint'],
    draw(graph, pageId) {
      const column = root(graph, pageId, { layoutMode: 'VERTICAL', itemSpacing: 8 })
      layer(graph, column, 'RECTANGLE', { name: 'Item' })
      layer(graph, column, 'RECTANGLE', {
        name: SUBJECT,
        layoutPositioning: 'ABSOLUTE',
        horizontalConstraint: 'MAX',
        x: 10,
        y: 20
      })
      return column
    }
  },
  {
    name: 'the variables of a fill and of a gap',
    fields: ['boundVariables'],
    draw(graph, pageId) {
      const { id: tokens } = graph.createCollection('Tokens')
      const column = root(graph, pageId, {
        name: SUBJECT,
        layoutMode: 'VERTICAL',
        itemSpacing: 16,
        fills: [solid(RED)]
      })
      const brand = graph.createVariable('Brand', 'COLOR', tokens, RED)
      const gap = graph.createVariable('Gap', 'FLOAT', tokens, 16)
      graph.bindVariable(column.id, 'fills/0/color', brand.id)
      graph.bindVariable(column.id, 'itemSpacing', gap.id)
      return column
    }
  }
]

/** The properties that design JSX writes. Its round trip and the patches of a diff share them. */
export const PROPERTY_CASES: PropertyCase[] = [
  ...SHAPES,
  ...FILLS,
  ...STROKES,
  ...EFFECTS,
  ...FRAMES,
  ...alone('STAR', { 'the points of a star': { pointCount: 7, starInnerRadius: 0.5 } }),
  ...TEXTS,
  ...TREES
]

/** The layer a case is about, in the tree it drew or in a copy of that tree. */
export function subjectOf(graph: SceneGraph, rootId: string): SceneNode {
  const layers = [graph.getNode(rootId), ...graph.getChildren(rootId)]
  const subject = layers.find((node) => node?.name === SUBJECT)
  if (!subject) throw new Error(`Nothing is called ${SUBJECT} in ${rootId}`)
  return subject
}
