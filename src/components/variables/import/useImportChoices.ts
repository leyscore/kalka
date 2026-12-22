import { computed, ref, watch } from 'vue'

import {
  defaultTokenImportOptions,
  planTokenImport,
  type DesignTokenBundle,
  type TokenImportOptions
} from '@kalka/core/io/formats/design-tokens'
import { isLibraryCollection } from '@kalka/scene-graph'
import { useI18n, useSceneComputed } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import {
  choicesHold,
  collectionChoice,
  existingKey,
  modeTarget,
  targetKey
} from '@/app/editor/tokens/import-choices'

/** Where the tokens read from files go in the document, and what importing them would change. */
export function useImportChoices(store: EditorStore, bundle: () => DesignTokenBundle) {
  const { variables: messages } = useI18n()
  const defaults = () => defaultTokenImportOptions(store.graph, bundle())
  const options = ref<TokenImportOptions>(defaults())
  watch(bundle, () => {
    options.value = defaults()
  })
  watch(
    () => store.state.sceneVersion,
    () => {
      if (!choicesHold(store.graph, options.value)) options.value = defaults()
    }
  )

  const makePlan = () => planTokenImport(store.graph, bundle(), options.value)
  const plan = useSceneComputed(makePlan)

  /** "New", what is there already, or "Skip". */
  function targets(created: string, existing: ReadonlyArray<{ id: string; name: string }>) {
    return [
      { value: 'new', label: created },
      ...existing.map(({ id, name }) => ({ value: existingKey(id), label: name })),
      { value: 'skip', label: messages.value.importSkipTarget }
    ]
  }
  const collectionTargets = useSceneComputed(() =>
    targets(
      messages.value.importNewCollection,
      [...store.graph.variableCollections.values()].filter((it) => !isLibraryCollection(it))
    )
  )

  /** Each collection of the files beside the choice made for it, as the selects show it. */
  const collections = useSceneComputed(() =>
    bundle().collections.map((read, index) => {
      const { target, modes } = options.value.collections[index]
      const into =
        target.kind === 'existing'
          ? store.graph.variableCollections.get(target.collectionId)
          : undefined
      const existing = into?.modes.map(({ modeId, name }) => ({ id: modeId, name })) ?? []
      return {
        name: read.name,
        target: targetKey(target),
        /** A collection left out leaves its modes nothing to choose. */
        modes:
          target.kind === 'skip'
            ? []
            : read.modes.map(({ name }, at) => ({ name, target: targetKey(modes[at]) })),
        modeTargets: targets(messages.value.importNewMode, existing)
      }
    })
  )

  return {
    options,
    plan,
    /** The plan for the document as it is right now, which is the one to carry out. */
    makePlan,
    collections,
    collectionTargets,
    /** Its modes are matched by name again, as they were at first. */
    setCollection(index: number, key: string) {
      const read = bundle().collections[index]
      options.value.collections[index] = collectionChoice(store.graph, key, read)
    },
    setMode(index: number, at: number, key: string) {
      const { name } = bundle().collections[index].modes[at]
      options.value.collections[index].modes[at] = modeTarget(key, name)
    },
    /** The styles that can be made from the files' composite tokens. */
    styleCount: computed(
      () =>
        bundle().composites.filter(({ type }) => type === 'typography' || type === 'shadow').length
    )
  }
}
