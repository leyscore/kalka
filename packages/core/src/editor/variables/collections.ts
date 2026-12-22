import { isEqual, uniq } from 'es-toolkit'

import type { Variable, VariableCollection } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import { keepBindingsTo } from './bindings'
import type { VariableEdits } from './edit'

/** Adding, removing, naming and ordering collections and the variables in them. */
export function createVariableCollectionActions(
  ctx: EditorContext,
  { edit, changeVariable, changeCollection }: VariableEdits
) {
  /** Puts a collection's variables in `order`, then those it leaves out; other ids are ignored. */
  function arrange(collectionId: string, order: readonly string[]) {
    changeCollection(collectionId, (collection) => {
      const held = new Set(collection.variableIds)
      collection.variableIds = uniq([...order, ...held]).filter((id) => held.has(id))
    })
  }

  function addCollection(collection: VariableCollection) {
    edit({
      label: 'Add collection',
      apply: () => ctx.graph.addCollection(collection),
      revert: () => ctx.graph.removeCollection(collection.id)
    })
  }

  function removeCollection(id: string) {
    const collection = ctx.graph.variableCollections.get(id)
    if (!collection) return
    const shownMode = ctx.graph.activeMode.get(id)
    const saved = structuredClone({
      collection,
      variables: collection.variableIds.flatMap((held) => ctx.graph.variables.get(held) ?? [])
    })
    const restoreBindings = keepBindingsTo(ctx.graph, collection.variableIds)
    edit({
      label: 'Remove collection',
      reach: () => ({ variables: saved.collection.variableIds }),
      apply: () => ctx.graph.removeCollection(id),
      revert: () => {
        const { collection: restored, variables } = structuredClone(saved)
        ctx.graph.addCollection(restored)
        for (const variable of variables) ctx.graph.addVariable(variable)
        // The document shows the mode it was showing, not the default.
        if (shownMode) ctx.graph.setActiveMode(id, shownMode)
        restoreBindings()
      }
    })
  }

  function renameCollection(id: string, name: string) {
    const previous = ctx.graph.variableCollections.get(id)?.name
    if (previous === undefined) return
    const rename = (to: string) => () =>
      changeCollection(id, (collection) => {
        collection.name = to
      })
    edit({ label: 'Rename collection', apply: rename(name), revert: rename(previous) })
  }

  function addVariable(variable: Variable) {
    edit({
      label: 'Add variable',
      apply: () => ctx.graph.addVariable(variable),
      revert: () => ctx.graph.removeVariable(variable.id)
    })
  }

  function removeVariable(id: string) {
    const variable = ctx.graph.variables.get(id)
    if (!variable) return
    const saved = structuredClone(variable)
    const order = [...(ctx.graph.variableCollections.get(saved.collectionId)?.variableIds ?? [])]
    const restoreBindings = keepBindingsTo(ctx.graph, [id])
    edit({
      label: 'Remove variable',
      reach: () => ({ variables: [id] }),
      apply: () => ctx.graph.removeVariable(id),
      // Undo puts the variable back where it was, not at the end of its collection.
      revert: () => {
        ctx.graph.addVariable(structuredClone(saved))
        arrange(saved.collectionId, order)
        restoreBindings()
      }
    })
  }

  function renameVariable(id: string, name: string) {
    const previous = ctx.graph.variables.get(id)?.name
    if (previous === undefined) return
    const rename = (to: string) => () =>
      changeVariable(id, (variable) => {
        variable.name = to
      })
    edit({ label: 'Rename variable', apply: rename(name), revert: rename(previous) })
  }

  /** Copies a variable, values and token fields included, right after the original. */
  function duplicateVariable(id: string, name: string): string | undefined {
    const source = ctx.graph.variables.get(id)
    const collection = source && ctx.graph.variableCollections.get(source.collectionId)
    if (!collection) return undefined
    const { id: copyId } = ctx.graph.createVariable(name, source.type, collection.id)
    const copy: Variable = { ...structuredClone(source), id: copyId, name }
    const order = collection.variableIds.flatMap((held) => {
      if (held === copyId) return []
      return held === id ? [id, copyId] : held
    })
    edit({
      label: 'Duplicate variable',
      apply: () => {
        ctx.graph.addVariable(structuredClone(copy))
        arrange(copy.collectionId, order)
      },
      revert: () => ctx.graph.removeVariable(copyId)
    })
    return copyId
  }

  /** Reorders a collection's variables; the order is what files and lists show. */
  function setVariableOrder(collectionId: string, order: readonly string[]) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return
    const previous = collection.variableIds
    const next = [...order]
    arrange(collectionId, next)
    if (isEqual(previous, collection.variableIds)) return
    edit({
      label: 'Reorder variables',
      apply: () => arrange(collectionId, next),
      revert: () => arrange(collectionId, previous)
    })
  }

  return {
    addCollection,
    removeCollection,
    renameCollection,
    addVariable,
    removeVariable,
    renameVariable,
    duplicateVariable,
    setVariableOrder
  }
}
