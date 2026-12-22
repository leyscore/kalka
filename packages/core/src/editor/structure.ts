import { createsComponentCycle, findInstanceAncestor, type SceneNode } from '@kalka/scene-graph'
import type { VisualBounds } from '@kalka/scene-graph/geometry'

import { recordOverrideSteps } from '#core/editor/components/override-steps'
import { acceptingParent, acceptsChildren, prepareSlotEdits } from '#core/editor/components/slots'
import { fitEnclosingGroupsWithUndo } from '#core/editor/structure/group-bounds'

import { wrapInAutoLayout as wrapInAutoLayoutImpl } from './structure/auto-layout-wrap'
import {
  booleanOperationSelected as booleanOperationSelectedImpl,
  type BooleanOperation
} from './structure/boolean'
import { wrapSelectionInContainer as wrapSelectionInContainerImpl } from './structure/container-wrap'
import {
  flattenSelected as flattenSelectedImpl,
  outlineStrokeSelected as outlineStrokeSelectedImpl
} from './structure/flatten'
import { ungroupSelected as ungroupImpl } from './structure/group'
import { createLayerTypeActions } from './structure/layer-type'
import { createObjectCommandActions } from './structure/object-commands'
import { replaceSelectionWithImage } from './structure/rasterize'
import {
  defaultNodeName,
  previewRenamedNodes,
  type RenameSelectionOptions
} from './structure/rename'
import { createStructureReorderActions } from './structure/reorder'
import { createScaleActions } from './structure/scale'
import { createShapeBuilderActions } from './structure/shape-builder'
import { createStructureStateActions } from './structure/state'
import { createTextOnPathActions } from './structure/text-on-path'
import { createVectorPathActions } from './structure/vector-paths'
import type { EditorContext } from './types'

export function createStructureActions(ctx: EditorContext) {
  const reorderActions = createStructureReorderActions(ctx)
  const stateActions = createStructureStateActions(ctx)
  const layerTypeActions = createLayerTypeActions(ctx)

  function isTopLevel(parentId: string | null): boolean {
    return !parentId || parentId === ctx.graph.rootId || parentId === ctx.state.currentPageId
  }

  /**
   * Moves layers under a new parent; refuses the locked part of an instance, and a layer that
   * would make a component contain itself, as Figma does.
   */
  function reparentNodes(nodeIds: string[], newParentId: string): boolean {
    const parent = ctx.graph.getNode(newParentId)
    // Sections only go into pages and other sections.
    const movable = nodeIds.filter(
      (id) =>
        (ctx.graph.getNode(id)?.type !== 'SECTION' ||
          !parent ||
          parent.type === 'CANVAS' ||
          parent.type === 'SECTION') &&
        !createsComponentCycle(ctx.graph, id, newParentId)
    )
    if (movable.length === 0) return true
    const parents = new Set([newParentId])
    for (const id of movable) {
      const current = ctx.graph.getNode(id)?.parentId
      if (current && current !== newParentId) parents.add(current)
    }
    if (!prepareSlotEdits(ctx, parents)) return false
    for (const id of movable) ctx.graph.reparentNode(id, newParentId)
    return true
  }

  function wrapSelectionInContainer(
    containerType: 'GROUP' | 'FRAME' | 'COMPONENT' | 'COMPONENT_SET',
    selectedNodes: SceneNode[],
    extraProps?: Partial<SceneNode>
  ) {
    return wrapSelectionInContainerImpl(ctx, containerType, selectedNodes, extraProps)
  }

  function wrapInAutoLayout(selectedNodes: SceneNode[]) {
    return wrapInAutoLayoutImpl(ctx, selectedNodes)
  }

  function groupSelected(selectedNodes: SceneNode[]) {
    return wrapSelectionInContainer('GROUP', selectedNodes)
  }

  /** Figma frames a selection without a fill or clipping, unlike a drawn frame. */
  function frameSelection(selectedNodes: SceneNode[]) {
    return wrapSelectionInContainer('FRAME', selectedNodes)
  }

  function booleanOperationSelected(selectedNodes: SceneNode[], operation: BooleanOperation) {
    return booleanOperationSelectedImpl(ctx, selectedNodes, operation)
  }

  function ungroupSelected(selectedNode: SceneNode | undefined) {
    ungroupImpl(ctx, selectedNode)
  }

  function flattenSelected(selectedNodes: SceneNode[]) {
    return flattenSelectedImpl(ctx, selectedNodes)
  }

  function outlineTextSelected(selectedNodes: SceneNode[]) {
    if (selectedNodes.length === 0 || selectedNodes.some((node) => node.type !== 'TEXT'))
      return null
    return flattenSelectedImpl(ctx, selectedNodes, { label: 'Outline text' })
  }

  function outlineStrokeSelected(selectedNodes: SceneNode[]) {
    return outlineStrokeSelectedImpl(ctx, selectedNodes)
  }

  function moveToPage(pageId: string) {
    const targetPage = ctx.graph.getNode(pageId)
    if (targetPage?.type !== 'CANVAS') return
    const prevSelection = new Set(ctx.state.selectedIds)
    // Layers in the locked part of an instance stay where they are.
    const movable = [...ctx.state.selectedIds].filter((id) => {
      const parentId = ctx.graph.getNode(id)?.parentId
      return parentId && prepareSlotEdits(ctx, [parentId])
    })
    // Lowest in their parent's stack first, so undo puts each back while those below are there.
    const moved = movable
      .flatMap((id) => {
        const node = ctx.graph.getNode(id)
        const parent = node?.parentId ? ctx.graph.getNode(node.parentId) : undefined
        if (!node || !parent || parent.id === pageId) return []
        return [
          { id, parentId: parent.id, index: parent.childIds.indexOf(id), x: node.x, y: node.y }
        ]
      })
      .toSorted((a, b) => a.index - b.index)
    if (moved.length === 0) return
    const move = () => {
      for (const { id } of moved) ctx.graph.reparentNode(id, pageId)
      ctx.setSelectedIds(new Set())
    }
    move()
    ctx.undo.push({
      label: 'Move to page',
      forward: move,
      inverse: () => {
        for (const { id, parentId, index, x, y } of moved) {
          ctx.graph.reparentNode(id, parentId)
          ctx.graph.updateNode(id, { x, y })
          ctx.graph.insertChildAt(id, parentId, index)
        }
        ctx.setSelectedIds(prevSelection)
      }
    })
  }

  function selectedNodes(): SceneNode[] {
    return [...ctx.state.selectedIds]
      .map((id) => ctx.graph.getNode(id))
      .filter((node): node is SceneNode => node != null)
  }

  function previewRenameSelected(options: RenameSelectionOptions) {
    return previewRenamedNodes(selectedNodes(), options)
  }

  function renameSelected(options: RenameSelectionOptions) {
    const nodes = selectedNodes()
    if (nodes.length === 0) return
    const preview = previewRenamedNodes(nodes, options)
    if (preview.error) return
    ctx.undo.runBatch('Rename selection', () => {
      for (const [id, name] of preview.names) setNodeName(id, name)
    })
  }

  function renameNode(id: string, name: string) {
    const node = ctx.graph.getNode(id)
    if (node) setNodeName(id, name.trim() || defaultNodeName(node.type))
  }

  function setNodeName(id: string, name: string) {
    const node = ctx.graph.getNode(id)
    if (!node || node.name === name) return
    const previous = node.name
    // The component gives an instance its layers' names, but not its own.
    const inside = node.parentId && findInstanceAncestor(ctx.graph, node.parentId)
    const override = inside ? recordOverrideSteps(ctx.graph, id, 'name') : null
    ctx.graph.updateNode(id, { name })
    ctx.undo.push({
      label: 'Rename',
      forward: () => {
        override?.forward()
        ctx.graph.updateNode(id, { name })
      },
      inverse: () => {
        override?.inverse()
        ctx.graph.updateNode(id, { name: previous })
      }
    })
  }

  return {
    isTopLevel,
    acceptsChildren: (parentId: string) => acceptsChildren(ctx, parentId),
    acceptingParent: (parentId: string) => acceptingParent(ctx, parentId),
    fitEnclosingGroups: (parentIds: Iterable<string>) => fitEnclosingGroupsWithUndo(ctx, parentIds),
    ...reorderActions,
    reparentNodes,
    wrapSelectionInContainer,
    wrapInAutoLayout,
    groupSelected,
    frameSelection,
    ...layerTypeActions,
    booleanOperationSelected,
    ungroupSelected,
    flattenSelected,
    outlineTextSelected,
    outlineStrokeSelected,
    ...stateActions,
    ...createObjectCommandActions(ctx),
    replaceSelectionWithImage: (bytes: Uint8Array, bounds: VisualBounds) =>
      replaceSelectionWithImage(ctx, bytes, bounds),
    ...createVectorPathActions(ctx),
    ...createScaleActions(ctx),
    ...createShapeBuilderActions(ctx),
    ...createTextOnPathActions(ctx),
    moveToPage: (pageId: string) => ctx.undo.runBatch('Move to page', () => moveToPage(pageId)),
    previewRenameSelected,
    renameSelected,
    renameNode
  }
}
