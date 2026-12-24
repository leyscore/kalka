import type { Effect, SceneNode } from '@kalka/scene-graph'

/** Layers whose fields the CSS table writes and reads back, each sitting in its parent. */
export type NodeType = 'FRAME' | 'RECTANGLE' | 'TEXT'

export interface Sample {
  name: string
  type?: NodeType
  fields: Partial<SceneNode>
  /** The parent the layer sits in, which decides how its CSS reads. */
  parent?: Partial<SceneNode>
}

const red = { r: 1, g: 0, b: 0, a: 1 }
const solid = (color = red) => ({ type: 'SOLID' as const, color, opacity: 1, visible: true })
/** An effect in black, as strong as `a`, that casts straight down if at all. */
const effect = (type: Effect['type'], { a = 0, y = 0, radius = 0 }): Effect => ({
  type,
  color: { r: 0, g: 0, b: 0, a },
  offset: { x: 0, y },
  radius,
  spread: 0,
  visible: true
})
const padding = (top: number, right: number, bottom: number, left: number) => ({
  paddingTop: top,
  paddingRight: right,
  paddingBottom: bottom,
  paddingLeft: left
})
const row = { layoutMode: 'HORIZONTAL' as const }

export const SAMPLES: Sample[] = [
  { name: 'fixed size', fields: { width: 120, height: 40 } },
  {
    name: 'hug on both axes',
    fields: { ...row, primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' }
  },
  {
    name: 'hug along a column, fixed across it',
    fields: {
      layoutMode: 'VERTICAL',
      width: 200,
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    }
  },
  {
    name: 'fill in a row',
    fields: { layoutGrow: 1, layoutAlignSelf: 'STRETCH', minWidth: null },
    parent: row
  },
  { name: 'free position', fields: { x: 10, y: 20, layoutPositioning: 'AUTO' }, parent: {} },
  {
    name: 'absolute in auto layout',
    fields: { x: 4, y: 8, layoutPositioning: 'ABSOLUTE' },
    parent: row
  },
  {
    name: 'absolute in auto layout, pinned right and bottom',
    fields: {
      x: 220,
      y: 150,
      width: 60,
      height: 30,
      layoutPositioning: 'ABSOLUTE',
      horizontalConstraint: 'MAX',
      verticalConstraint: 'MAX'
    },
    parent: { ...row, width: 300, height: 200 }
  },
  {
    name: 'absolute in auto layout, centred and stretched',
    fields: {
      x: 110,
      y: 20,
      width: 60,
      height: 150,
      layoutPositioning: 'ABSOLUTE',
      horizontalConstraint: 'CENTER',
      verticalConstraint: 'STRETCH'
    },
    parent: { ...row, width: 300, height: 200 }
  },
  {
    name: 'absolute in auto layout, scaled',
    fields: {
      x: 30,
      y: 50,
      width: 150,
      height: 40,
      layoutPositioning: 'ABSOLUTE',
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'SCALE'
    },
    parent: { ...row, width: 300, height: 200 }
  },
  {
    name: 'size constraints',
    fields: { minWidth: 50, maxWidth: 300, minHeight: 10, maxHeight: 90 }
  },
  { name: 'solid fill', fields: { fills: [solid()] } },
  {
    name: 'border in the layout',
    fields: {
      strokes: [{ ...solid(), weight: 2, align: 'INSIDE' }],
      strokeWeight: 2,
      strokeAlign: 'INSIDE',
      strokesIncludedInLayout: true
    }
  },
  {
    name: 'dashed outline',
    fields: {
      strokes: [{ ...solid(), weight: 1, align: 'INSIDE' }],
      strokeWeight: 1,
      strokeAlign: 'INSIDE',
      strokesIncludedInLayout: false,
      dashPattern: [3, 2]
    }
  },
  {
    name: 'border weights per side',
    fields: {
      strokes: [{ ...solid(), weight: 4, align: 'INSIDE' }],
      strokeWeight: 4,
      strokesIncludedInLayout: true,
      independentStrokeWeights: true,
      borderTopWeight: 1,
      borderRightWeight: 2,
      borderBottomWeight: 3,
      borderLeftWeight: 4
    }
  },
  {
    name: 'drop shadow and layer blur',
    fields: {
      effects: [
        effect('DROP_SHADOW', { a: 0.25, y: 4, radius: 8 }),
        effect('LAYER_BLUR', { radius: 6 })
      ]
    }
  },
  { name: 'opacity and blend mode', fields: { opacity: 0.5, blendMode: 'MULTIPLY' } },
  { name: 'one corner radius', fields: { cornerRadius: 8 } },
  {
    name: 'independent corners',
    fields: {
      independentCorners: true,
      topLeftRadius: 4,
      topRightRadius: 8,
      bottomRightRadius: 12,
      bottomLeftRadius: 16
    }
  },
  { name: 'clip content', fields: { clipsContent: true } },
  { name: 'rotation', fields: { rotation: 15 } },
  { name: 'right to left', fields: { layoutDirection: 'RTL' } },
  { name: 'left to right, whatever is around', fields: { layoutDirection: 'LTR' } },
  {
    name: 'column layout',
    fields: {
      layoutMode: 'VERTICAL',
      primaryAxisAlign: 'SPACE_BETWEEN',
      counterAxisAlign: 'CENTER',
      itemSpacing: 8,
      ...padding(1, 2, 3, 4)
    }
  },
  {
    name: 'wrapped row',
    fields: {
      ...row,
      layoutWrap: 'WRAP',
      primaryAxisAlign: 'MAX',
      counterAxisAlign: 'MIN',
      itemSpacing: 8,
      counterAxisSpacing: 12,
      ...padding(16, 16, 16, 16)
    }
  },
  {
    name: 'wrapped rows spread apart',
    fields: { ...row, layoutWrap: 'WRAP', counterAxisAlignContent: 'SPACE_BETWEEN' }
  },
  {
    name: 'text style',
    type: 'TEXT',
    fields: {
      fills: [solid()],
      fontFamily: 'Inter',
      fontSize: 18,
      fontWeight: 600,
      italic: true,
      lineHeight: 24,
      letterSpacing: 0.5,
      textAlignHorizontal: 'CENTER',
      textDecoration: 'UNDERLINE',
      textCase: 'UPPER',
      opacity: 0.8
    }
  },
  {
    name: 'text spaced as a percentage of its size',
    type: 'TEXT',
    fields: {
      fontSize: 20,
      lineHeight: 30,
      lineHeightUnit: 'PERCENT',
      letterSpacing: -0.4,
      letterSpacingUnit: 'PERCENT'
    }
  },
  {
    name: 'text centered in its box',
    type: 'TEXT',
    fields: { width: 240, height: 120, textAutoResize: 'NONE', textAlignVertical: 'CENTER' }
  },
  {
    name: 'text at the bottom of its box',
    type: 'TEXT',
    fields: { width: 240, height: 120, textAutoResize: 'NONE', textAlignVertical: 'BOTTOM' }
  },
  {
    name: 'auto-width text',
    type: 'TEXT',
    fields: { textAutoResize: 'WIDTH_AND_HEIGHT' }
  },
  {
    name: 'fixed-width text',
    type: 'TEXT',
    fields: { width: 240, textAutoResize: 'HEIGHT' }
  },
  {
    name: 'one truncated line',
    type: 'TEXT',
    fields: { width: 240, textAutoResize: 'HEIGHT', maxLines: 1, textTruncation: 'ENDING' }
  },
  {
    name: 'three clamped lines',
    type: 'TEXT',
    fields: { width: 240, textAutoResize: 'HEIGHT', maxLines: 3, textTruncation: 'ENDING' }
  }
]
