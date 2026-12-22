import { isEqual } from 'es-toolkit'
import { useFilter } from 'reka-ui'

import type { Editor } from '@kalka/core/editor'
import type { VariableType } from '@kalka/scene-graph'

import { createBindingPreview } from '#vue/controls/binding-provider/preview'
import { resolveEffectiveBindingValue } from '#vue/controls/binding-provider/resolution'
import type {
  BindingProvider,
  BindingState,
  BindingTarget,
  BindingValueEdit
} from '#vue/controls/binding-provider/types'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/** What sets the variables of one type apart: how to read, create and edit their values. */
export interface KalkaBindingProviderOptions<V> {
  type: VariableType
  /** The variable's value, or nothing when it has none of this type. */
  resolve: (editor: Editor, variableId: string, target?: BindingTarget) => V | undefined
  create?: (editor: Editor, target: BindingTarget, value: V, name: string) => void
  prepareEdit?: (
    editor: Editor,
    variableId: string,
    target: BindingTarget
  ) => BindingValueEdit<V> | undefined
}

/** Binds values to the variables of the document open in an editor. */
export function createKalkaBindingProvider<V>(
  editor: Editor,
  { type, resolve, create, prepareEdit }: KalkaBindingProviderOptions<V>,
  revision?: BindingProvider<V>['revision']
): BindingProvider<V> {
  const { contains } = useFilter({ sensitivity: 'base' })
  const listVariables = () => editor.getVariablesByType(type)
  const bindingId = ({ nodeId, path }: BindingTarget): string | undefined =>
    editor.getNode(nodeId)?.boundVariables[path]

  function state(targets: BindingTarget[]): BindingState {
    const [id, ...otherIds] = new Set(targets.map(bindingId))
    // Different variables are mixed whatever they hold, so an edit can detach them all.
    if (otherIds.length > 0) return 'mixed'
    if (id === undefined) return 'unbound'
    // One variable can still have several values, when the layers are in different modes.
    const values = targets.map((target) =>
      resolveEffectiveBindingValue(editor, id, target) === undefined
        ? undefined
        : resolve(editor, id, target)
    )
    if (values.includes(undefined)) return 'unresolved'
    return values.every((value) => isEqual(value, values[0])) ? 'bound' : 'mixed'
  }

  /** For each batch that is open, how to tell the editor that its edit ended. */
  const openEdits: (() => void)[] = []
  function closeBatch(close: () => void): void {
    try {
      close()
    } finally {
      openEdits.pop()?.()
    }
  }

  return {
    revision,
    listVariables,
    filterVariables: (term) =>
      term ? listVariables().filter(({ name }) => contains(name, term)) : listVariables(),
    collectionName: ({ collectionId }) => editor.getCollection(collectionId)?.name,

    getState: state,
    getBindingId: bindingId,
    getBound: (target) => {
      void revision?.value
      const id = bindingId(target)
      return id ? editor.getVariable(id) : undefined
    },
    resolve: (variableId, target) => resolve(editor, variableId, target),

    bind: ({ nodeId, path }, variableId) => editor.bindVariable(nodeId, path, variableId),
    unbind: ({ nodeId, path }) => editor.unbindVariable(nodeId, path),
    preview: createBindingPreview(editor, (id, target) => resolve(editor, id, target)),
    create: create && ((target, value, name) => create(editor, target, value, name)),
    prepareEdit: prepareEdit && ((variableId, target) => prepareEdit(editor, variableId, target)),

    runBatch: (label, action) => editor.undo.runBatch(label, action),
    beginBatch: (label) => {
      editor.undo.beginBatch(label)
      openEdits.push(editor.beginInteractiveEdit())
    },
    commitBatch: () => closeBatch(() => editor.undo.commitBatch()),
    rollbackBatch: () => closeBatch(() => editor.undo.rollbackBatch())
  }
}

/** The same for the editor above in the tree, read again after every change to the document. */
export function useKalkaBindingProvider<V>(
  options: KalkaBindingProviderOptions<V>
): BindingProvider<V> {
  const editor = useEditor()
  const revision = useSceneComputed(() => editor.state.sceneVersion)
  return createKalkaBindingProvider(editor, options, revision)
}
