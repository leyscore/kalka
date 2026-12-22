import { computed, onScopeDispose, ref, watch } from 'vue'

import {
  editWritten,
  elementStates,
  newStateCase,
  pageElement,
  pageWidths,
  setStateValue,
  stateKey,
  type ElementState,
  type NewHTMLState,
  type PageWidths
} from '@kalka/scene-graph'
import { useSceneComputed, useStateMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { addPageState, removePageState, setPageStateValue } from '@/app/editor/page-states/edit'
import { stateName } from '@/app/editor/page-states/names'
import { openPageState } from '@/app/editor/page-states/preview'
import {
  DRAWN_CONTENT,
  startingValue,
  USUAL_SCREENS,
  type NamedProperty
} from '@/app/editor/page-states/properties'
import { toast } from '@/app/shell/ui'

/** A state chosen in the menu, of which the page's code says nothing yet. */
interface NewState {
  when: NewHTMLState
  state: ElementState
}

/** The states the page's code gives the selected layer, and how to change them. */
export function usePageStates() {
  const store = useEditorStore()
  const texts = useStateMessages()
  const preview = openPageState(store)

  const target = useSceneComputed(() => {
    const [id, ...others] = store.state.selectedIds
    const layer = id && others.length === 0 ? store.graph.getNode(id) : undefined
    // A new object each time: the artboard changes in place, its code with it.
    return layer ? pageElement(store.graph, layer) : null
  })
  const written = computed(() => target.value?.artboard.written)
  const element = computed(
    () => target.value && `${target.value.artboard.id} ${target.value.element}`
  )

  const added = ref<NewState | null>(null)
  const opened = ref<string | null>(null)
  watch(element, () => {
    added.value = null
    opened.value = null
  })

  const states = computed((): readonly ElementState[] => {
    if (!target.value || !written.value) return []
    const known = elementStates(target.value)
    const fresh = added.value?.state
    return fresh && known.every(({ key }) => key !== fresh.key) ? [...known, fresh] : known
  })
  const screens = computed(() => {
    const own = written.value ? pageWidths(written.value) : []
    return own.length > 0 ? own : USUAL_SCREENS
  })

  function layerOf(id: number): string | undefined {
    const root = target.value?.artboard
    const layers = root ? [{ node: root }, ...store.graph.flattenTree(root.id)] : []
    return layers.find(({ node }) => node.writtenElement === id)?.node.name
  }
  const nameOf = (state: Parameters<typeof stateName>[0]) =>
    target.value ? stateName(state, target.value, layerOf, texts.value) : ''

  /** Says so when the page's code could not be changed, which then is as it was. */
  async function check(change: Promise<boolean>): Promise<boolean> {
    const isDone = await change
    if (!isDone) toast.warning(texts.value.refused)
    return isDone
  }

  function add(when: NewHTMLState, widths?: Pick<PageWidths, 'min' | 'max'>): void {
    const layer = target.value
    if (!layer) return
    const state = newStateCase(layer.element, when, widths)
    const key = stateKey(state)
    opened.value = key
    if (states.value.some((known) => known.key === key)) return
    added.value = { when, state: { ...state, key, values: [], others: 0 } }
    // A pseudo-element draws nothing until it has a content.
    if (when.pseudo) set(key, 'content', DRAWN_CONTENT[when.pseudo])
  }

  function set(key: string, name: string, value: string | null): void {
    const layer = target.value
    const state = states.value.find((known) => known.key === key)
    if (!layer || !state) return
    const fresh = added.value
    if (state.values.length > 0) void check(setPageStateValue(store, layer, state, name, value))
    else if (fresh && value !== null)
      void check(addPageState(store, layer, fresh.when, name, value))
  }

  function start(key: string, name: NamedProperty): void {
    if (target.value) set(key, name, startingValue(name, target.value.layer))
  }

  function remove(key: string): void {
    const layer = target.value
    const state = states.value.find((known) => known.key === key)
    if (!layer || !state) return
    if (added.value?.state.key === key) added.value = null
    if (opened.value === key) opened.value = null
    if (state.values.length > 0) void check(removePageState(store, layer, state))
  }

  const toggle = (key: string) => (opened.value = opened.value === key ? null : key)

  /** Shows a value on the canvas while it is picked. */
  function draft(key: string, name: string, value: string): void {
    const layer = target.value
    if (!layer || !preview.value) return
    preview.value = {
      ...preview.value,
      draft: editWritten(layer.artboard.written, (source) => {
        setStateValue(source, layer.element, key, name, value)
      })
    }
  }

  watch([opened, states, texts], () => {
    const state = states.value.find(({ key }) => key === opened.value)
    preview.value =
      state && target.value
        ? { artboardId: target.value.artboard.id, when: state, label: nameOf(state), draft: null }
        : null
  })
  onScopeDispose(() => (preview.value = null))

  return { target, states, screens, opened, nameOf, add, set, start, remove, toggle, draft }
}
