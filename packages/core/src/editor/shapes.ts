import type { NodeType, SceneNode } from '@kalka/scene-graph'
import { lineEndNetwork } from '@kalka/scene-graph/arrow-caps'

import { prepareSlotEdits } from './components/slots'
import { adoptCoveredLayers } from './shapes/adopt'
import { defaultPropertiesFor, defaultPropertiesOf } from './shapes/default-properties'
import { newLayerDefaults } from './shapes/defaults'
import { createFramePresetActions } from './shapes/frame-presets'
import { createPenActions } from './shapes/pen'
import { createPencilActions } from './shapes/pencil'
import { defaultNodeName, nextNumberedName } from './structure/rename'
import type { EditorContext, Tool } from './types'
export type { PenDragOptions } from './shapes/pen'

/** The tools a document open to view only keeps: they look and select, and draw nothing. */
const VIEW_ONLY_TOOLS: ReadonlySet<Tool> = new Set(['SELECT', 'HAND'])

/** Layers Figma numbers when drawn, as "Rectangle 1"; others keep their type's name. */
const NUMBERED_WHEN_DRAWN: ReadonlySet<NodeType> = new Set([
  'FRAME',
  'SECTION',
  'RECTANGLE',
  'ELLIPSE',
  'LINE',
  'POLYGON',
  'STAR'
])

export function createShapeActions(ctx: EditorContext) {
  function drawnLayerName(type: NodeType, parentId: string): string {
    const base = defaultNodeName(type)
    return NUMBERED_WHEN_DRAWN.has(type) ? nextNumberedName(ctx.graph, parentId, base) : base
  }

  /**
   * Makes a layer of `type` in `parentId`, the current page by default, with the look new layers
   * have, then `extra`. One undo step.
   */
  function createShape(
    type: NodeType,
    x: number,
    y: number,
    width: number,
    height: number,
    parentId = ctx.state.currentPageId,
    name?: string,
    extra: Partial<SceneNode> = {}
  ): string {
    // Inside an instance only a slot takes new layers, and the instance claims it first.
    if (!prepareSlotEdits(ctx, [parentId]))
      throw new Error('Cannot add a layer to the locked part of an instance')
    const { theme, pageColor, defaultLayerProperties } = ctx.state
    const onPage = ctx.graph.getNode(parentId)?.type === 'CANVAS'
    const layer = ctx.graph.createNode(type, parentId, {
      ...newLayerDefaults(type, theme, onPage ? pageColor : undefined),
      ...defaultPropertiesFor(type, defaultLayerProperties),
      x,
      y,
      width,
      height,
      name: name ?? drawnLayerName(type, parentId),
      ...extra
    })
    const { id } = layer
    // Redo makes the layer as it was drawn; layers put in it since have steps of their own.
    const made = { ...layer }
    ctx.undo.push({
      label: `Create ${type.toLowerCase()}`,
      forward: () => {
        ctx.graph.createNode(type, parentId, { ...made, childIds: [] })
      },
      inverse: () => {
        ctx.graph.deleteNode(id)
        ctx.setSelectedIds(new Set([...ctx.state.selectedIds].filter((other) => other !== id)))
      }
    })
    return id
  }

  /**
   * Figma's Set default properties: new shapes, or new texts, take the selected layer's look.
   * False when the selection is not a single shape or text.
   */
  function setDefaultPropertiesFromSelection(): boolean {
    const [id, ...rest] = ctx.state.selectedIds
    const node = id && rest.length === 0 ? ctx.graph.getNode(id) : undefined
    const taken = node ? defaultPropertiesOf(node) : null
    if (!taken) return false
    ctx.state.defaultLayerProperties = {
      shape: ctx.state.defaultLayerProperties?.shape ?? null,
      text: ctx.state.defaultLayerProperties?.text ?? null,
      [taken.kind]: taken.properties
    }
    return true
  }

  /**
   * An arrow as Figma's Arrow tool draws it, "Arrow 1": a line whose end alone carries a line
   * arrowhead, kept on the network of its two ends.
   */
  function createArrow(
    x: number,
    y: number,
    width: number,
    height: number,
    parentId = ctx.state.currentPageId
  ): string {
    const name = nextNumberedName(ctx.graph, parentId, 'Arrow')
    const vectorNetwork = lineEndNetwork(width, height, { end: 'ARROW_LINES' })
    return createShape('LINE', x, y, width, height, parentId, name, { vectorNetwork })
  }

  function setTool(tool: Tool) {
    if (ctx.state.viewOnly && !VIEW_ONLY_TOOLS.has(tool)) return
    ctx.setActiveTool(tool)
  }

  /** Opens the document to view only, or to edit again; viewing keeps the select or hand tool. */
  function setViewOnly(viewOnly: boolean) {
    if (Boolean(ctx.state.viewOnly) === viewOnly) return
    ctx.state.viewOnly = viewOnly
    if (viewOnly && !VIEW_ONLY_TOOLS.has(ctx.state.activeTool)) ctx.setActiveTool('SELECT')
  }

  return {
    createShape,
    createArrow,
    setDefaultPropertiesFromSelection,
    ...createPenActions(ctx, createShape),
    ...createPencilActions(ctx, createShape),
    ...createFramePresetActions(ctx, createShape),
    adoptCoveredLayers: (containerId: string) => adoptCoveredLayers(ctx, containerId),
    setTool,
    setViewOnly
  }
}
