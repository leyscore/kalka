import { reactive, ref } from 'vue'

import type { Variable } from '@kalka/scene-graph'

import type { BindingProvider, BindingTarget } from '#vue/controls/binding-provider/types'

const spaceVariable = (id: string, name: string, value: number): Variable => ({
  id,
  name,
  type: 'FLOAT',
  collectionId: 'example',
  valuesByMode: { default: value },
  description: '',
  hiddenFromPublishing: false
})

/** The width of an imaginary layer. */
export const widthOf = (nodeId: string): BindingTarget => ({ nodeId, path: 'width' })

/** Keeps two spacing variables, and which widths they are bound to, in memory. */
export function createExampleProvider(bound: Record<string, string>): BindingProvider<number> {
  const variables = [
    spaceVariable('space/md', 'Space/md', 16),
    spaceVariable('space/lg', 'Space/lg', 24)
  ]
  const variableByNode = reactive(new Map(Object.entries(bound)))
  const revision = ref(0)
  const changed = () => revision.value++

  const find = (id: string | undefined) => variables.find((variable) => variable.id === id)
  const boundTo = ({ nodeId }: BindingTarget) => variableByNode.get(nodeId)
  const valueOf = (variable: Variable | undefined) => {
    const value = variable?.valuesByMode.default
    return typeof value === 'number' ? value : undefined
  }

  function bind({ nodeId }: BindingTarget, variableId: string) {
    variableByNode.set(nodeId, variableId)
    changed()
  }

  return {
    revision,
    bind,
    unbind({ nodeId }) {
      variableByNode.delete(nodeId)
      changed()
    },
    create(target, value, name) {
      variables.push(spaceVariable(`created:${name}`, name, value))
      bind(target, `created:${name}`)
    },
    listVariables: () => variables,
    filterVariables(term) {
      const wanted = term.toLowerCase()
      return variables.filter(({ name }) => name.toLowerCase().includes(wanted))
    },
    getBindingId: boundTo,
    getBound: (target) => find(boundTo(target)),
    getState(targets) {
      const [first, ...others] = new Set(targets.map(boundTo))
      if (others.length > 0) return 'mixed'
      return first ? 'bound' : 'unbound'
    },
    resolve: (id) => valueOf(find(id)),
    prepareEdit(id) {
      const variable = find(id)
      const value = valueOf(variable)
      if (!variable || value === undefined) return undefined
      const set = (next: number) => {
        variable.valuesByMode.default = next
        changed()
      }
      return { key: id, value, set, restore: () => set(value) }
    }
  }
}
