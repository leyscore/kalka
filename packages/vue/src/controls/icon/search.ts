import { tryOnScopeDispose, watchDebounced } from '@vueuse/core'
import { computed, ref, shallowRef, watch } from 'vue'

import { useIconCatalogue } from '#vue/controls/icon/catalogue'
import { useIconPreviews } from '#vue/controls/icon/previews'
import { useEditor } from '#vue/editor/context'

/** How long typing pauses before it is searched for. */
const TYPING_PAUSE_MS = 250
/** The most icons a search over every set returns, and one within a set: Iconify allows 999. */
const SEARCH_LIMIT = 64
const SET_SEARCH_LIMIT = 999
/** How many icons show at first, and how many more each time the end of the list comes near. */
const PAGE_SIZE = 96

interface IconAnswer {
  names: string[]
  /** Whether it stopped at the limit: Iconify does not say how many more there are. */
  capped: boolean
}

/**
 * The icons that match `query`, in the chosen set or in all of them. A set without a query lists
 * all its icons. Only the answer to the latest question counts.
 */
export function useIconSearch() {
  const editor = useEditor()
  const { sets, setsLoading, loadSets, learn, setName } = useIconCatalogue()
  const { previews, want } = useIconPreviews()

  const query = ref('')
  /** The chosen set's prefix, or null for every set. */
  const set = ref<string | null>(null)
  const answer = shallowRef<IconAnswer | null>(null)
  const status = ref<'idle' | 'loading' | 'failed'>('idle')
  const shown = ref(PAGE_SIZE)
  /** Which question is the latest. */
  let question = 0

  async function find(term: string, prefix: string | null, isLatest: () => boolean) {
    if (!term) {
      const names = prefix ? await editor.iconProvider.browse(prefix) : []
      return { names, capped: false }
    }
    const limit = prefix ? SET_SEARCH_LIMIT : SEARCH_LIMIT
    const found = await editor.iconProvider.search(term, { limit, prefix: prefix ?? undefined })
    if (isLatest()) learn(Object.entries(found.collections))
    return { names: found.icons, capped: found.icons.length >= limit }
  }

  /** Marks what shows as outdated at once, well before the new answer is in. */
  function ask(): void {
    question++
    shown.value = PAGE_SIZE
    const asksNothing = !query.value.trim() && set.value === null
    status.value = asksNothing ? 'idle' : 'loading'
    if (asksNothing) answer.value = null
  }

  async function search(): Promise<void> {
    if (status.value === 'idle') return
    const asked = question
    const isLatest = () => asked === question
    try {
      const found = await find(query.value.trim(), set.value, isLatest)
      if (!isLatest()) return
      answer.value = found
      status.value = 'idle'
    } catch {
      if (isLatest()) status.value = 'failed'
    }
  }

  watch(query, ask, { flush: 'sync' })
  watchDebounced(query, search, { debounce: TYPING_PAUSE_MS })
  // A set is chosen with a click, so there is no pause to wait for.
  watch(set, () => {
    ask()
    void search()
  })
  tryOnScopeDispose(() => question++)

  const found = computed(() => answer.value?.names.length ?? 0)
  const visible = computed(() => answer.value?.names.slice(0, shown.value) ?? [])
  const hasMore = computed(() => found.value > shown.value)
  watch(visible, want, { immediate: true })

  return {
    query,
    set,
    /** Every set there is, once `loadSets` is done. */
    sets,
    setsLoading,
    loadSets,
    setName,

    /** The icons to show now; `loadMore` adds the next ones while there are any. */
    visible,
    hasMore,
    loadMore: () => {
      if (hasMore.value) shown.value += PAGE_SIZE
    },
    /** How many icons match, and whether there are more than that. */
    found,
    capped: computed(() => answer.value?.capped ?? false),
    loading: computed(() => status.value === 'loading'),
    failed: computed(() => status.value === 'failed'),

    /** The SVG markup of the icons drawn so far. */
    previews,
    /** Asks for the drawings of icons that are shown without being searched for. */
    want
  }
}
