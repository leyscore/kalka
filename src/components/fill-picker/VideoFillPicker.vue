<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { computed, useId } from 'vue'

import { videoPlaybackOf } from '@kalka/scene-graph'
import type { Fill, ImageScaleMode, VideoPlayback } from '@kalka/scene-graph'
import { readVideoFile, usePrototypeMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import { fillPicker } from '@/theme/fill-picker'

import { useStoredMedia } from './stored-media'
import VideoTimeline from './VideoTimeline.vue'

/**
 * A video paint, as Figma's video fill: the clip and its poster frame, how it fits the layer,
 * and how it plays in prototypes (Autoplay, Loop, Muted, Show controls and the trimmed part),
 * which Figma keeps on the layer. Canvases and exports draw the poster; the presenter plays the
 * clip.
 */
const SCALE_MODES: { value: ImageScaleMode; label: string }[] = [
  { value: 'FILL', label: 'Fill' },
  { value: 'FIT', label: 'Fit' },
  { value: 'CROP', label: 'Crop' }
]
const OPTIONS = ['autoplay', 'loop', 'muted', 'showControls'] as const

const { fill } = defineProps<{ fill: Fill }>()
const emit = defineEmits<{ update: [fill: Fill] }>()

const store = useEditorStore()
const m = usePrototypeMessages()
const ui = fillPicker()
const optionId = useId()
const clip = useStoredMedia(() => fill.videoHash)
const poster = useStoredMedia(() => fill.imageHash)

const update = (change: Partial<Fill>) => emit('update', { ...fill, ...change })

const { open: chooseVideo, onChange: onVideoChosen } = useFileDialog({
  accept: 'video/mp4,video/quicktime,video/webm',
  multiple: false,
  reset: true
})
onVideoChosen(async (files) => {
  const file = files?.item(0)
  const video = file && (await readVideoFile(file))
  if (!video) return
  update({
    type: 'VIDEO',
    videoHash: store.storeImage(video.bytes),
    imageHash: store.storeImage(video.poster),
    imageScaleMode: fill.imageScaleMode ?? 'FILL'
  })
})

/** The selected layers whose video plays as these settings say. */
const layers = useSceneComputed(() =>
  Array.from(store.state.selectedIds, (id) => store.graph.getNode(id)).filter((node) => !!node)
)
/** How the first of them plays; null while nothing is selected to play it. */
const playback = computed(() => {
  const [layer] = layers.value
  return layer ? videoPlaybackOf(layer) : null
})

function setPlayback(change: Partial<VideoPlayback>) {
  for (const layer of layers.value) {
    const videoPlayback = { ...videoPlaybackOf(layer), ...change }
    store.updateNodeWithUndo(layer.id, { videoPlayback }, 'Change video playback')
  }
}
</script>

<template>
  <div data-slot="video-fill" :class="ui.media()">
    <!-- The frame kept from the timeline becomes the poster canvases and exports draw. -->
    <VideoTimeline
      v-if="clip"
      :src="clip"
      :poster
      :playback
      @trim="(startTime, endTime) => setPlayback({ startTime, endTime })"
      @poster="update({ imageHash: store.storeImage($event) })"
    />
    <div v-else-if="poster" :class="ui.preview()">
      <img :src="poster" :class="ui.previewImage()" />
    </div>
    <AppButton
      variant="outline"
      data-test-id="fill-picker-choose-video"
      :class="ui.choose()"
      @click="chooseVideo()"
    >
      <template #leading><icon-hugeicons-video-01 class="size-3" /></template>
      {{ fill.videoHash ? m.replaceVideo : m.chooseVideo }}
    </AppButton>
    <AppSelect
      :model-value="fill.imageScaleMode ?? 'FILL'"
      :options="SCALE_MODES"
      @update:model-value="update({ imageScaleMode: $event })"
    />
    <div v-if="playback" data-slot="video-playback" :class="ui.playback()">
      <span :class="ui.headingText()">{{ m.videoPlayback }}</span>
      <label v-for="option in OPTIONS" :key="option" :class="ui.option()">
        <AppCheckbox
          :model-value="playback[option]"
          :ariaLabelledby="`${optionId}-${option}`"
          :data-property="`video-${option}`"
          @update:model-value="setPlayback({ [option]: $event })"
        />
        <span :id="`${optionId}-${option}`">{{ m[option] }}</span>
      </label>
    </div>
  </div>
</template>
