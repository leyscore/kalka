<script setup lang="ts">
import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { keyOrAsk } from '@/app/editor/drawing-services/failure'
import type { DrawingServiceID } from '@/app/editor/drawing-services/services'
import { generateDialog } from '@/app/editor/generate/dialog'
import { generate } from '@/app/editor/generate/generate'
import type { GeneratedKind } from '@/app/editor/generate/kinds'
import { chosenShape, type ImageShape } from '@/app/editor/generate/shapes'
import { nearestShape, selectedSpot } from '@/app/editor/generate/spot'
import { chosenStyle, type StyleChoice } from '@/app/editor/generate/styles'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogActions, AppDialogBody, AppDialogFooter } from '@/components/ui/dialog'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { namedChoices } from '@/components/ui/select/choices'

import DrawingModel from './DrawingModel.vue'
import ExampleImages from './ExampleImages.vue'
import { usePromptSuggestion } from './usePromptSuggestion'

/** What to draw, and for an image its style, its shape and the images it takes after. */
const { kind } = defineProps<{ kind: GeneratedKind }>()
const store = useEditorStore()
const { media } = useI18n()
const { open, prompts, examples, apart } = generateDialog
const fromImages = computed(() => kind === 'image' && examples.value.length > 0)

/** Where the image goes, as selected when the dialog opened. */
const spot = kind === 'image' && !apart.value ? selectedSpot(store) : null
/** A spot asks for its own shape, as does an image started from; the usual one stays as it is. */
const framed = spot ?? (apart.value ? examples.value[0] : undefined)
const spotShape = ref(framed && nearestShape(framed))
const shape = computed({
  get: () => spotShape.value ?? chosenShape.value,
  set(value: ImageShape) {
    if (spotShape.value) spotShape.value = value
    else chosenShape.value = value
  }
})
const suggestion = usePromptSuggestion(store, { spot, style: chosenStyle, shape })
const { writing, failure, idea, written } = suggestion

/** Whether the model chosen can draw now. */
const ready = ref(false)
/** The service whose key it waits for, asked for when it is to draw. */
const missingKey = ref<DrawingServiceID | null>(null)
const example = computed(() => {
  if (writing.value) return media.value.suggestingPrompt
  return kind === 'svg' ? media.value.svgPromptExample : media.value.imagePromptExample
})

const spotHint = computed(() => {
  if (spot) return media.value.imageSpot({ layer: spot.name })
  return apart.value ? media.value.examplesHint : media.value.imageSpotHint
})

const shapes = computed(() =>
  namedChoices<typeof media.value, ImageShape>(media.value, {
    '1:1': 'imageSquare',
    '4:3': 'imageLandscape',
    '3:4': 'imagePortrait',
    '16:9': 'imageWide',
    '9:16': 'imageTall'
  })
)

const styles = computed(() =>
  namedChoices<typeof media.value, StyleChoice>(media.value, {
    auto: 'styleAuto',
    lifestyle: 'styleLifestyle',
    portrait: 'stylePortrait',
    product: 'styleProduct',
    food: 'styleFood',
    interior: 'styleInterior',
    landscape: 'styleLandscape',
    cinematic: 'styleCinematic',
    film: 'styleFilm',
    render: 'styleRender',
    flat: 'styleFlat',
    drawn: 'styleDrawn',
    background: 'styleBackground'
  })
)

const canGenerate = computed(() => prompts.value[kind].trim().length > 0 && ready.value)

/** A missing key is asked for over the dialog, which stays as it was if none is given. */
async function submit() {
  if (!canGenerate.value) return
  if (missingKey.value && !(await keyOrAsk(missingKey.value))) return
  open.value = false
  // A prompt Kalka wrote is in its style already, and an SVG has none.
  const isStyled = kind === 'svg' || written.value?.style === chosenStyle.value
  const style = isStyled ? 'auto' : chosenStyle.value
  void generate(store, kind, prompts.value[kind], {
    shape: shape.value,
    spot,
    style,
    examples: fromImages.value ? examples.value.map(({ url }) => url) : []
  })
}

/** Enter asks and Shift+Enter starts a line, as in the chat. */
function submitOnEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  void submit()
}
</script>

<template>
  <AppDialogBody class="flex flex-col gap-3">
    <AppTextarea
      v-model="prompts[kind]"
      autofocus
      :rows="4"
      :placeholder="example"
      :aria-label="media.prompt"
      data-test-id="generate-prompt"
      @keydown.enter="submitOnEnter"
    />
    <div
      v-if="kind === 'image'"
      class="flex min-h-7 items-center gap-2"
      data-test-id="generate-spot"
    >
      <p class="min-w-0 flex-1 text-xs text-muted">
        {{ spotHint }}
      </p>
      <AppButton
        v-if="written && idea"
        size="sm"
        variant="ghost"
        data-test-id="generate-restore"
        @click="suggestion.restoreIdea"
      >
        {{ media.restorePrompt }}
      </AppButton>
    </div>
    <p
      v-if="failure"
      role="alert"
      class="text-xs text-error"
      data-test-id="generate-suggest-failed"
    >
      {{ media.suggestPromptFailed({ error: failure }) }}
    </p>
    <div v-if="kind === 'image'" class="flex items-center gap-2">
      <AppSelect
        v-model="chosenStyle"
        class="min-w-0 flex-1"
        :options="styles"
        :label="media.imageStyle"
        data-test-id="generate-style"
      />
      <AppButton
        v-if="suggestion.available"
        variant="soft"
        :loading="writing"
        :disabled="!spot && !idea"
        data-test-id="generate-suggest"
        @click="suggestion.suggest"
      >
        <template #leading
          ><icon-hugeicons-sparkles aria-hidden="true" class="size-3.5"
        /></template>
        {{ idea ? media.developPrompt : media.suggestPrompt }}
      </AppButton>
    </div>
    <ExampleImages v-if="kind === 'image'" v-model="examples" />
    <DrawingModel
      v-model:ready="ready"
      :kind="kind"
      v-model:missing-key="missingKey"
      :from-images="fromImages"
    >
      <AppSelect
        v-if="kind === 'image'"
        v-model="shape"
        class="min-w-0 flex-1"
        :options="shapes"
        :label="media.imageShape"
        data-test-id="generate-shape"
      />
    </DrawingModel>
  </AppDialogBody>
  <AppDialogFooter>
    <AppDialogActions
      data-test-id="generate-submit"
      :action="media.generate"
      :disabled="!canGenerate"
      @confirm="submit"
    />
  </AppDialogFooter>
</template>
