import { setStage } from '#vue-tests/shared/input/stage'

import type { Editor } from '@kalka/core/editor'

import { createKalkaBindingProvider } from '#vue/controls/binding-provider/kalka'
import { prepareModeEdit } from '#vue/controls/binding-provider/mode-edit'

/** The numbers of a document, as a panel binds them. */
function numbers(editor: Editor) {
  const resolve = (from: Editor, id: string, nodeId?: string) =>
    nodeId === undefined
      ? from.resolveNumberVariable(id)
      : from.graph.resolveNumberVariableForNode(nodeId, id)
  return createKalkaBindingProvider(editor, {
    type: 'FLOAT',
    resolve: (from, id, target) => resolve(from, id, target?.nodeId),
    prepareEdit: (from, id, target) =>
      prepareModeEdit(from, id, target, () => resolve(from, id, target.nodeId))
  })
}

/** Two boxes, the second in the large mode of the collection of sizes. */
export function setTokens() {
  const s = setStage({
    normal: ['RECTANGLE', [0, 0, 50, 50]],
    large: ['RECTANGLE', [0, 0, 50, 50]]
  })
  const { graph } = s.editor
  const sizes = graph.createCollection('Sizes')
  const normalMode = sizes.defaultModeId
  graph.addMode(sizes.id, 'large', 'Large')
  graph.updateNode(s.id('large'), { variableModes: { [sizes.id]: 'large' } })
  return {
    ...s,
    sizes,
    provider: numbers(s.editor),
    width: (name: 'normal' | 'large') => ({ nodeId: s.id(name), path: 'width' }),
    /** A size, with its value in each mode. */
    size(name: string, normal: number, large = normal): string {
      const { id } = graph.createVariable(name, 'FLOAT', sizes.id, normal)
      s.editor.updateVariableValue(id, 'large', large)
      return id
    },
    /** The value of a size in both modes. */
    values(id: string) {
      const modes = s.editor.getVariable(id)?.valuesByMode
      return [modes?.[normalMode], modes?.large]
    }
  }
}
