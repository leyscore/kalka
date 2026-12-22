import { readBehaviour, withBehaviour, type Behaviour } from '@kalka/scene-graph'

import { definesProperties } from '#core/editor/components/authoring/context'
import { editLayer } from '#core/editor/components/layer-fields'
import type { createVariantActions } from '#core/editor/components/variants'
import type { EditorContext } from '#core/editor/types'

import { createPropertyCompletions } from './properties'
import { createStateCompletions } from './states'

/** Stores the behaviour of a component or a set, or removes it with null, as one undo step. */
function storeBehaviour(ctx: EditorContext, ownerId: string, behaviour: Behaviour | null): void {
  const owner = ctx.graph.getNode(ownerId)
  if (!definesProperties(owner)) return
  const verb = readBehaviour(owner) ? 'Edit' : 'Add'
  editLayer(ctx, `${behaviour ? verb : 'Remove'} behaviour`, ownerId, {
    pluginData: withBehaviour(owner, behaviour)
  })
}

/**
 * What makes a component a working control. The panel composes the behaviour, which
 * `setBehaviour` only stores; the others also create what it is missing, as one undo step, so a
 * bare component becomes a control from the Behaviour section alone.
 */
export function createBehaviourActions(
  ctx: EditorContext,
  variants: ReturnType<typeof createVariantActions>
) {
  const setBehaviour = (ownerId: string, behaviour: Behaviour | null) =>
    storeBehaviour(ctx, ownerId, behaviour)
  return {
    setBehaviour,
    ...createPropertyCompletions(ctx, setBehaviour),
    ...createStateCompletions(ctx, setBehaviour, variants)
  }
}
