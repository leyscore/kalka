import { useFilter } from 'reka-ui'
import { computed, ref } from 'vue'

import type { Variable, VariableType } from '@kalka/scene-graph'

import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

export type VariableBindingState = 'unbound' | 'bound' | 'mixed'

export interface UseVariableBindingOptions {
  type: VariableType
  /** The bound field, or how to make it for the nth item of a list such as the fills. */
  path: string | ((index: number) => string)
}

/** Binds a field of layers to the document's variables of one type, with a search among them. */
export function useVariableBinding({ type, path }: UseVariableBindingOptions) {
  const store = useEditor()
  const { contains } = useFilter({ sensitivity: 'base' })
  const searchTerm = ref('')
  const variables = useSceneComputed(() => store.getVariablesByType(type))

  const bindingPath = (index = 0): string => (typeof path === 'string' ? path : path(index))
  const boundId = (nodeId: string, index?: number): string | undefined =>
    store.getNode(nodeId)?.boundVariables[bindingPath(index)]

  return {
    store,
    searchTerm,
    variables,
    filteredVariables: computed(() => {
      const term = searchTerm.value
      return term ? variables.value.filter(({ name }) => contains(name, term)) : variables.value
    }),
    bindingPath,
    getBoundVariable: (nodeId: string, index?: number): Variable | undefined => {
      const id = boundId(nodeId, index)
      return id ? store.getVariable(id) : undefined
    },
    getBindingState: (nodeIds: string[], index?: number): VariableBindingState => {
      const [id, ...others] = new Set(nodeIds.map((nodeId) => boundId(nodeId, index)))
      if (others.length > 0) return 'mixed'
      // No layer at all counts as bound, which callers never ask about.
      return nodeIds.length > 0 && id === undefined ? 'unbound' : 'bound'
    },
    bindVariable: (nodeId: string, variableId: string, index?: number) =>
      store.bindVariable(nodeId, bindingPath(index), variableId),
    unbindVariable: (nodeId: string, index?: number) =>
      store.unbindVariable(nodeId, bindingPath(index))
  }
}
