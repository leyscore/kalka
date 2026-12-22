import { computed, ref, watch, type Ref } from 'vue'

import type { VariableType } from '@kalka/scene-graph'

import { groupTree, inGroup } from '@/app/editor/tokens/groups'
import { searchTokenIds, type TokenGroup, type TokenRow } from '@/app/editor/tokens/list'

/** What narrows the list of tokens: a search, the group picked in the sidebar, and types. */
export function useTokenFilter(all: Readonly<Ref<TokenGroup[]>>, search: Ref<string>) {
  /** Null shows every group. */
  const group = ref<string | null>(null)
  /** None checked shows every type. */
  const types = ref<VariableType[]>([])

  const tree = computed(() => groupTree(all.value))
  const found = computed(() =>
    searchTokenIds(
      all.value.flatMap(({ rows }) => rows),
      search.value
    )
  )

  function passes({ variable: { id, type } }: TokenRow) {
    if (found.value && !found.value.has(id)) return false
    return types.value.length === 0 || types.value.includes(type)
  }

  /** The groups with a row left to show, in list order. */
  const shown = computed(() => {
    const within = group.value
    const groups =
      within === null ? all.value : all.value.filter(({ path }) => inGroup(path, within))
    return groups
      .map(({ path, rows }) => ({ path, rows: rows.filter(passes) }))
      .filter(({ rows }) => rows.length > 0)
  })

  // A group lasts as long as it has tokens: deleting, moving or undoing can take the last one.
  watch(tree, (entries) => {
    if (entries.every(({ path }) => path !== group.value)) group.value = null
  })

  return {
    group,
    types,
    tree,
    shown,
    clear() {
      search.value = ''
      group.value = null
      types.value = []
    }
  }
}
