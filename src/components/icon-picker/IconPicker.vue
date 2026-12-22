<script setup lang="ts">
import { compact } from 'es-toolkit'
import { computed, shallowRef, watch } from 'vue'

import { iconNames } from '@kalka/scene-graph'
import { useCommonMessages, useIconSearch, usePanelMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { recentIcons, rememberIcon } from '@/app/editor/icon-picker/history'
import { browseSections, type IconSection } from '@/app/editor/icon-picker/sections'
import IconPreview from '@/components/icon-picker/IconPreview.vue'
import IconSetSelect from '@/components/icon-picker/IconSetSelect.vue'
import { useIconSets } from '@/components/icon-picker/useIconSets'
import AppPicker, {
  type AppPickerItem,
  type AppPickerProps
} from '@/components/ui/select/AppPicker.vue'

/** Picks an icon from the open icon sets, by sight or by name. The `trigger` slot opens it. */
const {
  heading,
  selected,
  tooltip,
  set: askedSet,
  side = 'left',
  align = 'start'
} = defineProps<
  Pick<AppPickerProps, 'heading' | 'selected' | 'tooltip' | 'side' | 'align'> & {
    /** The set to open on, by prefix, such as a swapped icon's own; else the last one chosen. */
    set?: string
  }
>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ select: [name: string] }>()

const store = useEditorStore()
const panels = usePanelMessages()
const common = useCommonMessages()
const search = useIconSearch()
const { query, set, visible, hasMore, loading, failed, previews } = search
const { visit, choose, summary, licenseOf } = useIconSets(search)

const searching = computed(() => query.value.trim() !== '')

/** The icons in the document as the picker opened. */
const placed = shallowRef<string[]>([])
watch(open, (opened) => {
  if (!opened) return
  void search.loadSets()
  visit(askedSet)
  placed.value = iconNames(store.graph.nodesSetting('pluginData'))
  search.want([...placed.value, ...recentIcons.value])
})

function item(name: string, group?: string): AppPickerItem {
  const label = name.slice(name.indexOf(':') + 1)
  return { value: name, label, description: search.setName(name), group }
}

function sectionTitle(kind: IconSection['kind']): string | undefined {
  if (kind === 'placed') return panels.value.iconsInFile
  if (kind === 'recent') return panels.value.recentIcons
  return set.value === null ? undefined : search.setName(`${set.value}:`)
}

const items = computed(() => {
  if (searching.value) return visible.value.map((name) => item(name))
  const sections = browseSections({
    set: set.value,
    placed: placed.value,
    recent: recentIcons.value,
    all: visible.value
  })
  return sections.flatMap(({ kind, names }) => {
    // A set alone needs no heading; the file's and the recent icons always say what they are.
    const group = kind === 'set' && sections.length === 1 ? undefined : sectionTitle(kind)
    return names.map((name) => item(name, group))
  })
})

/** Stands in for the icons while there are none. */
const emptyLabel = computed(() => {
  const text = panels.value
  if (failed.value) return text.iconSearchFailed
  if (loading.value) return searching.value ? text.searchingIcons : text.loadingIcons
  return searching.value || set.value !== null ? text.noIconsFound : text.iconSearchHint
})

/** The footer while no icon is highlighted: how many were found, or what is being browsed. */
const status = computed(() => {
  if (!searching.value) return summary.value ?? panels.value.iconSearchHint
  if (loading.value) return ''
  const count = search.found.value
  return search.capped.value
    ? panels.value.iconResultCountCapped({ count })
    : panels.value.iconResultCount(count)
})

function origin(name: string): string {
  return compact([search.setName(name), licenseOf(name)]).join(' · ')
}

function pick(name: string) {
  rememberIcon(name)
  emit('select', name)
}
</script>

<template>
  <AppPicker
    v-model:open="open"
    v-model:query="query"
    layout="grid"
    search="remote"
    :heading
    :selected
    :tooltip
    :side
    :align
    :items
    :loading
    :has-more="hasMore"
    :search-placeholder="panels.searchIcons"
    :empty-label="emptyLabel"
    :close-label="common.close"
    @load-more="search.loadMore"
    @select="pick"
  >
    <template #trigger><slot name="trigger" /></template>
    <template #search-trailing>
      <IconSetSelect
        :model-value="set"
        :sets="search.sets.value"
        :loading="search.setsLoading.value"
        @update:model-value="choose"
      />
    </template>
    <template #leading="{ item: { value } }">
      <IconPreview :svg="previews.get(value)" class="size-5 text-surface" />
    </template>
    <template v-if="items.length > 0" #footer="{ highlighted }">
      <p class="flex h-5 items-center gap-1.5 truncate px-1 text-[11px] text-muted">
        <span v-if="!highlighted" class="truncate">{{ status }}</span>
        <template v-else>
          <span class="truncate text-surface">{{ highlighted.label }}</span>
          <span class="truncate">{{ origin(highlighted.value) }}</span>
        </template>
      </p>
    </template>
  </AppPicker>
</template>
