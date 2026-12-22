import type { Editor } from '@kalka/core/editor'
import {
  healVertices,
  joinVertices,
  reversePathDirection,
  simplifyVectorNetwork
} from '@kalka/core/vector'

import { createPathStep } from './session'
import type { VectorEditState } from './types'

/**
 * Figma's Vector menu inside the path being edited: Join selection, Smooth join selection and
 * Delete and heal selection act on the chosen points; Simplify and Reverse path direction on the
 * whole path. Each says whether it changed the path.
 */
export function createVectorEditPathActions(editor: Editor, state: VectorEditState) {
  const step = createPathStep(editor, state)

  return {
    nodeEditJoinSelected: (smooth: boolean) =>
      step((shape, { selectedVertexIndices: points }) => {
        const joined = points.size < 2 ? null : joinVertices(shape, [...points], { smooth })
        return joined && { network: joined.network, selected: joined.vertices }
      }),

    nodeEditHealSelected: () =>
      step((shape, { selectedVertexIndices: points }) => {
        const network = points.size === 0 ? null : healVertices(shape, [...points])
        return network && { network }
      }),

    nodeEditSimplify: () =>
      step((shape) => {
        const network = simplifyVectorNetwork(shape)
        return network === shape ? null : { network }
      }),

    nodeEditReversePath: () =>
      step((shape, { selectedVertexIndices }) => ({
        network: reversePathDirection(shape),
        selected: selectedVertexIndices
      }))
  }
}
