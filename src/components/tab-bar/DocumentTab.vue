<script setup lang="ts">
import { TabsTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useI18n } from '@kalka/vue'

import { closeTab, type TabSummary } from '@/app/tabs'
import PreparationIndicator from '@/components/preparation/tab/Indicator.vue'
import TabWindowMenu from '@/components/tab-bar/TabWindowMenu.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'
import tabBarTheme from '@/theme/tab-bar'

/**
 * One open design in the row: its name, a dot while it has unsaved changes, and its close button.
 * A middle click closes it too. While it is renamed, the slot takes the place of its name.
 */
const { tab, renaming = false } = defineProps<{ tab: TabSummary; renaming?: boolean }>()
const emit = defineEmits<{ rename: [] }>()
defineSlots<{ default?: () => unknown }>()

const { files } = useI18n()
const styles = tv(tabBarTheme)
const classes = useSlotClasses(
  () => styles({ active: tab.isActive }),
  () => undefined
)

function renameWhenInFront(): void {
  if (tab.isActive) emit('rename')
}
</script>

<template>
  <TabWindowMenu :tab-id="tab.id">
    <div
      data-slot="tab-item"
      :data-active="tab.isActive || undefined"
      :class="classes.item"
      @mousedown.middle.prevent="closeTab(tab.id)"
    >
      <div v-if="renaming" :class="classes.renaming"><slot /></div>
      <TabsTrigger
        v-else
        data-test-id="tabbar-tab"
        :value="tab.id"
        :data-active="tab.isActive || undefined"
        :data-dirty="tab.isDirty || undefined"
        :class="classes.trigger"
        @dblclick="renameWhenInFront"
      >
        <PreparationIndicator v-if="tab.isPreparing" :progress="tab.preparationProgress" />
        <span :class="classes.label">{{ tab.name }}</span>
        <Tip v-if="tab.isDirty" side="bottom" :label="files.unsavedChanges">
          <span role="img" :class="classes.dirtyDot" :aria-label="files.unsavedChanges" />
        </Tip>
      </TabsTrigger>
      <Tip side="bottom" :label="files.closeTab({ name: tab.name })">
        <button
          type="button"
          tabindex="-1"
          data-test-id="tabbar-close"
          :data-active="tab.isActive || undefined"
          :class="classes.close"
          :aria-label="files.closeTab({ name: tab.name })"
          @click.stop="closeTab(tab.id)"
        >
          <icon-hugeicons-x :class="classes.closeIcon" />
        </button>
      </Tip>
    </div>
  </TabWindowMenu>
</template>
