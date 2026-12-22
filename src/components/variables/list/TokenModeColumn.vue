<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { VariableCollection, VariableCollectionMode } from '@kalka/scene-graph'

import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { slotClasses } from '@/components/ui/styles'
import CollectionMode from '@/components/variables/inspector/CollectionMode.vue'
import { useConditionText } from '@/components/variables/useConditionText'
import theme from '@/theme/tokens/list'

/** The top of a mode's column: its name and when it applies, over the settings they open. */
const { collection, mode, code } = defineProps<{
  collection: VariableCollection
  mode: VariableCollectionMode
  /** Says when the mode applies in CSS rather than in words. */
  code: boolean
}>()
const open = defineModel<boolean>('open', { default: false })

/** The default mode has no condition to write in CSS. */
const inCSS = computed(() => code && mode.modeId !== collection.defaultModeId)

const { summary } = useConditionText()
const classes = slotClasses(tv(theme)())
const popover = usePopoverUI({ content: classes.modeSettings })
</script>

<template>
  <AppPopover v-model:open="open" align="start" :offset="6" :surface="popover.content">
    <template #trigger>
      <button type="button" :class="classes.mode" data-test-id="variables-mode-column">
        <span :class="classes.modeWords">
          <span :class="classes.modeName">{{ mode.name }}</span>
          <span :class="classes.modeCondition" :data-code="inCSS || undefined">
            {{ summary(collection, mode.modeId, code) }}
          </span>
        </span>
        <icon-hugeicons-chevron-down :class="classes.modeIcon" aria-hidden="true" />
      </button>
    </template>
    <CollectionMode :collection="collection" :mode="mode" />
  </AppPopover>
</template>
