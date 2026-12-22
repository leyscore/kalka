import { pick } from 'es-toolkit/object'

import {
  fitEnclosingGroups,
  redoGroupFit,
  slotPropertyId,
  slotScope,
  undoGroupFit,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { groupFitOptions } from '#core/canvas/boolean'
import { CORNER_RADII } from '#core/constants/box-fields'
import { drawingHolding } from '#core/editor/page-elements/drawings'
import type { EditorContext } from '#core/editor/types'

import { editLayersIn } from './selection'

/** The types Figma's layer type menu switches between. */
export type LayerType = 'FRAME' | 'GROUP' | 'SECTION'

const keysOf = <T extends object>(fields: T) => Object.keys(fields) as (keyof T)[]

const SWITCHABLE = new Set<SceneNode['type']>(['FRAME', 'GROUP', 'SECTION'])

/** A group, which lacks most of what a frame has. */
const BARE_GROUP = {
  type: 'GROUP',
  independentCorners: false,
  cornerRadius: 0,
  ...Object.fromEntries(CORNER_RADII.map((corner) => [corner, 0])),
  fills: [],
  fillStyleId: null,
  strokes: [],
  strokeStyleId: null,
  layoutGrids: [],
  gridStyleId: null,
  clipsContent: false,
  layoutMode: 'NONE'
} satisfies Partial<SceneNode>

/** A section, which lacks some of what a frame or group has. */
const PLAIN_SECTION = {
  type: 'SECTION',
  opacity: 1,
  effects: [],
  effectStyleId: null,
  clipsContent: false,
  layoutMode: 'NONE',
  strokeWeight: 1
} satisfies Partial<SceneNode>

/**
 * The types a layer can switch to from Figma's layer type menu (Figma desktop 126): a section
 * sits on the page or in a section, a group needs layers, a section never becomes a group, and
 * one holding a section never becomes a frame. A slot stays a frame, and the locked part of an
 * instance has the types of its component.
 */
export function layerTypeOptions(graph: SceneGraph, node: SceneNode): Record<LayerType, boolean> {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  const topLevel = parent?.type === 'CANVAS' || parent?.type === 'SECTION'
  // A frame cannot hold a section, so a section holding one stays a section.
  const holdsSection = node.childIds.some((id) => graph.getNode(id)?.type === 'SECTION')
  const isLocked = parent !== undefined && slotScope(graph, parent.id).kind === 'locked'
  // An SVG of a page stays one, with groups in it and nothing else.
  const isFixed = isLocked || drawingHolding(graph, node.id) !== null
  const isSlot = !!slotPropertyId(node)
  return {
    FRAME: !isFixed && !holdsSection,
    GROUP: !isFixed && !isSlot && node.type !== 'SECTION' && node.childIds.length > 0,
    SECTION: !isFixed && !isSlot && topLevel
  }
}

export function createLayerTypeActions(ctx: EditorContext) {
  /** Makes a layer `changed` as one undo step, which puts back what it was in those fields. */
  function convert(layer: SceneNode, changed: Partial<SceneNode> & { type: LayerType }) {
    const { graph, undo } = ctx
    const { id } = layer
    const original = structuredClone(pick(layer, keysOf(changed)))
    const become = (fields: Partial<SceneNode>) => graph.updateNode(id, structuredClone(fields))
    become(changed)
    // A group spans its layers, so one the frame clipped now widens it.
    const fit =
      changed.type === 'GROUP'
        ? fitEnclosingGroups(graph, [id], groupFitOptions(ctx.getRenderer(), graph))
        : null
    ctx.runLayoutForNode(id)
    undo.push({
      label: `Convert to ${changed.type.toLowerCase()}`,
      forward: () => {
        become(changed)
        if (fit) redoGroupFit(ctx.graph, fit)
        ctx.runLayoutForNode(id)
      },
      inverse: () => {
        if (fit) undoGroupFit(ctx.graph, fit)
        become(original)
        ctx.runLayoutForNode(id)
      }
    })
  }

  /** What a layer has to change to be of a type; the rest stays, its id and layers included. */
  const CHANGES = {
    /** A group has no fill, and the frame clips to the bounds its layers already fill. */
    FRAME: () => ({ type: 'FRAME', clipsContent: true }),
    GROUP: () => BARE_GROUP,
    /** Its layers stay where they are, auto layout included; its strokes are 1 px. */
    SECTION: ({ strokes }) => ({
      ...PLAIN_SECTION,
      strokes: strokes.map((stroke) => ({ ...stroke, weight: 1 }))
    })
  } satisfies Record<LayerType, (layer: SceneNode) => Partial<SceneNode>>

  return {
    /** Switches a layer to another type in place, as Figma's layer type menu does. */
    convertLayerType(nodeId: string, type: LayerType) {
      const layer = ctx.graph.getNode(nodeId)
      if (!layer?.parentId || !SWITCHABLE.has(layer.type) || layer.type === type) return
      if (!layerTypeOptions(ctx.graph, layer)[type]) return
      const label = `Convert to ${type.toLowerCase()}`
      editLayersIn(ctx, layer.parentId, label, () =>
        convert(layer, { ...CHANGES[type](layer), type })
      )
    }
  }
}
