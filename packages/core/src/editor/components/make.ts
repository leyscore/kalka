import type { SceneNode } from '@kalka/scene-graph'

import { prepareSlotEdits } from '#core/editor/components/slots'
import { wrapSelectionInContainer } from '#core/editor/structure/container-wrap'
import type { EditorContext } from '#core/editor/types'

import { becomesComponent, componentWrapProps } from './create'
import { applyVariantProperties, variantSetProps } from './variant-set'

/** Makes a frame or a group the component itself, unless it is in the fixed part of an instance. */
function convertToComponent(ctx: EditorContext, { id, type, parentId }: SceneNode) {
  if (parentId && !prepareSlotEdits(ctx, [parentId])) return
  const selection = new Set(ctx.state.selectedIds)
  const become = (nodeType: SceneNode['type'], selected: Set<string>) => () => {
    ctx.graph.updateNode(id, { type: nodeType })
    ctx.setSelectedIds(new Set(selected))
  }
  ctx.undo.execute({
    label: 'Create component',
    forward: become('COMPONENT', new Set([id])),
    inverse: become(type, selection)
  })
}

export function createComponentMakingActions(ctx: EditorContext) {
  /** Makes one component of the layers: a lone frame or group becomes it, others go in a new one. */
  function createComponentFromSelection(layers: SceneNode[]) {
    const [first, ...others] = layers
    if (layers.length === 0 || (others.length === 0 && first.type === 'COMPONENT')) return
    if (others.length === 0 && becomesComponent(first))
      ctx.undo.runBatch('Create component', () => convertToComponent(ctx, first))
    else wrapSelectionInContainer(ctx, 'COMPONENT', layers, componentWrapProps(layers))
  }

  /**
   * Figma's Create multiple components: each selected layer becomes a component of its own, in
   * place, as one undo step, and the new components are selected.
   */
  function createMultipleComponents(layers: SceneNode[]): string[] {
    const targets = layers.filter(({ type }) => type !== 'COMPONENT' && type !== 'COMPONENT_SET')
    if (targets.length === 0) return []
    return ctx.undo.runBatch('Create multiple components', () => {
      const created = targets.flatMap((layer) => {
        createComponentFromSelection([layer])
        return [...ctx.state.selectedIds].filter(
          (id) => ctx.graph.getNode(id)?.type === 'COMPONENT'
        )
      })
      if (created.length > 0) ctx.setSelectedIds(new Set(created))
      return created
    })
  }

  /** Figma's Combine as variants: puts components in a set, their names giving its properties. */
  function createComponentSetFromComponents(components: SceneNode[]) {
    if (components.length < 2 || components.some(({ type }) => type !== 'COMPONENT')) return
    const parentId = components[0].parentId ?? ctx.state.currentPageId
    const look = variantSetProps(ctx.graph, components, parentId, 'canvas')
    const setId = wrapSelectionInContainer(ctx, 'COMPONENT_SET', components, look)
    if (setId) applyVariantProperties(ctx.graph, components, setId)
  }

  return {
    createComponentFromSelection,
    createMultipleComponents,
    createComponentSetFromComponents
  }
}
