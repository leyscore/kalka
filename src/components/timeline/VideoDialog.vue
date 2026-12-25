<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'

import { useCommonMessages, useMotionMessages } from '@kalka/vue'

import {
  FRAME_RATES,
  LONGEST_VIDEO,
  USUAL_RATE,
  VIDEO_FILES,
  VIDEO_SCALES,
  videoSize,
  type VideoFormat
} from '@/app/document/export/video/formats'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import NumberField from '@/components/inputs/NumberField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialog from '@/components/ui/dialog/AppDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppProgress from '@/components/ui/feedback/AppProgress.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { videoDialog } from '@/theme/timeline'

/** Makes a video or a GIF of a frame's animations. Closing it stops one being drawn. */
const { frame, usualLength } = defineProps<{
  frame: { id: string; name: string; width: number; height: number }
  /** Milliseconds the video lasts unless told otherwise. */
  usualLength: number
}>()
const open = defineModel<boolean>('open', { default: false })
const store = useEditorStore()
const words = useMotionMessages()
const common = useCommonMessages()
const ui = videoDialog()

const formats = shallowRef<VideoFormat[]>([])
const isAble = ref(true)
const hasFailed = ref(false)
const format = ref<VideoFormat>('mp4')
const scale = ref<number>(1)
const rate = ref(USUAL_RATE.mp4)
const length = ref(1000)
/** The share drawn so far, while a video is being made. */
const drawn = ref<number | null>(null)
const making = shallowRef<AbortController | null>(null)

// The encoders load when a video is first asked for.
const loadVideo = () => import('@/app/document/export/video')
const loadEncoders = () => import('@/app/document/export/video/encode')

watch(open, async (isOpen) => {
  making.value?.abort()
  if (!isOpen) return
  hasFailed.value = false
  length.value = usualLength
  isAble.value = (await loadVideo()).canMakeVideos()
  if (!isAble.value) return
  const { writableFormats } = await loadEncoders()
  formats.value = await writableFormats(videoSize(frame, 1))
  if (!formats.value.includes(format.value)) format.value = formats.value[0] ?? 'gif'
})
watch(format, (chosen) => {
  if (!FRAME_RATES[chosen].includes(rate.value)) rate.value = USUAL_RATE[chosen]
})
onScopeDispose(() => making.value?.abort())

const formatOptions = computed(() =>
  formats.value.map((value) => ({ value, label: VIDEO_FILES[value].label }))
)
const sizeOptions = computed(() =>
  VIDEO_SCALES.map((value) => {
    const { width, height } = videoSize(frame, value)
    return { value: Number(value), label: `${value}x, ${width} × ${height}` }
  })
)
const rateOptions = computed(() =>
  FRAME_RATES[format.value].map((value) => ({ value, label: String(value) }))
)
const percent = computed(() => Math.round((drawn.value ?? 0) * 100))

async function make() {
  const work = new AbortController()
  making.value = work
  hasFailed.value = false
  drawn.value = 0
  try {
    const { exportVideo } = await loadVideo()
    const isSaved = await exportVideo({
      graph: store.graph,
      nodeId: frame.id,
      format: format.value,
      rate: rate.value,
      scale: scale.value,
      length: length.value,
      signal: work.signal,
      onProgress: (share) => (drawn.value = share)
    })
    hasFailed.value = isSaved === null
    if (!isSaved) return
    open.value = false
    toast.info(words.value.exported)
  } catch (error) {
    if (work.signal.aborted) return
    console.error('[video] Making the video failed.', error)
    hasFailed.value = true
  } finally {
    drawn.value = null
    making.value = null
  }
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    size="sm"
    data-test-id="video-dialog"
    :heading="words.exportVideo"
    :description="words.exportVideoDescription({ name: frame.name })"
    :close-label="common.close"
  >
    <AppAlert v-if="!isAble" tone="warning" :heading="words.needsChromium" />
    <AppProgress
      v-else-if="drawn !== null"
      :amount="{ value: percent, max: 100 }"
      :label="words.making({ percent: String(percent) })"
    />
    <template v-else>
      <div :class="ui.fields()">
        <span :class="ui.label()">{{ words.format }}</span>
        <AppSelect v-model="format" :options="formatOptions" :label="words.format" />
        <span :class="ui.label()">{{ words.size }}</span>
        <AppSelect v-model="scale" :options="sizeOptions" :label="words.size" />
        <span :class="ui.label()">{{ words.frameRate }}</span>
        <AppSelect v-model="rate" :options="rateOptions" :label="words.frameRate" />
        <span :class="ui.label()">{{ words.length }}</span>
        <NumberField
          suffix="s"
          :aria-label="words.length"
          :model-value="length / 1000"
          :min="0.1"
          :max="LONGEST_VIDEO / 1000"
          :step="0.1"
          :sensitivity="0.05"
          :inherit-binding="false"
          @update:model-value="length = Math.round($event * 1000)"
        />
      </div>
      <AppAlert v-if="hasFailed" class="mt-3" tone="error" :heading="words.exportFailed" />
    </template>
    <template #footer>
      <AppButton v-if="drawn !== null" size="sm" variant="soft" @click="making?.abort()">
        {{ words.stop }}
      </AppButton>
      <AppButton
        v-else
        size="sm"
        variant="solid"
        color="primary"
        :disabled="!isAble || formats.length === 0"
        @click="make"
      >
        {{ words.exportVideo }}
      </AppButton>
    </template>
  </AppDialog>
</template>
