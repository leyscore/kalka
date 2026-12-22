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
import { drawingHolding } from '#core/editor/page-elements/drawings'
import type { EditorContext } from '#core/editor/types'

import { editLayersIn } from './selection'

/** The types Figma's layer type menu switches between. */
export type LayerType = 'FRAME' | 'GROUP' | 'SECTION'

const SWITCHABLE = new Set<SceneNode['type']>(['FRAME', 'GROUP', 'SECTION'])

/** What a frame has and a group does not, restored when the change to a group is undone. */
const FRAME_ONLY_FIELDS = [
  'type',
  'fills',
  'strokes',
  'cornerRadius',
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius',
  'independentCorners',
  'layoutMode',
  'clipsContent',
  'layoutGrids',
  'fillStyleId',
  'strokeStyleId',
  'gridStyleId'
] as const

/** What a frame or group has and a section does not, restored when the change is undone. */
const NON_SECTION_FIELDS = [
  'type',
  'opacity',
  'effects',
  'effectStyleId',
  'clipsContent',
  'layoutMode',
  'strokeWeight',
  'strokes'
] as const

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
  function pushChange(
    label: string,
    nodeId: string,
    before: Partial<SceneNode>,
    after: Partial<SceneNode>
  ) {
    const apply = (changes: Partial<SceneNode>) => {
      ctx.graph.updateNode(nodeId, structuredClone(changes))
      ctx.runLayoutForNode(nodeId)
    }
    apply(after)
    ctx.undo.push({ label, forward: () => apply(after), inverse: () => apply(before) })
  }

  /**
   * Turns a group into a frame in place, as Figma's layer type menu does. The layer keeps its id,
   * children, bounds and look: a group has no fill, and the frame clips to the bounds its
   * children already fill. A section becomes a frame the same way, keeping its fill and strokes.
   */
  function convertToFrame(layer: SceneNode) {
    const before = { type: layer.type, clipsContent: layer.clipsContent }
    pushChange('Convert to frame', layer.id, before, { type: 'FRAME', clipsContent: true })
  }

  /**
   * Turns a frame into a group in place, as Figma's layer type menu does: the layer keeps its id,
   * children, effects and opacity, drops what a group cannot have (fill, stroke, corners, auto
   * layout, guides), and fits its children, so one the frame clipped now widens it.
   */
  function convertFrameToGroup(frame: SceneNode) {
    const nodeId = frame.id
    const before = structuredClone(pick(frame, FRAME_ONLY_FIELDS))
    const after: Partial<SceneNode> = {
      type: 'GROUP',
      fills: [],
      strokes: [],
      cornerRadius: 0,
      topLeftRadius: 0,
      topRightRadius: 0,
      bottomRightRadius: 0,
      bottomLeftRadius: 0,
      independentCorners: false,
      layoutMode: 'NONE',
      clipsContent: false,
      layoutGrids: [],
      fillStyleId: null,
      strokeStyleId: null,
      gridStyleId: null
    }
    ctx.graph.updateNode(nodeId, after)
    const fit = fitEnclosingGroups(
      ctx.graph,
      [nodeId],
      groupFitOptions(ctx.getRenderer(), ctx.graph)
    )
    ctx.runLayoutForNode(nodeId)
    ctx.undo.push({
      label: 'Convert to group',
      forward: () => {
        ctx.graph.updateNode(nodeId, after)
        if (fit) redoGroupFit(ctx.graph, fit)
        ctx.runLayoutForNode(nodeId)
      },
      inverse: () => {
        if (fit) undoGroupFit(ctx.graph, fit)
        ctx.graph.updateNode(nodeId, structuredClone(before))
        ctx.runLayoutForNode(nodeId)
      }
    })
  }

  /**
   * Turns a frame or group on the page or in a section into a section in place, as Figma's layer
   * type menu does: its layers stay where they are, auto layout included, and it keeps its fill,
   * strokes and corners, but not what a section lacks: opacity, effects, clipping, auto layout,
   * and a stroke weight of its own.
   */
  function convertToSection(layer: SceneNode) {
    const before = structuredClone(pick(layer, NON_SECTION_FIELDS))
    pushChange('Convert to section', layer.id, before, {
      type: 'SECTION',
      opacity: 1,
      effects: [],
      effectStyleId: null,
      clipsContent: false,
      layoutMode: 'NONE',
      strokeWeight: 1,
      strokes: layer.strokes.map((stroke) => ({ ...stroke, weight: 1 }))
    })
  }

  /** Switches a layer to another type in place, as Figma's layer type menu does. */
  function convertLayerType(nodeId: string, type: LayerType) {
    const layer = ctx.graph.getNode(nodeId)
    if (!layer?.parentId || !SWITCHABLE.has(layer.type) || layer.type === type) return
    if (!layerTypeOptions(ctx.graph, layer)[type]) return
    editLayersIn(ctx, layer.parentId, `Convert to ${type.toLowerCase()}`, () => {
      if (type === 'GROUP') convertFrameToGroup(layer)
      else if (type === 'SECTION') convertToSection(layer)
      else convertToFrame(layer)
    })
  }

  return { convertLayerType }
}
