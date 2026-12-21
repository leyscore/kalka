<script lang="ts">
import type { VNode } from 'vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { AppPickerTheme } from '@/theme/select/picker'

export interface AppPickerItem {
  value: string
  label: string
  description?: string
  /** Items keep their order; a group shows where its first item does. */
  group?: string
  disabled?: boolean
}

export interface AppPickerProps {
  /** The open list's title, also its accessible name. */
  heading: string
  items: AppPickerItem[]
  searchPlaceholder: string
  emptyLabel: string
  closeLabel: string
  /** The current choice, which carries a check. */
  selected?: string
  /** A tooltip on the trigger. */
  tooltip?: string
  density?: 'compact' | 'comfortable'
  /**
   * `grid` shows only each item's thumbnail, eight to a row, and hands the highlighted item to
   * the footer to name it: for choosing by sight among many, such as icons.
   */
  layout?: 'list' | 'grid'
  /** More items exist past the shown ones; scrolling near the end emits `loadMore`. */
  hasMore?: boolean
  /** The items are still coming: placeholders stand in, and `emptyLabel` is announced. */
  loading?: boolean
  /**
   * `local` filters `items` by the query itself; `remote` shows `items` as given, for an owner
   * that searches through `v-model:query`.
   */
  search?: 'local' | 'remote'
  side?: 'left' | 'right' | 'top' | 'bottom'
  align?: 'start' | 'center' | 'end'
  ui?: ThemeUI<AppPickerTheme>
}

export interface AppPickerSlots {
  /** The control that opens the picker. */
  trigger(): VNode[]
  /** A thumbnail or icon before an item's label. */
  leading?(props: { item: AppPickerItem }): VNode[]
  /** A control at the end of the search field that narrows the list, such as a category. */
  'search-trailing'?(): VNode[]
  /** Under the list; `highlighted` is the item under the pointer or the keys. */
  footer?(props: { close: () => void; highlighted: AppPickerItem | null }): VNode[]
}
</script>

<script setup lang="ts">
import { unrefElement, useInfiniteScroll } from '@vueuse/core'
import {
  ListboxContent,
  ListboxFilter,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxRoot,
  PopoverClose,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
  type AcceptableValue
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, shallowRef, useTemplateRef, watch, type ComponentPublicInstance } from 'vue'

import { fuzzySearch, useRetainedPopup } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'
import theme, { APP_PICKER_GRID_COLUMNS } from '@/theme/select/picker'

import { groupInOrder, stepRow } from './options'

/** Rows of placeholders a loading grid fills, about what the popover shows. */
const LOADING_GRID_ROWS = 7
const LOADING_LIST_ROWS = 3
const ROW_STEP: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 }

const props = withDefaults(defineProps<AppPickerProps>(), {
  density: 'comfortable',
  layout: 'list',
  hasMore: false,
  loading: false,
  search: 'local',
  side: 'left',
  align: 'start'
})
/** `highlight` follows the item under the pointer or the keys, so the owner can preview it. */
const emit = defineEmits<{ select: [value: string]; loadMore: []; highlight: [value: string | null] }>()
const slots = defineSlots<AppPickerSlots>()
const open = defineModel<boolean>('open', { default: false })
const query = defineModel<string>('query', { default: '' })
const { portalActive } = useRetainedPopup(open, () => close())

const picker = tv(theme)
const classes = useSlotClasses(
  () => picker({ density: props.density, layout: props.layout }),
  () => props.ui
)
const grid = computed(() => props.layout === 'grid')
const placeholders = computed(() =>
  grid.value ? APP_PICKER_GRID_COLUMNS * LOADING_GRID_ROWS : LOADING_LIST_ROWS
)

const matches = computed(() => {
  const term = query.value.trim()
  if (!term || props.search === 'remote') return props.items
  return fuzzySearch(props.items, ['label', 'description', 'group'], term)
})
const groups = computed(() => groupInOrder(matches.value))

function close() {
  open.value = false
}

function choose(picked: AcceptableValue) {
  if (typeof picked !== 'string') return
  close()
  emit('select', picked)
}

// ---- Highlight -------------------------------------------------------------------------------

const highlighted = shallowRef<AppPickerItem | null>(null)
/**
 * Reka highlights the chosen or first item as the list opens, ready for the keys. That is not
 * the user's doing, so the owner hears about highlights only once the pointer moves or a key is
 * pressed: opening the list previews nothing.
 */
const userMoved = shallowRef(false)

function track(payload: { value: AcceptableValue } | undefined) {
  highlighted.value = matches.value.find((item) => item.value === payload?.value) ?? null
}

function noticeUser(event: Event) {
  if (userMoved.value) return
  userMoved.value = true
  // Reka does not announce the item already highlighted when the pointer lands on it.
  if (
    event.type === 'pointermove' &&
    event.target instanceof Element &&
    event.target.closest('[data-highlighted]')
  ) {
    emit('highlight', highlighted.value?.value ?? null)
  }
}

watch(highlighted, (item) => {
  if (userMoved.value) emit('highlight', item?.value ?? null)
})
watch(matches, () => {
  highlighted.value = null
})
watch(open, (opened) => {
  userMoved.value = false
  // However the list closes, by the user or the owner, it opens again unfiltered.
  if (!opened) query.value = ''
})

// ---- Keys and scrolling ----------------------------------------------------------------------

// ListboxRoot is generic; only the method used here is spelled out.
const listbox = useTemplateRef<{ highlightItem: (value: AcceptableValue) => void }>('listboxRoot')
/**
 * Reka steps through a listbox one item at a time. A grid is laid out horizontally, so left and
 * right move by an item and up and down are taken here to move by a row.
 */
function stepByRow(event: KeyboardEvent) {
  const rows = ROW_STEP[event.code]
  if (!grid.value || rows === undefined) return
  event.preventDefault()
  const list = matches.value
  const from = list.findIndex((item) => item.value === highlighted.value?.value)
  const target = list[stepRow(from, rows, APP_PICKER_GRID_COLUMNS, list.length)]
  if (target) listbox.value?.highlightItem(target.value)
}

const content = useTemplateRef<ComponentPublicInstance>('listContent')
useInfiniteScroll(
  () => unrefElement(content),
  () => emit('loadMore'),
  { distance: 120, canLoadMore: () => open.value && props.hasMore }
)
</script>

<template>
  <PopoverRoot v-model:open="open">
    <Tip as-child :label="props.tooltip" :disabled="!props.tooltip">
      <PopoverTrigger as-child>
        <slot name="trigger" />
      </PopoverTrigger>
    </Tip>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        :side="props.side"
        :align="props.align"
        :side-offset="8"
        :collision-padding="8"
        :aria-label="props.heading"
        :class="classes.content"
        @open-auto-focus.prevent
      >
        <div :class="classes.header">
          <h3 :class="classes.title">{{ props.heading }}</h3>
          <PopoverClose as-child>
            <IconButton :label="props.closeLabel"><icon-hugeicons-x class="size-3.5" /></IconButton>
          </PopoverClose>
        </div>
        <ListboxRoot
          ref="listboxRoot"
          class="flex min-h-0 flex-1 flex-col"
          highlight-on-hover
          :orientation="grid ? 'horizontal' : 'vertical'"
          @update:model-value="choose"
          @highlight="track"
          @keydown="stepByRow"
          @keydown.capture="noticeUser"
          @pointermove.capture="noticeUser"
        >
          <div :class="classes.search">
            <icon-hugeicons-search-01 :class="classes.searchIcon" />
            <ListboxFilter
              v-model="query"
              auto-focus
              :placeholder="props.searchPlaceholder"
              :aria-label="props.searchPlaceholder"
              :class="classes.input"
            />
            <slot name="search-trailing" />
          </div>
          <ListboxContent ref="listContent" :aria-label="props.heading" :class="classes.list">
            <div v-if="groups.length === 0 && props.loading" :class="classes.group">
              <span class="sr-only" role="status">{{ props.emptyLabel }}</span>
              <span
                v-for="index in placeholders"
                :key="index"
                aria-hidden="true"
                :class="classes.placeholder"
              />
            </div>
            <p v-else-if="groups.length === 0" :class="classes.empty">{{ props.emptyLabel }}</p>
            <ListboxGroup v-for="[group, entries] in groups" :key="group" :class="classes.group">
              <ListboxGroupLabel v-if="group" :class="classes.groupLabel">{{ group }}</ListboxGroupLabel>
              <!-- Reka marks a disabled option with data-disabled only; aria-disabled tells assistive technology. -->
              <ListboxItem
                v-for="item in entries"
                :key="item.value"
                :value="item.value"
                :disabled="item.disabled"
                :aria-disabled="item.disabled || undefined"
                :aria-label="grid ? item.label : undefined"
                :data-selected="item.value === props.selected || undefined"
                :class="classes.item"
              >
                <span v-if="slots.leading" :class="classes.leading">
                  <slot name="leading" :item="item" />
                </span>
                <span :class="classes.text">
                  <span :class="classes.label">{{ item.label }}</span>
                  <span
                    v-if="item.description && props.density === 'comfortable'"
                    :class="classes.description"
                  >
                    {{ item.description }}
                  </span>
                </span>
                <icon-hugeicons-check v-if="item.value === props.selected" :class="classes.check" />
              </ListboxItem>
            </ListboxGroup>
          </ListboxContent>
        </ListboxRoot>
        <div v-if="slots.footer" :class="classes.footer">
          <slot name="footer" :close="close" :highlighted="highlighted" />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
