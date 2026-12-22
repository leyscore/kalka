import type { SceneNode } from '@kalka/scene-graph'
import type { VisualBounds } from '@kalka/scene-graph/geometry'

import { acceptingParent, acceptsChildren } from './components/slots'
import { wrapInAutoLayout } from './structure/auto-layout-wrap'
import { booleanOperationSelected, type BooleanOperation } from './structure/boolean'
import { wrapSelectionInContainer, type ContainerType } from './structure/container-wrap'
import { flattenSelected, outlineStrokeSelected, outlineTextSelected } from './structure/flatten'
import { ungroupSelected } from './structure/group'
import { fitEnclosingGroupsWithUndo } from './structure/group-bounds'
import { createLayerTypeActions } from './structure/layer-type'
import { createMoveActions } from './structure/move'
import { createObjectCommandActions } from './structure/object-commands'
import { replaceSelectionWithImage } from './structure/rasterize'
import { createRenameActions } from './structure/rename'
import { createScaleActions } from './structure/scale'
import { createShapeBuilderActions } from './structure/shape-builder'
import { createStructureStateActions } from './structure/state'
import { createTextOnPathActions } from './structure/text-on-path'
import { createVectorPathActions } from './structure/vector-paths'
import { createZOrderActions } from './structure/z-order'
import type { EditorContext } from './types'

/** Everything that changes which layers there are, what holds them, and in what order. */
export function createStructureActions(ctx: EditorContext) {
  const wrap = (type: ContainerType, layers: SceneNode[], look?: Partial<SceneNode>) =>
    wrapSelectionInContainer(ctx, type, layers, look)

  return {
    ...createMoveActions(ctx),
    ...createZOrderActions(ctx),
    ...createStructureStateActions(ctx),
    ...createLayerTypeActions(ctx),
    ...createObjectCommandActions(ctx),
    ...createVectorPathActions(ctx),
    ...createScaleActions(ctx),
    ...createShapeBuilderActions(ctx),
    ...createTextOnPathActions(ctx),
    ...createRenameActions(ctx),

    isTopLevel: (parentId: string | null) =>
      !parentId || [ctx.graph.rootId, ctx.state.currentPageId].includes(parentId),
    acceptsChildren: (parentId: string, layers?: readonly string[]) =>
      acceptsChildren(ctx, parentId, layers),
    acceptingParent: (parentId: string, layers?: readonly string[]) =>
      acceptingParent(ctx, parentId, layers),
    fitEnclosingGroups: (parentIds: Iterable<string>) => fitEnclosingGroupsWithUndo(ctx, parentIds),

    wrapSelectionInContainer: wrap,
    groupSelected: (layers: SceneNode[]) => wrap('GROUP', layers),
    /** Figma frames a selection without a fill or clipping, unlike a drawn frame. */
    frameSelection: (layers: SceneNode[]) => wrap('FRAME', layers),
    wrapInAutoLayout: (layers: SceneNode[]) => wrapInAutoLayout(ctx, layers),
    ungroupSelected: (layer: SceneNode | undefined) => ungroupSelected(ctx, layer),

    booleanOperationSelected: (layers: SceneNode[], operation: BooleanOperation) =>
      booleanOperationSelected(ctx, layers, operation),
    flattenSelected: (layers: SceneNode[]) => flattenSelected(ctx, layers),
    outlineTextSelected: (layers: SceneNode[]) => outlineTextSelected(ctx, layers),
    outlineStrokeSelected: (layers: SceneNode[]) => outlineStrokeSelected(ctx, layers),
    replaceSelectionWithImage: (bytes: Uint8Array, bounds: VisualBounds) =>
      replaceSelectionWithImage(ctx, bytes, bounds)
  }
}
