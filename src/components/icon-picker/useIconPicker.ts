import { compact } from 'es-toolkit'
import { computed, shallowRef, watch, type Ref } from 'vue'

import { iconNames } from '@kalka/scene-graph'
import { useIconSearch, usePanelMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { recentIcons } from '@/app/editor/icon-picker/history'
import { browseSections, type IconSection } from '@/app/editor/icon-picker/sections'
import { useIconSets } from '@/components/icon-picker/useIconSets'
import type { AppPickerItem } from '@/components/ui/select/options'

/** What an icon picker shows, from the moment `open` turns true: icons, words and footer. */
export function useIconPicker(open: Ref<boolean>, askedSet: () => string | undefined) {
  const store = useEditorStore()
  const panels = usePanelMessages()
  const search = useIconSearch()
  const sets = useIconSets(search)

  const searching = computed(() => search.query.value.trim() !== '')

  /** The icons in the document as the picker opened. */
  const placed = shallowRef<string[]>([])
  function begin(opened: boolean) {
    if (!opened) return
    void search.loadSets()
    sets.visit(askedSet())
    placed.value = iconNames(store.graph.nodesSetting('pluginData'))
    search.want([...placed.value, ...recentIcons.value])
  }
  // The toolbar's picker comes with its button, already open.
  watch(open, begin, { immediate: true })

  function item(name: string, group?: string): AppPickerItem {
    const label = name.slice(name.indexOf(':') + 1)
    return { value: name, label, description: search.setName(name), group }
  }

  function sectionTitle(kind: IconSection['kind']): string | undefined {
    if (kind === 'placed') return panels.value.iconsInFile
    if (kind === 'recent') return panels.value.recentIcons
    return search.set.value === null ? undefined : search.setName(`${search.set.value}:`)
  }

  const items = computed(() => {
    const all = search.visible.value
    if (searching.value) return all.map((name) => item(name))
    const sections = browseSections({
      set: search.set.value,
      placed: placed.value,
      recent: recentIcons.value,
      all
    })
    return sections.flatMap(({ kind, names }) => {
      // A set alone needs no heading; the file's and the recent icons always say what they are.
      const group = kind === 'set' && sections.length === 1 ? undefined : sectionTitle(kind)
      return names.map((name) => item(name, group))
    })
  })

  /** Stands in for the icons while there are none. */
  function whyEmpty(): string {
    const text = panels.value
    if (search.failed.value) return text.iconSearchFailed
    if (search.loading.value) return searching.value ? text.searchingIcons : text.loadingIcons
    return searching.value || search.set.value !== null ? text.noIconsFound : text.iconSearchHint
  }

  /** The grid's side of the picker, as its props. */
  const grid = computed(() => ({
    items: items.value,
    loading: search.loading.value,
    hasMore: search.hasMore.value,
    emptyLabel: whyEmpty(),
    searchPlaceholder: panels.value.searchIcons
  }))

  /** The footer while no icon is highlighted: how many were found, or what is being browsed. */
  const status = computed(() => {
    const { iconSearchHint, iconResultCount, iconResultCountCapped } = panels.value
    if (!searching.value) return sets.summary.value ?? iconSearchHint
    if (search.loading.value) return ''
    const count = search.found.value
    return search.capped.value ? iconResultCountCapped({ count }) : iconResultCount(count)
  })

  function origin(name: string): string {
    return compact([search.setName(name), sets.licenseOf(name)]).join(', ')
  }

  return { search, grid, status, origin, choose: sets.choose }
}
