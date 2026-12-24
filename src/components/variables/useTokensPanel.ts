import { isEqual } from 'es-toolkit/predicate'
import { createContext } from 'reka-ui'
import { computed, ref, shallowRef, watch, type Ref } from 'vue'

import type { VariableCollection, VariableType } from '@kalka/scene-graph'
import { useI18n, useSceneComputed, useVariables } from '@kalka/vue'

import { keepUnchangedRows, tokenGroups, type TokenGroup } from '@/app/editor/tokens/list'
import { useTokenEdits } from '@/components/variables/useTokenEdits'
import { useTokenFilter } from '@/components/variables/useTokenFilter'

/** What a compact panel shows over its list. */
type Detail = { view: 'token'; id: string } | { view: 'tokens' | 'collection' | 'stylesheet' }

/** What the panel asks of the list on screen. */
export interface TokenListHandle {
  /** Puts the keyboard on the list, so arrows, Delete and undo act there. */
  focus: () => void
  /** Opens a token's name for typing. */
  rename: (id: string) => void
}

/**
 * The state every part of the variables panel shares: the collection on screen, what of it the
 * list shows, what is selected, and the edits that change more than one of these. `compact` is
 * whether the panel shows one thing at a time.
 */
export function createTokensPanel(compact: Readonly<Ref<boolean>>) {
  const { variables: messages } = useI18n()
  const { editor, collections, activeCollectionId, searchTerm, ...commands } = useVariables()
  const edits = useTokenEdits(editor, (name) => messages.value.duplicateName({ name }))

  /** The same object until something about the collection changes, so its tokens can stay drawn. */
  const collection = computed<VariableCollection | null>((before) => {
    const current = collections.value.find(({ id }) => id === activeCollectionId.value) ?? null
    return before && isEqual(before, current) ? before : current
  })
  const members = useSceneComputed(() =>
    collection.value ? [...editor.getVariablesForCollection(collection.value.id)] : []
  )
  /** Every token of the collection, shown or not. */
  const groups = computed<TokenGroup[]>((before) =>
    collection.value
      ? keepUnchangedRows(tokenGroups(editor.graph, collection.value, members.value), before)
      : []
  )
  const rowsById = computed(
    () =>
      new Map(
        groups.value.flatMap(({ rows }) => rows.map((row) => [row.variable.id, row] as const))
      )
  )
  const filter = useTokenFilter(groups, searchTerm)

  const selected = ref<string[]>([])
  /** The tokens a new group is being named for, whose field then opens for typing. */
  const grouping = ref<string[] | null>(null)
  /** Outlives `detailOpen`, so that what slides away does not change on its way out. */
  const detail = shallowRef<Detail | null>(null)
  const detailOpen = ref(false)
  /** The one mode a compact list has room for. */
  const shownModeId = ref('')
  const list = shallowRef<TokenListHandle | null>(null)
  /** Whether a wide panel shows the CSS: names, expressions and the stylesheet. */
  const codeShown = ref(false)
  /** Whether a page has its sidebar put away. */
  const sidebarFolded = ref(false)

  /** The token being edited: the only one selected or, when compact, the one opened. */
  const editedRow = computed(() => {
    if (!compact.value)
      return selected.value.length === 1 ? rowsById.value.get(selected.value[0]) : undefined
    return detail.value?.view === 'token' ? rowsById.value.get(detail.value.id) : undefined
  })
  /** The tokens edited together, if any. */
  const editedTogether = computed(
    () => grouping.value ?? (selected.value.length > 1 ? selected.value : null)
  )

  function open(next: Detail) {
    detail.value = next
    detailOpen.value = true
  }

  function close() {
    detailOpen.value = false
    selected.value = []
    grouping.value = null
  }

  watch(
    collection,
    (current) => {
      const modes = current?.modes ?? []
      if (modes.every(({ modeId }) => modeId !== shownModeId.value))
        shownModeId.value = current?.defaultModeId ?? ''
    },
    { immediate: true }
  )
  watch(collections, (current) => {
    if (current.every(({ id }) => id !== activeCollectionId.value))
      activeCollectionId.value = current.at(0)?.id ?? ''
  })
  watch(activeCollectionId, () => {
    filter.group.value = null
    close()
  })
  watch(selected, (ids) => {
    grouping.value = null
    if (!compact.value || ids.length === 0) return
    open(ids.length === 1 ? { view: 'token', id: ids[0] } : { view: 'tokens' })
  })

  // An undo, or someone else, can delete the tokens being worked on.
  watch(rowsById, (rows) => {
    if (grouping.value?.some((id) => !rows.has(id)))
      grouping.value = grouping.value.filter((id) => rows.has(id))
    if (detail.value?.view === 'token' && !rows.has(detail.value.id)) close()
  })
  // What a filter hides must not be edited or deleted by surprise, so it leaves the selection.
  watch(filter.shown, (shown) => {
    const ids = new Set(shown.flatMap(({ rows }) => rows.map(({ variable }) => variable.id)))
    if (selected.value.some((id) => !ids.has(id)))
      selected.value = selected.value.filter((id) => ids.has(id))
  })

  return {
    ...commands,
    editor,
    collections,
    collectionId: activeCollectionId,
    collection,
    search: searchTerm,
    filter,
    tokenCount: computed(() => members.value.length),
    selected,
    grouping,
    detail,
    detailOpen,
    shownModeId,
    list,
    codeShown,
    sidebarFolded,
    editedRow,
    editedTogether,
    open,
    close,
    detach: (id: string, modeId: string) => edits.detach(id, modeId),

    /** Hands the keyboard back once a field is done with it. */
    focusList() {
      if (!compact.value) list.value?.focus()
    },

    /** Nothing selected leaves the inspector to the collection and its modes. */
    showCollection() {
      selected.value = []
    },

    /** Selects the new token, with every filter that could hide it cleared. */
    add(type: VariableType) {
      filter.clear()
      const id = commands.addVariable(type)
      if (id) selected.value = [id]
    },

    /** Opens the added token's name for typing, as Figma does. */
    nameAdded() {
      const [id, ...others] = selected.value
      if (id && others.length === 0 && !compact.value) list.value?.rename(id)
    },

    duplicate(ids: readonly string[]) {
      selected.value = edits.duplicate(ids)
    },

    remove(ids: readonly string[]) {
      edits.remove(ids)
      close()
    },

    /** A list narrowed to a group follows the tokens into their new one. */
    moveToGroup(ids: readonly string[], path: string) {
      edits.moveToGroup(ids, path)
      if (filter.group.value !== null) filter.group.value = path || null
      grouping.value = null
    },

    nameGroup(ids: readonly string[]) {
      grouping.value = [...ids]
      if (compact.value) open({ view: 'tokens' })
    },

    /** Drops a token at `index` among the `visible` ones. */
    reorder(id: string, index: number, visible: readonly string[]) {
      if (collection.value) edits.reorder(collection.value.id, id, index, visible)
    }
  }
}

export type TokensPanelContext = ReturnType<typeof createTokensPanel>

export const [useTokensPanel, provideTokensPanel] = createContext<TokensPanelContext>('TokensPanel')
