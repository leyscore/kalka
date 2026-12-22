<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import { UI } from 'vue-stream-markdown'

import Tip from '@/components/ui/overlay/Tip.vue'

/**
 * Stands in for the tooltip of the markdown renderer, which uses it for two things: a label on
 * hover, drawn here as the app's own tooltip, and its menus, which open on a click with content
 * of their own and stay the renderer's.
 */
defineOptions({ inheritAttrs: false })

const RendererTooltip = UI.Tooltip
type Placement = NonNullable<InstanceType<typeof RendererTooltip>['$props']['placement']>

const {
  content,
  trigger = 'hover',
  placement = 'top',
  delay
} = defineProps<{
  content?: string
  trigger?: 'hover' | 'click'
  placement?: Placement
  delay?: number | [number, number]
}>()
const slots = defineSlots<{ default?(): unknown; content?(): unknown }>()

const isMenu = computed(() => trigger === 'click' || slots.content !== undefined)
const side = computed(() => {
  const edge = (['bottom', 'left', 'right'] as const).find((name) => placement.startsWith(name))
  return edge ?? 'top'
})

/** A menu is closed from outside through its tooltip. */
const menu = useTemplateRef<{ show: () => void; hide: () => void }>('menu')
defineExpose({ show: () => menu.value?.show(), hide: () => menu.value?.hide() })
</script>

<template>
  <component
    :is="RendererTooltip"
    v-if="isMenu"
    ref="menu"
    v-bind="{ ...$attrs, content, trigger, placement, delay }"
  >
    <template v-for="(_, name) in slots" #[name]="scope" :key="name">
      <slot :name v-bind="scope" />
    </template>
  </component>
  <Tip v-else :label="content" :side :disabled="!content"><slot /></Tip>
</template>
