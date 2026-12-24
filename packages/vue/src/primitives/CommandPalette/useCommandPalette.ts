import { computed, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'

import { fuzzySearch } from '#vue/shared/search/fuzzy'

import type { CommandPaletteGroup, CommandPaletteItem, UseCommandPaletteOptions } from './types'

const DEFAULT_RESULT_LIMIT = 12

/**
 * A command palette's search and the steps the user has opened in it. An item with children opens
 * them as a step of their own; any other runs its command and takes the palette back to the start.
 */
export function useCommandPalette(options: MaybeRefOrGetter<UseCommandPaletteOptions>) {
  const searchTerm = shallowRef('')
  const selectedId = shallowRef<string>()
  /** The steps opened, the one shown last. */
  const steps = shallowRef<CommandPaletteGroup[]>([])

  const isNested = computed(() => steps.value.length > 0)
  const filteredGroups = computed(() => {
    const { groups, resultLimit = DEFAULT_RESULT_LIMIT } = toValue(options)
    const step = steps.value.at(-1)
    const shown = step ? [step] : groups
    const items = shown.flatMap((group) => group.items)
    const query = searchTerm.value.trim()

    let results: CommandPaletteItem[]
    if (query) {
      results = fuzzySearch(items, ['label', 'description', 'keywords'], query)
    } else {
      results = items.filter((item) => !item.searchOnly)
      // The limit is for the first screen; a list somebody opened on purpose is shown whole.
      if (step) return grouped(shown, results)
    }
    return grouped(shown, results.slice(0, resultLimit))
  })

  /** Shows other steps, with a search of their own. */
  function show(next: CommandPaletteGroup[]) {
    steps.value = next
    searchTerm.value = ''
    selectedId.value = undefined
  }

  const close = () => show([])

  function navigate({ id, label, children }: CommandPaletteItem): boolean {
    if (!children?.length) return false
    show([...steps.value, { id, label, items: children }])
    return true
  }

  function navigateBack(): boolean {
    if (!isNested.value) return false
    show(steps.value.slice(0, -1))
    return true
  }

  /** Runs an item and takes the palette back to the start; one with children opens them instead. */
  function select(item: CommandPaletteItem): boolean {
    const runs = !item.disabled && !navigate(item)
    if (runs) {
      item.onSelect?.()
      close()
    }
    return runs
  }

  return {
    searchTerm,
    selectedId,
    filteredGroups,
    isNested,
    close,
    navigate,
    navigateBack,
    select
  }
}

/** The groups that hold a result, each with its results in the order they were found. */
function grouped(
  groups: CommandPaletteGroup[],
  results: CommandPaletteItem[]
): CommandPaletteGroup[] {
  return groups.flatMap((group) => {
    const own = new Set(group.items)
    const items = results.filter((item) => own.has(item))
    return items.length > 0 ? [{ ...group, items }] : []
  })
}
