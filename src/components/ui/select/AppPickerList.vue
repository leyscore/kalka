<script setup lang="ts">
import { unrefElement, useInfiniteScroll } from '@vueuse/core'
import {
  ListboxContent,
  ListboxFilter,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxRoot,
  type AcceptableValue
} from 'reka-ui'
import {
  computed,
  shallowRef,
  useTemplateRef,
  watch,
  type ComponentPublicInstance,
  type VNode
} from 'vue'

import { fuzzySearch } from '@kalka/vue'

import { APP_PICKER_GRID_COLUMNS, type AppPickerTheme } from '@/theme/select/picker'

import {
  groupInOrder,
  stepRow,
  type AppPickerItem,
  type PickerItemSlots,
  type PickerWording
} from './options'

/** How many placeholders fill what the popover shows while a list, or a grid, is loading. */
const LOADING_LINES = 3
const LOADING_TILES = 7 * APP_PICKER_GRID_COLUMNS
const ROW_STEP: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 }

/** The inside of `AppPicker`: the search field, and under it the choices it leaves. */
const { hasMore, items, open, search } = defineProps<
  PickerWording & {
    heading: string
    items: AppPickerItem[]
    selected?: string
    search: 'local' | 'remote'
    /** The picker is open; it may stay drawn for a while after it closes. */
    open: boolean
    loading?: boolean
    hasMore?: boolean
    /** Thumbnails side by side rather than one choice to a line. */
    grid: boolean
    /** Whether a choice shows its description. */
    described: boolean
    classes: Readonly<Record<keyof AppPickerTheme['slots'], string>>
  }
>()
const emit = defineEmits<{
  select: [value: string]
  /** The choice under the pointer or the keys, or the one Reka holds ready for them. */
  highlight: [item: AppPickerItem | null]
  /** The highlighted choice, once the user has moved: opening the list previews nothing. */
  preview: [value: string | null]
  loadMore: []
}>()
const slots = defineSlots<PickerItemSlots & { 'search-trailing'?(): VNode[] }>()
const query = defineModel<string>('query', { required: true })
const highlighted = shallowRef<AppPickerItem | null>(null)

const matches = computed(() => {
  const term = query.value.trim()
  return term && search === 'local'
    ? fuzzySearch(items, ['label', 'description', 'group'], term)
    : items
})
const groups = computed(() => groupInOrder(matches.value))
watch(matches, () => {
  highlighted.value = null
})

function choose(picked: AcceptableValue) {
  if (typeof picked === 'string') emit('select', picked)
}

// ---- Highlight -------------------------------------------------------------------------------

/**
 * Reka highlights the chosen or first item as the list opens, ready for the keys. That is not
 * the user's doing, so the owner hears about highlights only once the pointer moves or a key is
 * pressed.
 */
const userMoved = shallowRef(false)
watch(
  () => open,
  () => {
    userMoved.value = false
  }
)

const preview = () => emit('preview', highlighted.value?.value ?? null)
watch(highlighted, (item) => {
  emit('highlight', item)
  if (userMoved.value) preview()
})

function track(payload: { value: AcceptableValue } | undefined) {
  highlighted.value = matches.value.find((item) => item.value === payload?.value) ?? null
}

function noticeUser(event: Event) {
  if (userMoved.value) return
  userMoved.value = true
  if (event.type !== 'pointermove' || !(event.target instanceof Element)) return
  // Reka does not announce the item already highlighted when the pointer lands on it.
  if (event.target.closest('[data-highlighted]')) preview()
}

// ---- Keys and scrolling ----------------------------------------------------------------------

// ListboxRoot is generic; only the method used here is spelled out.
const listbox = useTemplateRef<{ highlightItem: (value: AcceptableValue) => void }>('listbox')

/**
 * Reka steps through a listbox one item at a time. A grid is laid out horizontally, so left and
 * right move by an item and up and down are taken here to move by a row.
 */
function stepByRow(event: KeyboardEvent) {
  const rows = ROW_STEP[event.code]
  if (rows === undefined) return
  event.preventDefault()
  const list = matches.value
  const from = list.findIndex((item) => item.value === highlighted.value?.value)
  const target = list[stepRow(from, rows, APP_PICKER_GRID_COLUMNS, list.length)]
  if (target) listbox.value?.highlightItem(target.value)
}

const scroller = useTemplateRef<ComponentPublicInstance>('scroller')
useInfiniteScroll(
  () => unrefElement(scroller),
  () => emit('loadMore'),
  { distance: 120, canLoadMore: () => hasMore }
)
</script>

<template>
  <ListboxRoot
    ref="listbox"
    :orientation="grid ? 'horizontal' : 'vertical'"
    highlight-on-hover
    class="flex min-h-0 flex-1 flex-col"
    @highlight="track"
    @update:model-value="choose"
    @pointermove.capture="noticeUser"
    @keydown.capture="noticeUser"
    @keydown="grid && stepByRow($event)"
  >
    <div :class="classes.search">
      <icon-hugeicons-search-01 :class="classes.searchIcon" />
      <ListboxFilter
        v-model="query"
        :aria-label="searchPlaceholder"
        :placeholder="searchPlaceholder"
        :class="classes.input"
        auto-focus
      />
      <slot name="search-trailing" />
    </div>
    <ListboxContent ref="scroller" :aria-label="heading" :class="classes.list">
      <template v-if="groups.length === 0">
        <div v-if="loading" :class="classes.group">
          <span class="sr-only" role="status">{{ emptyLabel }}</span>
          <span
            v-for="index in grid ? LOADING_TILES : LOADING_LINES"
            :key="index"
            aria-hidden="true"
            :class="classes.placeholder"
          />
        </div>
        <p v-else :class="classes.empty">{{ emptyLabel }}</p>
      </template>
      <ListboxGroup v-for="[name, members] in groups" :key="name" :class="classes.group">
        <ListboxGroupLabel v-if="name" :class="classes.groupLabel">{{ name }}</ListboxGroupLabel>
        <!-- Reka marks a disabled option with data-disabled only; aria-disabled tells assistive technology. -->
        <ListboxItem
          v-for="item in members"
          :key="item.value"
          v-bind="{ value: item.value, disabled: item.disabled }"
          :aria-disabled="item.disabled || undefined"
          :aria-label="grid ? item.label : undefined"
          :data-selected="item.value === selected || undefined"
          :class="classes.item"
        >
          <span v-if="slots.leading" :class="classes.leading">
            <slot name="leading" :item="item" />
          </span>
          <span :class="classes.text">
            <span :class="classes.label">{{ item.label }}</span>
            <span v-if="described && item.description" :class="classes.description">
              {{ item.description }}
            </span>
          </span>
          <icon-hugeicons-check v-if="item.value === selected" :class="classes.check" />
        </ListboxItem>
      </ListboxGroup>
    </ListboxContent>
  </ListboxRoot>
</template>
