import type { Ref } from 'vue'

import { BLACK } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { Variable, VariableCollection, VariableType, VariableValue } from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'

/** The value and name a variable of each type starts with. */
const STARTING: Record<VariableType, { value: VariableValue; name: string }> = {
  COLOR: { value: BLACK, name: 'New color' },
  FLOAT: { value: 0, name: 'New number' },
  STRING: { value: '', name: 'New text' },
  BOOLEAN: { value: false, name: 'New boolean' }
}

/** A collection with one mode and no variables yet. */
export function newCollection(): VariableCollection {
  const mode = { modeId: 'default', name: 'Mode 1' }
  return {
    id: `col:${randomHex(8)}`,
    name: 'New collection',
    modes: [mode],
    defaultModeId: mode.modeId,
    variableIds: []
  }
}

/** A variable of the collection with its type's starting value in every mode. */
export function newVariable(type: VariableType, collection: VariableCollection): Variable {
  const { name, value } = STARTING[type]
  return {
    id: `var:${randomHex(8)}`,
    name,
    type,
    collectionId: collection.id,
    // A copy each, since a color is edited in place.
    valuesByMode: Object.fromEntries(
      collection.modes.map(({ modeId }) => [modeId, structuredClone(value)])
    ),
    description: '',
    hiddenFromPublishing: false
  }
}

/** What can be done to collections, and to the modes of the active one. */
export function collectionCommands(editor: Editor, activeId: Ref<string>) {
  /** Runs on the active collection, and does nothing while there is none. */
  function onActive<Args extends unknown[], Result>(
    command: (collectionId: string, ...args: Args) => Result
  ) {
    return (...args: Args): Result | undefined =>
      activeId.value ? command(activeId.value, ...args) : undefined
  }

  return {
    setActiveCollection(id: string) {
      activeId.value = id
    },
    addCollection() {
      const collection = newCollection()
      editor.addCollection(collection)
      activeId.value = collection.id
    },
    renameCollection: (id: string, name: string) => editor.renameCollection(id, name),
    /** The first collection left takes over as the active one. */
    removeCollection(id: string) {
      editor.removeCollection(id)
      activeId.value = editor.getCollections().at(0)?.id ?? ''
    },
    addMode: onActive((collectionId) => editor.addMode(collectionId)),
    duplicateMode: onActive((collectionId, modeId: string) =>
      editor.duplicateMode(collectionId, modeId)
    ),
    renameMode: onActive((collectionId, modeId: string, name: string) =>
      editor.renameMode(collectionId, modeId, name)
    ),
    removeMode: onActive((collectionId, modeId: string) => editor.removeMode(collectionId, modeId)),
    setDefaultMode: onActive((collectionId, modeId: string) =>
      editor.setDefaultMode(collectionId, modeId)
    ),
    setActiveMode: onActive((collectionId, modeId: string) =>
      editor.setActiveMode(collectionId, modeId)
    )
  }
}

/** What can be done to variables; new ones go to the active collection. */
export function variableCommands(editor: Editor, active: () => VariableCollection | null) {
  return {
    /** Returns the new variable's id, or nothing when there is no collection to hold it. */
    addVariable(type: VariableType = 'COLOR'): string | undefined {
      const collection = active()
      if (!collection) return undefined
      const variable = newVariable(type, collection)
      editor.addVariable(variable)
      return variable.id
    },
    removeVariable: (id: string) => editor.removeVariable(id),
    renameVariable: (id: string, name: string) => editor.renameVariable(id, name),
    updateVariableValue: (id: string, modeId: string, value: VariableValue) =>
      editor.updateVariableValue(id, modeId, value)
  }
}
