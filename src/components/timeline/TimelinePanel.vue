<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { MOTION_EASINGS, MOTION_PROPERTIES, type MotionEasing } from '@kalka/dom-css/export'
import { useMotionMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { videoLength } from '@/app/timeline/tracks'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { timeline as timelineTheme } from '@/theme/timeline'

import { across, provideTimeline, seconds } from './timeline'
import TimelineLayerRow from './TimelineLayerRow.vue'
import TimelinePropertyRow from './TimelinePropertyRow.vue'
import TimelineRuler from './TimelineRuler.vue'
import VideoDialog from './VideoDialog.vue'

/**
 * A frame's animations over time, under the canvas. Its layers move on the canvas as the playhead
 * goes; the selected one opens its properties, where a number changed at the playhead sets a key.
 */
const { floating = false } = defineProps<{
  /** Over the canvas as an island, rather than docked under it. */
  floating?: boolean
}>()
const timeline = provideTimeline()
const { session, frame, layers, length, end, selectedId, chosenKey } = timeline
const words = useMotionMessages()
const ui = computed(() => timelineTheme({ floating }))

const filming = ref(false)
const moves = computed(() => layers.value.some(({ span }) => span))

const easings = computed(() => {
  const names: Record<MotionEasing, string> = {
    linear: words.value.easingLinear,
    in: words.value.easingIn,
    out: words.value.easingOut,
    'in-out': words.value.easingInOut,
    spring: words.value.easingSpring,
    hold: words.value.easingHold
  }
  return MOTION_EASINGS.map((value) => ({ value, label: names[value] }))
})

/** Room for the toolbar over the canvas, in pixels. */
const CANVAS_MARGIN = 80
const store = useEditorStore()
// The canvas learns its new height a frame after the panel takes its place under it.
onMounted(() =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (session.frameId) store.revealNodes([session.frameId], CANVAS_MARGIN)
    })
  )
)

function film() {
  session.playing = false
  filming.value = true
}
</script>

<template>
  <section
    data-test-id="timeline"
    data-canvas-obstacle
    :aria-label="words.timeline"
    :class="ui.root()"
  >
    <header :class="ui.header()">
      <IconButton :label="words.toStart" size="sm" :disabled="!moves" @click="timeline.seek(0)">
        <icon-hugeicons-previous class="size-4" />
      </IconButton>
      <IconButton
        :label="session.playing ? words.pause : words.play"
        size="sm"
        :disabled="!moves"
        @click="session.playing = !session.playing"
      >
        <icon-hugeicons-pause v-if="session.playing" class="size-4" />
        <icon-hugeicons-play v-else class="size-4" />
      </IconButton>
      <span :class="ui.clock()">
        {{ seconds(session.time) }}
        <span :class="ui.clockEnd()">/ {{ seconds(end) }}</span>
      </span>
      <span v-if="frame" :class="ui.frame()">{{ frame.name }}</span>
      <div :class="ui.tools()">
        <!-- The last key leads nowhere, so it has no easing. -->
        <AppSelect
          v-if="chosenKey && !chosenKey.isLast"
          data-property="timeline-easing"
          :label="words.easing"
          :options="easings"
          :model-value="chosenKey.key.easing"
          :ui="{ trigger: ui.easing() }"
          @update:model-value="timeline.ease"
        />
        <AppButton size="sm" variant="soft" :disabled="!moves" @click="film">
          <icon-hugeicons-film-01 class="size-3.5" />
          {{ words.exportVideo }}
        </AppButton>
        <IconButton :label="words.closeTimeline" size="sm" @click="session.open = false">
          <icon-hugeicons-cancel-01 class="size-4" />
        </IconButton>
      </div>
    </header>

    <p v-if="!frame" :class="ui.empty()">{{ words.noFrame }}</p>
    <p v-else-if="layers.length === 0" :class="ui.empty()">{{ words.selectLayer }}</p>
    <div v-else :class="ui.body()">
      <TimelineRuler />
      <template v-for="layer in layers" :key="layer.id">
        <TimelineLayerRow :layer="layer" :selected="layer.id === selectedId" />
        <template v-if="layer.id === selectedId">
          <p v-if="layer.isBlock" :class="ui.hint()">{{ words.blockHint }}</p>
          <template v-else>
            <TimelinePropertyRow
              v-for="property in MOTION_PROPERTIES"
              :key="property"
              :layer="layer"
              :property="property"
            />
          </template>
        </template>
      </template>
      <div :class="ui.playheadLane()">
        <span :class="ui.playhead()" :style="{ left: across(session.time, length) }" />
      </div>
    </div>
    <VideoDialog
      v-if="frame"
      v-model:open="filming"
      :frame="frame"
      :usual-length="videoLength(layers)"
    />
  </section>
</template>
