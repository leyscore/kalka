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
import { selectedLayers } from '#vue/internal/selected-layers'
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

/**
 * Past this many selected layers an edit waits for the catch-up that ends its task, since a gesture
 * writes them all at once: each one brought up to date alone had what reads the selection look at
 * every layer again, thousands of times as a page was dropped.
 */
const SYNCED_ONE_BY_ONE = 50

const isPlain = (value: object) => Object.getPrototypeOf(value) === Object.prototype

/**
 * Whether two values of a field read the same. Fields hold plain values, lists and records, gone
 * through here: `isEqual` looks for every other kind first, which took most of the time of
 * comparing thousands of selected layers.
 */
function isSameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, index) => isSameValue(item, b[index]))
  if (!isPlain(a) || !isPlain(b)) return isEqual(a, b)
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) => Object.hasOwn(b, key) && isSameValue(Reflect.get(a, key), Reflect.get(b, key))
    )
  )
}

/** Brings fields of a copy up to its layer, touching only those that differ. */
function syncFields(copy: SceneNode, layer: SceneNode, fields: Iterable<string>) {
  // Compared off the raw copy: only a field that changes has to reach what renders it.
  const held = toRaw(copy)
  for (const field of fields) {
    const value: unknown = Reflect.get(layer, field)
    if (!Object.hasOwn(layer, field)) Reflect.deleteProperty(copy, field)
    else if (!isSameValue(Reflect.get(held, field), value))
      Reflect.set(copy, field, structuredClone(value))
  }
}

/** The fields a copy still has and its layer no longer does. */
const goneFields = (copy: SceneNode, layer: SceneNode) =>
  Object.keys(toRaw(copy)).filter((field) => !Object.hasOwn(layer, field))

/**
 * Copies of the selected layers for components to render: the graph itself never becomes
 * reactive. They are made again only when the selection or the tree changes. An edit reaches a
 * copy field by field, so a keystroke or an agent's edit elsewhere re-renders only what reads the
 * fields that changed. While `active` is false the copies stay as they were.
 */
export function createSelectedNodeState(editor: Editor, active?: Activity): SelectedNodeState {
  const generation = shallowRef(0)
  /** The generation last copied. Until something reads a newer one there is nothing to update. */
  let copied = -1
  const nodes = computed<SceneNode[]>((shown) => {
    if (shown && active?.value === false) return shown
    // The page and the events that end a generation say when to copy again.
    void editor.state.currentPageId
    copied = generation.value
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
    const { selectedIds } = editor.state
    if (copied !== generation.value) return
    if (!selectedIds.has(id) || selectedIds.size > SYNCED_ONE_BY_ONE) return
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
    if (copied !== generation.value) return
    const layers = Array.from(selectedLayers(editor))
    const isSame = layers.length === nodes.value.length && layers.every(({ id }) => copyOf(id))
    if (!isSame) return copyAgain()
    for (const layer of layers) {
      const copy = copyOf(layer.id)
      if (!copy) continue
      syncFields(copy, layer, Object.keys(layer))
      syncFields(copy, layer, goneFields(copy, layer))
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
