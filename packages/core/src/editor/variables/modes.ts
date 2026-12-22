import {
  isModeAttributeName,
  type BindingScope,
  type VariableCollectionMode
} from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import type { VariableEdits } from './edit'

/** The modes of a collection, such as Light and Dark, and which one the document shows. */
export function createVariableModeActions(
  ctx: EditorContext,
  { edit, refreshVariables, changeVariable, changeCollection }: VariableEdits
) {
  /** Every variable in a collection: a change to its modes can reach them all. */
  const reachOf = (collectionId: string) => (): BindingScope => ({
    variables: [...(ctx.graph.variableCollections.get(collectionId)?.variableIds ?? [])]
  })

  const modeOf = (collectionId: string, modeId: string): VariableCollectionMode | undefined =>
    ctx.graph.variableCollections.get(collectionId)?.modes.find((mode) => mode.modeId === modeId)

  /** Creates a mode with the values of `sourceId`, or of the default mode. */
  function createMode(label: string, collectionId: string, name: string, sourceId?: string) {
    let modeId: string | undefined
    edit({
      label,
      reach: reachOf(collectionId),
      apply: () => {
        if (modeId) ctx.graph.addMode(collectionId, modeId, name, sourceId)
        else modeId = ctx.graph.createMode(collectionId, name, sourceId)
      },
      revert: () => {
        if (modeId) ctx.graph.removeMode(collectionId, modeId)
      }
    })
    return modeId
  }

  function addMode(collectionId: string, name?: string): string | undefined {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return undefined
    return createMode('Add mode', collectionId, name ?? `Mode ${collection.modes.length + 1}`)
  }

  function duplicateMode(collectionId: string, sourceId: string): string | undefined {
    const source = modeOf(collectionId, sourceId)
    return source && createMode('Duplicate mode', collectionId, `${source.name} copy`, sourceId)
  }

  /** Removes a mode with its values; a collection keeps its last one. */
  function removeMode(collectionId: string, modeId: string) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    const mode = structuredClone(modeOf(collectionId, modeId))
    if (!collection || !mode || collection.modes.length <= 1) return
    const place = collection.modes.findIndex((other) => other.modeId === modeId)
    const wasDefault = collection.defaultModeId === modeId
    const shown = ctx.graph.activeMode.get(collectionId) === modeId
    const values = collection.variableIds.flatMap((id) => {
      const value = ctx.graph.variables.get(id)?.valuesByMode[modeId]
      return value === undefined ? [] : [[id, structuredClone(value)] as const]
    })
    edit({
      label: 'Remove mode',
      reach: reachOf(collectionId),
      apply: () => ctx.graph.removeMode(collectionId, modeId),
      revert: () => {
        ctx.graph.addMode(collectionId, modeId, mode.name)
        changeCollection(collectionId, (target) => {
          const others = target.modes.filter((other) => other.modeId !== modeId)
          target.modes = others.toSpliced(place, 0, structuredClone(mode))
          if (wasDefault) target.defaultModeId = modeId
        })
        for (const [id, value] of values)
          changeVariable(id, (variable) => {
            variable.valuesByMode[modeId] = structuredClone(value)
          })
        if (shown) ctx.graph.setActiveMode(collectionId, modeId)
      }
    })
  }

  function renameMode(collectionId: string, modeId: string, name: string) {
    const previous = modeOf(collectionId, modeId)?.name
    if (previous === undefined) return
    edit({
      label: 'Rename mode',
      apply: () => ctx.graph.renameMode(collectionId, modeId, name),
      revert: () => ctx.graph.renameMode(collectionId, modeId, previous)
    })
  }

  /** Makes a mode the default, which moves it first; undo gives the others their places back. */
  function setDefaultMode(collectionId: string, modeId: string) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return
    const { modes, defaultModeId } = structuredClone(collection)
    edit({
      label: 'Set default mode',
      reach: reachOf(collectionId),
      apply: () => ctx.graph.setDefaultMode(collectionId, modeId),
      revert: () =>
        changeCollection(collectionId, (target) => {
          target.modes = structuredClone(modes)
          target.defaultModeId = defaultModeId
        })
    })
  }

  /** Shows a mode in the document, which is a way to look at it and no edit to undo. */
  function setActiveMode(collectionId: string, modeId: string) {
    ctx.graph.setActiveMode(collectionId, modeId)
    refreshVariables(reachOf(collectionId)())
  }

  /** The selector or query a mode applies under; an empty condition restores the default. */
  function setModeCondition(collectionId: string, modeId: string, condition: string | undefined) {
    const mode = modeOf(collectionId, modeId)
    const next = condition?.trim() || undefined
    if (!mode || mode.condition === next) return
    const previous = mode.condition
    const write = (value: string | undefined) => () => {
      const target = modeOf(collectionId, modeId)
      if (target) target.condition = value
    }
    edit({ label: 'Set mode condition', apply: write(next), revert: write(previous) })
  }

  /**
   * Name the attribute manual modes are switched by; an empty name restores the default, and a
   * name no stylesheet can select on leaves the current one.
   */
  function setModeAttribute(collectionId: string, name: string | undefined) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    const next = name?.trim() || undefined
    if (!collection || collection.modeAttribute === next) return
    if (next !== undefined && !isModeAttributeName(next)) return
    const previous = collection.modeAttribute
    const write = (value: string | undefined) => () =>
      changeCollection(collectionId, (target) => {
        target.modeAttribute = value
      })
    edit({ label: 'Set mode attribute', apply: write(next), revert: write(previous) })
  }

  return {
    addMode,
    duplicateMode,
    removeMode,
    renameMode,
    setDefaultMode,
    setActiveMode,
    setModeCondition,
    setModeAttribute
  }
}
