<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { drawingKeys } from '@/app/editor/drawing-services/keys'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { generateSVGDialog } from '@/app/editor/generate-svg/dialog'
import { generateSVG } from '@/app/editor/generate-svg/generate'
import { chosenSVGModel, SVG_MODEL_IDS, svgModelOf } from '@/app/editor/generate-svg/models'
import { openSettings } from '@/app/settings/open'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogActions, AppDialogBody, AppDialogFooter } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** What to draw and the model that draws it, with what it costs and the key it still needs. */
const store = useEditorStore()
const { media, locale } = useI18n()
const { open, prompt } = generateSVGDialog

const options = SVG_MODEL_IDS.map((id) => ({ value: id, label: svgModelOf(id).name }))
const model = computed(() => svgModelOf(chosenSVGModel.value))
const provider = computed(() => drawingServiceOf(model.value.service).name)
const about = computed(() => {
  const price = new Intl.NumberFormat(locale.value, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol'
  }).format(model.value.price)
  return `${media.value[model.value.strength]} ${media.value.svgPrice({ provider: provider.value, price })}`
})

/** Unknown until the store has answered; one that fails is told when the drawing is asked for. */
const keyStatus = computedAsync(() => drawingKeys.status(model.value.service), null, {
  onError: () => undefined
})
const needsKey = computed(() => keyStatus.value === 'missing')
const canGenerate = computed(() => prompt.value.trim().length > 0 && !needsKey.value)

function generate() {
  if (!canGenerate.value) return
  open.value = false
  void generateSVG(store, prompt.value, chosenSVGModel.value)
}

/** Enter asks and Shift+Enter starts a line, as in the chat. */
function generateOnEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  generate()
}

function addKey() {
  open.value = false
  openSettings('media')
}
</script>

<template>
  <AppDialogBody class="flex flex-col gap-3">
    <AppTextarea
      v-model="prompt"
      autofocus
      :rows="4"
      :placeholder="media.svgPromptExample"
      :aria-label="media.svgPrompt"
      data-test-id="generate-svg-prompt"
      @keydown.enter="generateOnEnter"
    />
    <div class="flex flex-col gap-1.5">
      <AppSelect
        v-model="chosenSVGModel"
        :options="options"
        :label="media.svgModel"
        data-test-id="generate-svg-model"
      />
      <p class="text-xs text-muted">{{ about }}</p>
    </div>
    <AppAlert v-if="needsKey" :heading="media.svgNeedsKey({ provider })">
      <template #actions>
        <AppButton size="sm" variant="soft" data-test-id="generate-svg-add-key" @click="addKey">
          {{ media.svgAddKey }}
        </AppButton>
      </template>
    </AppAlert>
  </AppDialogBody>
  <AppDialogFooter>
    <AppDialogActions
      data-test-id="generate-svg-submit"
      :action="media.svgGenerate"
      :disabled="!canGenerate"
      @confirm="generate"
    />
  </AppDialogFooter>
</template>
