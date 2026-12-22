import { readBehaviour, type Behaviour, type SceneNode } from '@kalka/scene-graph'

import { getComponentSetVariants } from '#core/editor/components/variants/model'
import type { EditorContext } from '#core/editor/types'

/** Stores the behaviour of a component or a set, or removes it with null. */
export type SetBehaviour = (ownerId: string, behaviour: Behaviour | null) => void

/** The components a behaviour's layers are in: the variants of a set, or the component itself. */
export const variantsOf = ({ graph }: EditorContext, owner: SceneNode): SceneNode[] =>
  owner.type === 'COMPONENT_SET' ? getComponentSetVariants(graph, owner.id) : [owner]

/** What of a behaviour changes for it to hold a property made for it. */
export type BindProperty = (behaviour: Behaviour, propertyId: string) => Partial<Behaviour>

/** A layer and the behaviour it keeps, if it has one. */
export function behaviourOn({ graph }: EditorContext, ownerId: string) {
  const owner = graph.getNode(ownerId)
  const behaviour = owner && readBehaviour(owner)
  return behaviour ? { owner, behaviour } : null
}
