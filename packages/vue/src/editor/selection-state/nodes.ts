import { tryOnScopeDispose } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import {
  computed,
  effectScope,
  shallowReactive,
  shallowRef,
  toRaw,
  watch,
  type ComputedRef,
  type EffectScope,
  type Ref
} from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import { useEditor } from '#vue/editor/context'
import { useRetainedActivity } from '#vue/lifecycle/retention/context'

/** Copies of the selected layers, updated field by field as the layers change. */
export interface SelectedNodeState {
  nodes: ComputedRef<SceneNode[]>
  /** The selected layer when it is the only one. */
  node: ComputedRef<SceneNode | null>
  dispose: () => void
}

type Activity = Readonly<Ref<boolean>> | undefined

/** What makes the selection other layers, or the same ones somewhere else. */
const SELECTION_EVENTS = [
  'selection:changed',
  'graph:replaced',
  'page:changed',
  'node:created',
  'nodes:loaded',
  'node:deleted',
  'node:reparented',
  'node:reordered'
] as const

/** Brings fields of a copy up to its layer, touching only those that differ. */
function syncFields(copy: SceneNode, layer: SceneNode, fields: Iterable<string>) {
  for (const field of fields) {
    const value: unknown = Reflect.get(layer, field)
    if (!Object.hasOwn(layer, field)) Reflect.deleteProperty(copy, field)
    else if (!isEqual(Reflect.get(copy, field), value))
      Reflect.set(copy, field, structuredClone(value))
  }
}

/**
 * Copies of the selected layers for components to render: the graph itself never becomes
 * reactive. They are made again only when the selection or the tree changes. An edit reaches a
 * copy field by field, so a keystroke or an agent's edit elsewhere re-renders only what reads the
 * fields that changed. While `active` is false the copies stay as they were.
 */
export function createSelectedNodeState(editor: Editor, active?: Activity): SelectedNodeState {
  const generation = shallowRef(0)
  const nodes = computed<SceneNode[]>((shown) => {
    if (shown && active?.value === false) return shown
    // The page and the events that end a generation say when to copy again.
    void [generation.value, editor.state.currentPageId]
    return editor.getSelectedNodes().map((layer) => shallowReactive(structuredClone(layer)))
  })
  // Read off the raw copies: following the id of each made every field that changes on one of them
  // go through them all.
  const copies = computed(() => new Map(nodes.value.map((copy) => [toRaw(copy).id, copy])))
  const copyAgain = () => {
    generation.value++
  }

  /** The copy of a layer that is still selected. */
  function copyOf(id: string): SceneNode | undefined {
    return editor.state.selectedIds.has(id) ? copies.value.get(id) : undefined
  }

  function syncEdit(id: string, changes: Partial<SceneNode>) {
    if (!editor.state.selectedIds.has(id)) return
    const copy = copyOf(id)
    const layer = editor.graph.getNode(id)
    if (copy && layer) syncFields(copy, layer, Object.keys(changes))
    else copyAgain()
  }

  function showPreview(id: string, changes: Partial<SceneNode>) {
    const copy = copyOf(id)
    if (copy) Object.assign(copy, structuredClone(changes))
  }

  function syncAll() {
    const layers = nodes.value.map(({ id }) => copyOf(id) && editor.graph.getNode(id))
    const isSame = layers.every(Boolean) && layers.length === editor.getSelectedNodes().length
    if (!isSame) return copyAgain()
    for (const [index, copy] of nodes.value.entries()) {
      const layer = layers[index]
      if (layer) syncFields(copy, layer, new Set([...Object.keys(layer), ...Object.keys(copy)]))
    }
  }

  function follow(onCleanup: (stop: () => void) => void) {
    let isFollowing = true
    let isQueued = false
    onCleanup(() => {
      isFollowing = false
    })
    // Every layout pass moves the scene version once per layer it updates, and comparing every
    // field each time cost a quarter of a keystroke, so these catch-ups run once per task.
    const catchUp = () => {
      if (isQueued) return
      isQueued = true
      queueMicrotask(() => {
        isQueued = false
        if (isFollowing) syncAll()
      })
    }
    for (const event of SELECTION_EVENTS) onCleanup(editor.onEditorEvent(event, copyAgain))
    onCleanup(editor.onEditorEvent('node:previewUpdated', showPreview))
    onCleanup(editor.onEditorEvent('node:updated', syncEdit))
    // Anything else that moves the scene, such as a variable's value, reaches the copies too.
    onCleanup(watch(() => editor.state.sceneVersion, catchUp, { flush: 'sync' }))
    copyAgain()
  }

  const dispose = watch(
    () => active?.value !== false,
    (isActive, _wasActive, onCleanup) => {
      if (isActive) follow(onCleanup)
    },
    { immediate: true, flush: 'sync' }
  )
  const node = computed(() => (nodes.value.length === 1 ? nodes.value[0] : null))
  return { nodes, node, dispose }
}

interface SharedState {
  state: SelectedNodeState
  scope: EffectScope
  users: number
}

const sharedStates = new WeakMap<Editor, Map<Activity, SharedState>>()

function createShared(editor: Editor, active: Activity): SharedState {
  const scope = effectScope(true)
  const state = scope.run(() => createSelectedNodeState(editor, active))
  if (!state) throw new Error('The selection state could not be created')
  return { state, scope, users: 0 }
}

/**
 * The selected layers for a component, shared by every component of the same editor and retention
 * scope so the panel's many fields do not copy alike, and released with the last of them.
 */
export function useSelectedNodeState(editor = useEditor()): SelectedNodeState {
  const active = useRetainedActivity()
  const states = sharedStates.get(toRaw(editor)) ?? new Map<Activity, SharedState>()
  sharedStates.set(toRaw(editor), states)
  const shared = states.get(active) ?? createShared(editor, active)
  states.set(active, shared)
  shared.users++
  tryOnScopeDispose(() => {
    shared.users--
    if (shared.users > 0) return
    shared.scope.stop()
    states.delete(active)
  })
  return shared.state
}
