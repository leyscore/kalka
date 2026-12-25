<script setup lang="ts">
import { PopoverTrigger } from 'reka-ui'
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, type useTypography } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'

import FontFeatures from './FontFeatures.vue'
import ParagraphFields from './ParagraphFields.vue'
import TextFlow from './TextFlow.vue'

/**
 * A text's paragraphs, list, direction, cut and font features, beside the panel. Their button ends
 * the row in the slot, and is lit when one of them is set.
 */
const { node, text } = defineProps<{ node: SceneNode; text: ReturnType<typeof useTypography> }>()
defineSlots<{ default(): unknown }>()
const { panels } = useI18n()
const { content } = usePopoverUI({ content: 'z-50 w-72 p-3' })

const set = computed(
  () =>
    node.paragraphSpacing !== 0 ||
    node.paragraphIndent !== 0 ||
    node.listSpacing !== 0 ||
    text.listType.value !== 'NONE' ||
    node.textDirection !== 'AUTO' ||
    node.textTruncation !== 'DISABLED' ||
    node.fontFeatures.some(({ enabled }) => !enabled)
)
</script>

<template>
  <AppPopover
    side="left"
    align="end"
    :offset="18"
    :surface="content"
    :aria-label="panels.textDetails"
  >
    <template #anchor>
      <div class="flex items-center gap-1.5">
        <slot />
        <PopoverTrigger as-child>
          <IconButton
            :label="panels.textDetails"
            size="xs"
            :class="['-mr-[5px]', set && 'text-primary']"
          >
            <icon-hugeicons-sliders-horizontal class="size-3.5" />
          </IconButton>
        </PopoverTrigger>
      </div>
    </template>
    <ParagraphFields :node="node" :text="text" />
    <TextFlow :node="node" :text="text" />
    <FontFeatures :font-features="node.fontFeatures" @change="text.setFontFeature" />
  </AppPopover>
</template>
