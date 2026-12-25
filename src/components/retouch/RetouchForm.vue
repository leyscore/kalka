<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core'
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { computed, ref } from 'vue'

import { useMediaMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { keyOrAsk } from '@/app/editor/drawing-services/failure'
import type { DrawingServiceID } from '@/app/editor/drawing-services/services'
import { forgetRetouch, retouchDialog } from '@/app/editor/retouch/dialog'
import type { LayerPicture } from '@/app/editor/retouch/picture'
import { changePicture } from '@/app/editor/retouch/retouch'
import { useStoredMedia } from '@/components/fill-picker/stored-media'
import DrawingModel from '@/components/generate/DrawingModel.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogActions, AppDialogBody, AppDialogFooter } from '@/components/ui/dialog'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import { retouchTheme } from '@/theme/retouch'

import PaintBoard from './PaintBoard.vue'

/** Paint on the image, then say what comes there, or nothing to erase it. */
const { picture } = defineProps<{ picture: LayerPicture }>()
const store = useEditorStore()
const media = useMediaMessages()
const ui = retouchTheme()
const { open, strokes, wanted } = retouchDialog
const src = useStoredMedia(() => picture.hash)

const BRUSH = { min: 8, max: 160, usual: 48 }
const brush = useLocalStorage('kalka:retouch:brush', BRUSH.usual)
const size = computed<number[]>({
  get: () => [brush.value],
  set: ([next]) => {
    if (next !== undefined) brush.value = next
  }
})

const ready = ref(false)
/** The service whose key it waits for, asked for when it is to draw. */
const missingKey = ref<DrawingServiceID | null>(null)
const canRetouch = computed(() => ready.value && strokes.value.length > 0)
const isChange = computed(() => wanted.value.trim().length > 0)

async function submit() {
  if (!canRetouch.value) return
  if (missingKey.value && !(await keyOrAsk(missingKey.value))) return
  open.value = false
  if (await changePicture(store, picture, strokes.value, wanted.value)) forgetRetouch()
}

/** Enter asks and Shift+Enter starts a line, as in the chat. */
function submitOnEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  void submit()
}
</script>

<template>
  <AppDialogBody :class="ui.body()">
    <div :class="ui.stage()">
      <PaintBoard v-if="src" v-model="strokes" :src="src" :brush="brush" :label="media.paintHint" />
    </div>
    <div :class="ui.side()">
      <div :class="ui.group()">
        <p :class="ui.label()">{{ media.brushSize }}</p>
        <div :class="ui.row()">
          <SliderRoot v-model="size" :min="BRUSH.min" :max="BRUSH.max" :class="ui.slider()">
            <SliderTrack :class="ui.track()"><SliderRange :class="ui.range()" /></SliderTrack>
            <SliderThumb :class="ui.thumb()" :aria-label="media.brushSize" />
          </SliderRoot>
          <span :class="ui.value()">{{ brush }}</span>
        </div>
        <p v-if="strokes.length === 0" :class="ui.hint()">{{ media.paintHint }}</p>
        <div v-else :class="ui.row()">
          <AppButton
            size="sm"
            variant="soft"
            data-test-id="retouch-undo-stroke"
            @click="strokes = strokes.slice(0, -1)"
          >
            {{ media.undoStroke }}
          </AppButton>
          <AppButton size="sm" variant="ghost" @click="strokes = []">
            {{ media.startOver }}
          </AppButton>
        </div>
      </div>
      <div :class="ui.group()">
        <p :class="ui.label()">{{ media.putInstead }}</p>
        <AppTextarea
          v-model="wanted"
          :rows="4"
          :placeholder="media.putInsteadExample"
          :aria-label="media.putInstead"
          data-test-id="retouch-wanted"
          @keydown.enter="submitOnEnter"
        />
        <p :class="ui.hint()">{{ media.putInsteadHint }}</p>
      </div>
      <DrawingModel
        v-model:ready="ready"
        v-model:missing-key="missingKey"
        kind="image"
        from-images
      />
    </div>
  </AppDialogBody>
  <AppDialogFooter>
    <AppDialogActions
      data-test-id="retouch-submit"
      :action="isChange ? media.changeZone : media.eraseZone"
      :disabled="!canRetouch"
      @confirm="submit"
    />
  </AppDialogFooter>
</template>
