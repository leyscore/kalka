<script setup lang="ts">
import { TabsList, TabsRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, useTemplateRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { startBlank } from '@/app/home/start'
import { activeTabId, allTabs, showNewTab, switchTab } from '@/app/tabs'
import DocumentTab from '@/components/tab-bar/DocumentTab.vue'
import { useTabRow } from '@/components/tab-bar/useTabRow'
import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { IS_TAURI } from '@/constants'
import tabBarTheme from '@/theme/tab-bar'

/**
 * Home and the open designs beside it. The bar is always there, in the browser as in the
 * desktop app, where on its own it is the window's title bar.
 */
const { embedded = false, renaming = false } = defineProps<{
  /** Inside the editor's top bar, which sets the height and the padding. */
  embedded?: boolean
  /** The active design is being renamed: its tab shows the `rename` slot instead of its name. */
  renaming?: boolean
}>()
const emit = defineEmits<{ rename: [] }>()
defineSlots<{ rename?: () => unknown }>()

const { files } = useI18n()
const styles = tv(tabBarTheme)
const classes = useSlotClasses(
  () => styles({ embedded }),
  () => undefined
)

const designs = computed(() => allTabs.value.filter(({ isHome }) => !isHome))
const onHome = computed(() => allTabs.value.some(({ isHome, isActive }) => isHome && isActive))

const row = useTemplateRef<HTMLElement>('row')
const { overflowStart, overflowEnd, scrollTowardHidden } = useTabRow(row, { handedOver: embedded })

/** The plus gives the keyboard back, so the canvas shortcuts work in the design it starts. */
function newDesign({ currentTarget }: MouseEvent): void {
  if (currentTarget instanceof HTMLElement) currentTarget.blur()
  startBlank()
}
</script>

<template>
  <TabsRoot
    data-slot="tab-bar"
    :data-title-bar="(IS_TAURI && !embedded) || undefined"
    :model-value="activeTabId"
    :class="classes.root"
    @update:model-value="(id) => switchTab(String(id))"
  >
    <Tip side="bottom" :label="files.homePlace">
      <button
        type="button"
        data-test-id="tabbar-home"
        :aria-label="files.homePlace"
        :data-active="onHome || undefined"
        :aria-current="onHome ? 'page' : undefined"
        :class="classes.home"
        @click="showNewTab"
      >
        <icon-hugeicons-home-01 aria-hidden="true" :class="classes.newIcon" />
      </button>
    </Tip>
    <div
      ref="row"
      :data-overflow-start="overflowStart || undefined"
      :data-overflow-end="overflowEnd || undefined"
      :class="classes.scroller"
    >
      <TabsList :class="classes.list">
        <DocumentTab
          v-for="tab in designs"
          :key="tab.id"
          :tab="tab"
          :renaming="renaming && tab.isActive"
          @rename="emit('rename')"
        >
          <slot name="rename" />
        </DocumentTab>
      </TabsList>
    </div>
    <!-- Sits beside the hidden tabs; it keeps its width when it switches sides, so the overflow
         never flips back. For the pointer only: arrow keys move between tabs and bring each into
         view. -->
    <button
      v-if="overflowStart || overflowEnd"
      type="button"
      tabindex="-1"
      aria-hidden="true"
      data-test-id="tabbar-scroll"
      :data-start="!overflowEnd || undefined"
      :class="classes.scroll"
      @click="scrollTowardHidden"
    >
      <icon-hugeicons-chevron-right v-if="overflowEnd" :class="classes.scrollIcon" />
      <icon-hugeicons-chevron-left v-else :class="classes.scrollIcon" />
    </button>
    <Tip side="bottom" :label="files.newDesign">
      <button
        type="button"
        data-test-id="tabbar-new"
        :aria-label="files.newDesign"
        :class="classes.newTab"
        @click.prevent="newDesign"
      >
        <icon-hugeicons-plus :class="classes.newIcon" />
      </button>
    </Tip>
  </TabsRoot>
</template>
