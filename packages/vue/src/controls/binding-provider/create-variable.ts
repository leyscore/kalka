import type { Editor } from '@kalka/core/editor'
import type { Color, VariableCollection } from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'

import type { BindingTarget } from '#vue/controls/binding-provider/types'

type CreatableType = 'COLOR' | 'FLOAT'

/** The collection a document's first variable of a type goes into, and a name for one without. */
const DEFAULT_NAMES: Record<CreatableType, { collection: string; variable: string }> = {
  COLOR: { collection: 'Colors', variable: 'New color' },
  FLOAT: { collection: 'Numbers', variable: 'New number' }
}

/** The first collection with a variable of the type, or a new one. */
function collectionFor(editor: Editor, type: CreatableType): VariableCollection {
  const holds = ({ variableIds }: VariableCollection) =>
    variableIds.some((id) => editor.getVariable(id)?.type === type)
  const existing = editor.getCollections().find(holds)
  if (existing) return existing

  const mode = { modeId: 'default', name: 'Mode 1' }
  const collection: VariableCollection = {
    id: `col:${randomHex(8)}`,
    name: DEFAULT_NAMES[type].collection,
    modes: [mode],
    defaultModeId: mode.modeId,
    variableIds: []
  }
  editor.addCollection(collection)
  return collection
}

/** Makes a variable that has the value in every mode, and binds the target to it. */
export function createAndBindVariable(
  editor: Editor,
  target: BindingTarget,
  type: CreatableType,
  value: Color | number,
  name = ''
): void {
  const { id: collectionId, modes } = collectionFor(editor, type)
  const id = `var:${randomHex(8)}`
  editor.addVariable({
    id,
    type,
    name: name.trim() || DEFAULT_NAMES[type].variable,
    collectionId,
    valuesByMode: Object.fromEntries(modes.map(({ modeId }) => [modeId, structuredClone(value)])),
    description: '',
    hiddenFromPublishing: false
  })
  editor.bindVariable(target.nodeId, target.path, id)
}
