<script setup lang="ts">
import type { FlowMapLink } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { flowMap } from '@/theme/prototype/flow-map'

import FlowMapScreen from './FlowMapScreen.vue'

/**
 * A screen on the flow map: its picture, the sizes it comes in, and where it leads with the
 * words clicked. It shows where it is on the canvas, or presents from there.
 */
const { screenId, name, start, widths, links } = defineProps<{
  screenId: string
  name: string
  /** The presentation starts here. */
  start: boolean
  /** The screen's width, then its breakpoints' widths. */
  widths: readonly number[]
  /** Its ways out, each with the name of the screen it leads to. */
  links: readonly (Pick<FlowMapLink, 'sourceId' | 'label' | 'overlay'> & { destination: string })[]
}>()
const emit = defineEmits<{ show: []; present: [] }>()
const m = usePrototypeMessages()
const theme = flowMap()

const PICTURE_WIDTH = 184
const PADDING = 8
</script>

<template>
  <article
    :data-flow-screen="screenId"
    :class="theme.card()"
    :style="{ width: `${PICTURE_WIDTH + PADDING * 2}px` }"
  >
    <div :class="theme.title()">
      <span v-if="start" :class="theme.start()">
        <icon-hugeicons-play class="size-3" />
        {{ m.flowMapStart }}
      </span>
      <span :class="theme.name()">{{ name }}</span>
      <IconButton :label="m.flowMapShow" data-test-id="flow-map-show" @click="emit('show')">
        <icon-hugeicons-view class="size-3.5" />
      </IconButton>
      <IconButton
        :label="m.flowMapPresent"
        data-test-id="flow-map-present"
        @click="emit('present')"
      >
        <icon-hugeicons-play-circle class="size-3.5" />
      </IconButton>
    </div>
    <button
      type="button"
      :class="theme.preview()"
      :aria-label="m.flowMapShow"
      @click="emit('show')"
    >
      <FlowMapScreen :screen-id="screenId" :width="PICTURE_WIDTH" />
    </button>
    <span :class="theme.sizes()">{{ widths.map(Math.round).join(' / ') }} px</span>
    <ul v-if="links.length > 0" :class="theme.links()">
      <li v-for="link in links" :key="link.sourceId" :class="theme.link()">
        <span :class="theme.words()">{{ link.label }}</span>
        <icon-hugeicons-arrow-right-01 :class="theme.linkIcon()" />
        <span :class="theme.destination()">{{ link.destination }}</span>
        <Tip v-if="link.overlay" :label="m.flowMapOverlay">
          <icon-hugeicons-layers-01 :class="theme.linkIcon()" />
        </Tip>
      </li>
    </ul>
  </article>
</template>
