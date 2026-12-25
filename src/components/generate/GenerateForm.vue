<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { drawingKeys } from '@/app/editor/drawing-services/keys'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { generateDialog } from '@/app/editor/generate/dialog'
import { generate } from '@/app/editor/generate/generate'
import { kindOf, type GeneratedKind } from '@/app/editor/generate/kinds'
import { chosenShape, type ImageShape } from '@/app/editor/generate/shapes'
import { openSettings } from '@/app/settings/open'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogActions, AppDialogBody, AppDialogFooter } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { namedChoices } from '@/components/ui/select/choices'

/** What to draw and the model that draws it, with what it costs and the key it still needs. */
const { kind } = defineProps<{ kind: GeneratedKind }>()
const store = useEditorStore()
const { media, locale } = useI18n()
const { open, prompts } = generateDialog

const { models, model, id: chosenModel } = kindOf(kind).choice
const options = models.map(({ id, name }) => ({ value: id, label: name }))
const provider = computed(() => drawingServiceOf(model.value.service).name)
const about = computed(() => {
  const { price: dollars, strength } = model.value
  const price = new Intl.NumberFormat(locale.value, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    // The cheapest ones cost less than a cent.
    maximumFractionDigits: 3
  }).format(dollars)
  const billed = { provider: provider.value, price }
  const cost = kind === 'svg' ? media.value.svgPrice(billed) : media.value.imagePrice(billed)
  return `${media.value[strength]} ${cost}`
})
const example = computed(() =>
  kind === 'svg' ? media.value.svgPromptExample : media.value.imagePromptExample
)

const shapes = computed(() =>
  namedChoices<typeof media.value, ImageShape>(media.value, {
    '1:1': 'imageSquare',
    '4:3': 'imageLandscape',
    '3:4': 'imagePortrait',
    '16:9': 'imageWide',
    '9:16': 'imageTall'
  })
)

/** Unknown until the store has answered; one that fails is told when the drawing is asked for. */
const keyStatus = computedAsync(() => drawingKeys.status(model.value.service), null, {
  onError: () => undefined
})
const needsKey = computed(() => keyStatus.value === 'missing')
const canGenerate = computed(() => prompts.value[kind].trim().length > 0 && !needsKey.value)

function submit() {
  if (!canGenerate.value) return
  open.value = false
  void generate(store, kind, prompts.value[kind])
}

/** Enter asks and Shift+Enter starts a line, as in the chat. */
function submitOnEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  submit()
}

function addKey() {
  open.value = false
  openSettings('media')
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
    <div class="flex flex-col gap-1.5">
      <div class="flex gap-2">
        <AppSelect
          v-model="chosenModel"
          class="min-w-0 flex-1"
          :options="options"
          :label="media.model"
          data-test-id="generate-model"
        />
        <AppSelect
          v-if="kind === 'image'"
          v-model="chosenShape"
          class="min-w-0 flex-1"
          :options="shapes"
          :label="media.imageShape"
          data-test-id="generate-shape"
        />
      </div>
      <p class="text-xs text-muted">{{ about }}</p>
    </div>
    <AppAlert v-if="needsKey" :heading="media.modelNeedsKey({ provider })">
      <template #actions>
        <AppButton size="sm" variant="soft" data-test-id="generate-add-key" @click="addKey">
          {{ media.addKey }}
        </AppButton>
      </template>
    </AppAlert>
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
