import type { Color } from '@kalka/scene-graph/primitives'

import { createAndBindColorVariable } from '#vue/controls/binding-provider/color'
import { useVariableBinding } from '#vue/controls/variable-binding/use'

/** The color variables a layer's fills or strokes can follow, addressed by the paint's index. */
export function useColorVariableBinding(kind: 'fills' | 'strokes') {
  const path = (index: number) => `${kind}/${index}/color`
  const binding = useVariableBinding({ type: 'COLOR', path })

  return {
    ...binding,
    colorVariables: binding.variables,
    bindVariable(nodeId: string, index: number, variableId: string) {
      binding.bindVariable(nodeId, variableId, index)
    },
    unbindVariable(nodeId: string, index: number) {
      binding.unbindVariable(nodeId, index)
    },
    /** Makes a variable of the paint's color, in the first collection that holds colors. */
    createAndBindVariable(nodeId: string, index: number, color: Color, name?: string) {
      createAndBindColorVariable(binding.store, { nodeId, path: path(index) }, { ...color }, name)
    }
  }
}
