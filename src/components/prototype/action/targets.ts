import { isEqual } from 'es-toolkit'
import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'

import type {
  PrototypeNavigation,
  SceneNode,
  Variable,
  VariableCollection
} from '@kalka/scene-graph'
import { useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  namedOptions,
  pageScreens,
  scrollTargets,
  variantsAround,
  videoLayers,
  type TargetOption
} from '@/app/prototype/targets'

/** What the actions of the selected layer can act on, listed once for all their editors. */
export interface ActionTargets {
  /** The layers a kind of action can go to. */
  destinations: (kind: PrototypeNavigation) => TargetOption[]
  /** The page's layers with a video paint. */
  videos: ComputedRef<TargetOption[]>
  variables: ComputedRef<Pick<Variable, 'id' | 'name' | 'type' | 'collectionId'>[]>
  collections: ComputedRef<Pick<VariableCollection, 'id' | 'name' | 'modes'>[]>
  /** The layer's height: a manual overlay opens just below it until it is moved. */
  triggerHeight: ComputedRef<number>
}

const ACTION_TARGETS: InjectionKey<ActionTargets> = Symbol('prototype-action-targets')

/**
 * A list read from the document that stays the same array while it reads the same, so an edit
 * elsewhere on the page does not draw every action again.
 */
function useSceneList<Item>(read: () => Item[]): ComputedRef<Item[]> {
  const latest = useSceneComputed(read)
  return computed((shown) => (shown && isEqual(shown, latest.value) ? shown : latest.value))
}

/** Lists the targets of the layer `node` gives, for the action editors below. */
export function provideActionTargets(node: () => SceneNode): void {
  const store = useEditorStore()
  const { state } = store
  const list = (layers: () => SceneNode[]) => useSceneList(() => namedOptions(layers()))

  const screens = list(() => pageScreens(store.graph, state.currentPageId))
  const variants = list(() => variantsAround(store.graph, node().id))
  const layers = list(() => scrollTargets(store.graph, state.currentPageId, node().id))
  const lists: Partial<Record<PrototypeNavigation, ComputedRef<TargetOption[]>>> = {
    CHANGE_TO: variants,
    SCROLL_TO: layers
  }

  provide(ACTION_TARGETS, {
    destinations: (kind) => (lists[kind] ?? screens).value,
    videos: useSceneList(() =>
      videoLayers(store.graph, state.currentPageId).map(({ id, name }) => ({
        value: id,
        label: name
      }))
    ),
    variables: useSceneList(() =>
      Array.from(store.graph.variables.values(), ({ id, name, type, collectionId }) => ({
        id,
        name,
        type,
        collectionId
      }))
    ),
    collections: useSceneList(() =>
      Array.from(store.graph.variableCollections.values(), ({ id, name, modes }) => ({
        id,
        name,
        modes: modes.map((mode) => ({ ...mode }))
      }))
    ),
    triggerHeight: computed(() => node().height)
  })
}

export function useActionTargets(): ActionTargets {
  const targets = inject(ACTION_TARGETS)
  if (!targets) throw new Error('An action is edited inside a layer’s interactions')
  return targets
}
