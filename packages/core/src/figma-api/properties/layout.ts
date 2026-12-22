import {
  layoutSizing,
  layoutSizingError,
  layoutSizingUpdates,
  type LayoutGrid,
  type LayoutMode,
  type LayoutSizing,
  type LayoutSizingAxis,
  type SceneNode
} from '@kalka/scene-graph'
import {
  AUTO_LAYOUT_GRID_COUNT,
  isAutoGridCount,
  layoutGridCount
} from '@kalka/scene-graph/layout-guides'

import { followed, stored, type PropertyTable, type Writable } from '#core/figma-api/property'

/** A guide in Figma's plugin shape, whether it was set that way or read from a file. */
function figmaLayoutGrid(grid: LayoutGrid): Readonly<LayoutGrid> {
  const visible = grid.visible ?? true
  const color = { ...(grid.color ?? { r: 1, g: 0, b: 0, a: 0.1 }) }
  if (grid.pattern === 'GRID')
    return Object.freeze({ pattern: 'GRID', sectionSize: grid.sectionSize ?? 10, visible, color })
  const rows = grid.pattern === 'ROWS' || (grid.pattern !== 'COLUMNS' && grid.axis === 'Y')
  const alignment = grid.alignment ?? grid.type ?? 'STRETCH'
  return Object.freeze({
    pattern: rows ? 'ROWS' : 'COLUMNS',
    alignment,
    gutterSize: grid.gutterSize ?? 0,
    count: layoutGridCount(grid) === AUTO_LAYOUT_GRID_COUNT ? null : layoutGridCount(grid),
    // A stretched guide's sections fill the frame, so Figma reports no section size for it.
    ...(alignment === 'STRETCH' ? {} : { sectionSize: grid.sectionSize ?? 0 }),
    offset: grid.offset ?? 0,
    visible,
    color
  })
}

/** How an auto layout sizes along one axis: Figma says `AUTO` where the layer stores `HUG`. */
function sizingMode(field: 'primaryAxisSizing' | 'counterAxisSizing'): Writable<string> {
  return {
    get: ({ node }) => (node[field] === 'HUG' ? 'AUTO' : node[field]),
    set(layer, mode) {
      if (mode !== 'AUTO' && mode !== 'FIXED') {
        throw new TypeError(`Invalid ${field}Mode: ${String(mode)}`)
      }
      layer.change({ [field]: mode === 'FIXED' ? 'FIXED' : 'HUG' })
    }
  }
}

const SIZINGS: readonly string[] = ['FIXED', 'HUG', 'FILL'] satisfies LayoutSizing[]

/** How a layer sizes along one axis of the canvas, whichever way its parent flows. */
function sizing(name: string, axis: LayoutSizingAxis): Writable<string> {
  return {
    get: ({ scene, node }) => layoutSizing(scene, node, axis),
    set(layer, value) {
      if (!SIZINGS.includes(value)) throw new TypeError(`Invalid ${name}: ${String(value)}`)
      const { scene, node } = layer
      const wanted = value as LayoutSizing
      const refusal = layoutSizingError(scene, node, wanted)
      if (refusal) throw new Error(`in set_${name}: ${refusal}`)
      layer.change(layoutSizingUpdates(scene, node, axis, wanted))
    }
  }
}

const CELL_PLACES = ['MIN', 'CENTER', 'MAX'] as const

export interface Constraints {
  horizontal: string
  vertical: string
}

export const layoutProperties = {
  layoutMode: {
    get: ({ node }): LayoutMode => node.layoutMode,
    set(layer, layoutMode: LayoutMode) {
      // A grid sizes to its tracks, so Figma fixes both axes; a flow keeps the sizing it had.
      const fixed = { primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' } as const
      layer.change({ layoutMode, ...(layoutMode === 'GRID' && fixed) })
    }
  },
  layoutDirection: {
    get: ({ node }): string => (node as Partial<SceneNode>).layoutDirection ?? 'AUTO',
    set: stored('layoutDirection').set
  },
  layoutWrap: stored('layoutWrap'),
  layoutPositioning: stored('layoutPositioning'),
  layoutGrow: stored('layoutGrow'),
  layoutAlign: {
    get: ({ node }): string => (node.layoutAlignSelf === 'AUTO' ? 'INHERIT' : node.layoutAlignSelf),
    set(layer, align: string) {
      const layoutAlignSelf = (align === 'INHERIT' ? 'AUTO' : align) as SceneNode['layoutAlignSelf']
      layer.change({ layoutAlignSelf })
    }
  },
  layoutSizingHorizontal: sizing('layoutSizingHorizontal', 'HORIZONTAL'),
  layoutSizingVertical: sizing('layoutSizingVertical', 'VERTICAL'),

  primaryAxisSizingMode: sizingMode('primaryAxisSizing'),
  primaryAxisAlignItems: stored('primaryAxisAlign'),
  itemSpacing: stored('itemSpacing'),
  counterAxisSizingMode: sizingMode('counterAxisSizing'),
  counterAxisAlignItems: stored('counterAxisAlign'),
  counterAxisAlignContent: followed(
    'counterAxisAlignContent',
    'stack-counter-align-content',
    stored('counterAxisAlignContent')
  ),
  counterAxisSpacing: stored('counterAxisSpacing'),
  itemReverseZIndex: stored('itemReverseZIndex'),
  strokesIncludedInLayout: stored('strokesIncludedInLayout'),

  paddingLeft: stored('paddingLeft'),
  paddingRight: stored('paddingRight'),
  paddingTop: stored('paddingTop'),
  paddingBottom: stored('paddingBottom'),

  gridChildHorizontalAlign: stored('gridChildHorizontalAlign'),
  // A grid child's vertical place in its cell is its `align-self`.
  gridChildVerticalAlign: {
    get: ({ node }): string =>
      CELL_PLACES.find((place) => place === node.layoutAlignSelf) ?? 'AUTO',
    set: stored('layoutAlignSelf').set
  },

  minWidth: stored('minWidth'),
  minHeight: stored('minHeight'),
  maxWidth: stored('maxWidth'),
  maxHeight: stored('maxHeight'),
  constraints: followed('constraints', 'vertical-constraint', {
    get: ({ node }): Constraints => ({
      horizontal: node.horizontalConstraint,
      vertical: node.verticalConstraint
    }),
    set: (layer, { horizontal, vertical }) =>
      layer.change({
        horizontalConstraint: horizontal as SceneNode['horizontalConstraint'],
        verticalConstraint: vertical as SceneNode['verticalConstraint']
      })
  }),

  // Figma's grids, as a frame's Layout guide section shows them.
  layoutGrids: {
    get: ({ node }): readonly LayoutGrid[] => Object.freeze(node.layoutGrids.map(figmaLayoutGrid)),
    set(layer, grids: readonly LayoutGrid[]) {
      if (!Array.isArray(grids)) throw new TypeError('layoutGrids must be an array')
      // An Auto count is stored as the archive stores it, so it survives copies and saves.
      const layoutGrids = structuredClone([...grids]).map((grid) =>
        isAutoGridCount(grid.count) ? { ...grid, count: AUTO_LAYOUT_GRID_COUNT } : grid
      )
      layer.change({ layoutGrids })
    }
  }
} satisfies PropertyTable
