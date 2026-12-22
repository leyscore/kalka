<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, type VNode } from 'vue'
import IconGradient from '~icons/hugeicons/blend'
import IconImage from '~icons/hugeicons/image-01'
import IconSolid from '~icons/hugeicons/square'
import IconVideo from '~icons/hugeicons/video-01'

import type { Fill } from '@kalka/scene-graph'
import {
  applySolidFillColor,
  FillRoot,
  useI18n,
  usePrototypeMessages,
  useRetainedPopup,
  vTestId
} from '@kalka/vue'
import type { OkHCLControls } from '@kalka/vue'

import ColorPickerPanel from '@/components/color-picker-panel/ColorPickerPanel.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import Tip from '@/components/ui/overlay/Tip.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import { fillPicker } from '@/theme/fill-picker'

import { useCanvasGradientHandles } from './canvas-gradient'
import GradientEditor from './GradientEditor.vue'
import ImageFillPicker from './ImageFillPicker.vue'
import VideoFillPicker from './VideoFillPicker.vue'

const KINDS = [
  { id: 'solid', category: 'SOLID', action: 'toSolid', icon: IconSolid },
  {
    id: 'gradient',
    category: 'GRADIENT',
    action: 'toGradient',
    icon: IconGradient
  },
  { id: 'image', category: 'IMAGE', action: 'toImage', icon: IconImage },
  { id: 'video', category: 'VIDEO', action: 'toVideo', icon: IconVideo }
] as const

/** A paint's swatch, which opens the editor of its kind: a color, a gradient, an image, a video. */
const {
  fill,
  okhcl = null,
  paint,
  index
} = defineProps<{
  fill: Fill
  okhcl?: OkHCLControls | null
  /** Names the trigger for a paint that is not a fill, such as a stroke. */
  label?: string
  /** Where the paint sits on the selection, which shows a gradient's handles on the canvas. */
  paint?: 'fills' | 'strokes'
  index?: number
}>()
const emit = defineEmits<{
  update: [fill: Fill]
  openChange: [open: boolean]
  cancel: []
  /** A gradient handle is dragged on the canvas: the picker's edits so far end their undo step. */
  settle: []
}>()

defineSlots<{
  /** Settings of the paint as a whole, at the end of the row of kinds. */
  settings?(): VNode[]
}>()

const { panels } = useI18n()
const prototype = usePrototypeMessages()
const popover = usePopoverUI({ content: 'w-60 p-2' })
const ui = fillPicker()

const { open, portalActive } = useRetainedPopup(undefined, () => {
  emit('cancel')
  emit('openChange', false)
})
const { activeStop, keepOpen } = useCanvasGradientHandles({
  open,
  fill: () => fill,
  target: () => (paint && index !== undefined ? { paint, index } : null),
  onDragStart: () => emit('settle')
})

const kindNames = computed(() => ({
  solid: panels.value.solid,
  gradient: panels.value.linearGradient,
  image: panels.value.image,
  video: prototype.value.video
}))

/** Escape closes the picker and keeps the paint, as in Figma; the selection stays. */
function closeFromEscape(event: KeyboardEvent) {
  event.stopPropagation()
  // Commit now rather than once the close finishes, so an Undo pressed right after Escape takes it back.
  emit('openChange', false)
}
</script>

<template>
  <FillRoot v-slot="{ fill: shown, category, actions }" :fill @update="emit('update', $event)">
    <PopoverRoot v-model:open="open" @update:open="emit('openChange', $event)">
      <PopoverTrigger as-child>
        <button
          type="button"
          data-test-id="fill-picker-swatch"
          :aria-label="label ?? panels.fill"
          :class="ui.trigger()"
        >
          <FillSwatch v-slot="{ background }" :fill :class="ui.swatch()">
            <span :class="ui.swatchColor()" :style="{ background }" />
          </FillSwatch>
        </button>
      </PopoverTrigger>

      <PopoverPortal v-if="portalActive">
        <PopoverContent
          data-picker-content
          side="left"
          :side-offset="20"
          :class="popover.content"
          @escape-key-down="closeFromEscape"
          @interact-outside="keepOpen"
        >
          <div :class="ui.kinds()">
            <Tip v-for="kind in KINDS" :key="kind.id" :label="kindNames[kind.id]">
              <button
                v-test-id="`fill-picker-tab-${kind.id}`"
                :data-active="kind.category === category || undefined"
                :class="ui.kind()"
                @click="actions[kind.action]"
              >
                <component :is="kind.icon" class="size-3.5" />
              </button>
            </Tip>
            <div v-if="$slots.settings" :class="ui.settings()">
              <slot name="settings" />
            </div>
          </div>

          <ColorPickerPanel
            v-if="category === 'SOLID'"
            :color="shown.color"
            :okhcl
            @update="emit('update', applySolidFillColor(shown, $event))"
          />
          <GradientEditor
            v-else-if="category === 'GRADIENT'"
            v-model:active-stop="activeStop"
            :fill="shown"
            @update="emit('update', $event)"
          />
          <ImageFillPicker
            v-else-if="category === 'IMAGE'"
            :fill="shown"
            @update="emit('update', $event)"
          />
          <VideoFillPicker v-else :fill="shown" @update="emit('update', $event)" />
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
  </FillRoot>
</template>
