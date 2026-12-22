<script setup lang="ts">
import { computed } from 'vue'
import IconFixed from '~icons/hugeicons/lock'
import IconAutoWidth from '~icons/hugeicons/move-horizontal'
import IconAutoHeight from '~icons/hugeicons/text-wrap'

import type { TextAutoResize } from '@kalka/scene-graph'
import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import IconSegments, { type IconSegment } from '@/components/properties/fields/IconSegments.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

/** How a text layer's box follows its text. Truncated text follows it in height, up to a limit. */
type Resizing = Exclude<TextAutoResize, 'TRUNCATE'>

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

const resizing = computed<Resizing>(() => {
  const { textAutoResize } = ctx.node
  return textAutoResize === 'TRUNCATE' ? 'HEIGHT' : textAutoResize
})
const choices = computed<IconSegment<Resizing>[]>(() => [
  { value: 'WIDTH_AND_HEIGHT', label: panels.value.resizeAutoWidth, icon: IconAutoWidth },
  { value: 'HEIGHT', label: panels.value.resizeAutoHeight, icon: IconAutoHeight },
  { value: 'NONE', label: panels.value.resizeFixed, icon: IconFixed }
])

function choose(textAutoResize: Resizing) {
  ctx.editor.updateNodeWithUndo(ctx.node.id, { textAutoResize }, 'Set text resizing')
}
</script>

<template>
  <PanelFieldGroup :label="panels.resizing" class="mb-3">
    <IconSegments :value="resizing" :segments="choices" :label="panels.resizing" @choose="choose" />
  </PanelFieldGroup>
</template>
