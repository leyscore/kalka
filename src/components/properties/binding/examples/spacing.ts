import { ref } from 'vue'

import type { Variable } from '@kalka/scene-graph'
import type { BindingProvider, BindingTarget } from '@kalka/vue'

const SPACING = { type: 'FLOAT', collectionId: 'spacing', description: '' } as const

/**
 * A document reduced to what a bound field needs: spacing variables by name, and which layer
 * uses which. `uses` maps a layer to the variable it starts with.
 */
export function spacingBindings(
  sizes: ReadonlyMap<string, number>,
  uses: ReadonlyMap<string, string>
): BindingProvider<number> {
  const size = new Map(sizes)
  const use = new Map(uses)
  const revision = ref(0)
  const change = (edit: () => void) => {
    edit()
    revision.value++
  }

  const variable = (name: string): Variable => ({
    ...SPACING,
    valuesByMode: { default: size.get(name) ?? 0 },
    hiddenFromPublishing: false,
    id: name,
    name
  })
  const named = (term: string) =>
    [...size.keys()].filter((name) => name.toLowerCase().includes(term.toLowerCase())).map(variable)
  const usedBy = ({ nodeId }: BindingTarget) => use.get(nodeId)

  return {
    revision,
    listVariables: () => named(''),
    filterVariables: named,
    resolve: (name) => size.get(name),
    getBindingId: usedBy,
    getBound: (layer) => {
      const name = usedBy(layer)
      return name === undefined ? undefined : variable(name)
    },
    getState: (layers) => {
      const [first, ...others] = new Set(layers.map(usedBy))
      if (others.length > 0) return 'mixed'
      return first === undefined ? 'unbound' : 'bound'
    },
    bind: ({ nodeId }, name) => change(() => use.set(nodeId, name)),
    unbind: ({ nodeId }) => change(() => use.delete(nodeId)),
    create: ({ nodeId }, value, name) =>
      change(() => {
        size.set(name, value)
        use.set(nodeId, name)
      }),
    prepareEdit: (name) => {
      const before = size.get(name)
      if (before === undefined) return undefined
      const set = (value: number) => change(() => size.set(name, value))
      return { key: name, value: before, set, restore: () => set(before) }
    }
  }
}
