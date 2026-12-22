<script lang="ts">
import type { PopoverContentProps } from 'reka-ui'

import type { ThemeUI } from '@/components/ui/styles'
import type { AppPickerTheme } from '@/theme/select/picker'

import type { AppPickerItem, PickerWording } from './options'

export type { AppPickerItem } from './options'

export interface AppPickerProps extends PickerWording {
  /** The open list's title, also its accessible name. */
  heading: string
  /** A tooltip on the trigger. */
  tooltip?: string
  side?: PopoverContentProps['side']
  align?: PopoverContentProps['align']

  items: AppPickerItem[]
  /** The current choice, which carries a check. */
  selected?: string
  /**
   * `local` filters `items` by the query itself; `remote` shows `items` as given, for an owner
   * that searches through `v-model:query`.
   */
  search?: 'local' | 'remote'
  /** The items are still coming: placeholders stand in, and `emptyLabel` is announced. */
  loading?: boolean
  /** More items exist past the shown ones; scrolling near the end emits `loadMore`. */
  hasMore?: boolean

  density?: 'compact' | 'comfortable'
  /**
   * `grid` shows only each item's thumbnail, eight to a row, and hands the highlighted item to
   * the footer to name it: for choosing by sight among many, such as icons.
   */
  layout?: 'list' | 'grid'
  ui?: ThemeUI<AppPickerTheme>
}
</script>

<script setup lang="ts">
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { shallowRef, watch, type VNode } from 'vue'

import { useI18n, useRetainedPopup } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/select/picker'

import AppPickerList from './AppPickerList.vue'
import type { PickerItemSlots } from './options'

/**
 * A titled popover with a searchable list to choose from: variables, styles, components, icons.
 * Choosing closes it.
 */
const {
  align = 'start',
  density = 'comfortable',
  layout = 'list',
  search = 'local',
  side = 'left',
  ui
} = defineProps<AppPickerProps>()
const emit = defineEmits<{
  /** The item under the pointer or the keys, so the owner can preview it. */
  highlight: [value: string | null]
  select: [value: string]
  loadMore: []
}>()
const slots = defineSlots<
  PickerItemSlots & {
    /** The control that opens the picker. */
    trigger(): VNode[]
    /** A control at the end of the search field that narrows the list, such as a category. */
    'search-trailing'?(): VNode[]
    /** Under the list; `highlighted` is the item under the pointer or the keys. */
    footer?(props: { close: () => void; highlighted: AppPickerItem | null }): VNode[]
  }
>()
const open = defineModel<boolean>('open', { default: false })
const query = defineModel<string>('query', { default: '' })
const highlighted = shallowRef<AppPickerItem | null>(null)

const { common } = useI18n()
const { portalActive } = useRetainedPopup(open, () => close())
const picker = tv(theme)
const classes = useSlotClasses(
  () => picker({ density: density, layout: layout }),
  () => ui
)

function close() {
  open.value = false
}

function choose(value: string) {
  close()
  emit('select', value)
}

// However the list closes, by the user or the owner, it opens again unfiltered.
watch(open, (opened) => {
  if (!opened) query.value = ''
})
</script>

<template>
  <PopoverRoot v-model:open="open">
    <Tip :label="tooltip" :disabled="!tooltip" as-child>
      <PopoverTrigger as-child><slot name="trigger" /></PopoverTrigger>
    </Tip>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        v-bind="{ side, align, sideOffset: 8, collisionPadding: 8 }"
        :aria-label="heading"
        :class="classes.content"
        @open-auto-focus.prevent
      >
        <div :class="classes.header">
          <h3 :class="classes.title">{{ heading }}</h3>
          <PopoverClose as-child>
            <IconButton :label="closeLabel ?? common.close">
              <icon-hugeicons-x class="size-3.5" />
            </IconButton>
          </PopoverClose>
        </div>
        <AppPickerList
          v-model:query="query"
          v-bind="{ heading, items, selected, search, searchPlaceholder, emptyLabel }"
          :classes="classes"
          :grid="layout === 'grid'"
          :described="density === 'comfortable'"
          :loading="loading"
          :has-more="open && hasMore"
          :open="open"
          @select="choose"
          @highlight="highlighted = $event"
          @preview="emit('highlight', $event)"
          @load-more="emit('loadMore')"
        >
          <template v-if="slots.leading" #leading="{ item }">
            <slot name="leading" :item="item" />
          </template>
          <template #search-trailing><slot name="search-trailing" /></template>
        </AppPickerList>
        <div v-if="slots.footer" :class="classes.footer">
          <slot name="footer" :highlighted="highlighted" :close="close" />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
