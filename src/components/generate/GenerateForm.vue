<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import { useEditorStore } from '@/app/editor/active-store'
import { askForDrawingKey } from '@/app/editor/drawing-services/ask'
import { drawingKeys, useDrawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { isChatGPTReady } from '@/app/editor/generate/chatgpt'
import { generateDialog } from '@/app/editor/generate/dialog'
import { generate } from '@/app/editor/generate/generate'
import { kindOf, type GeneratedKind } from '@/app/editor/generate/kinds'
import { chosenPayer, paymentOf, paymentsFor, type PayerID } from '@/app/editor/generate/payers'
import { chosenShape, type ImageShape } from '@/app/editor/generate/shapes'
import { nearestShape, selectedSpot } from '@/app/editor/generate/spot'
import { chosenStyle, type StyleChoice } from '@/app/editor/generate/styles'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogActions, AppDialogBody, AppDialogFooter } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { namedChoices } from '@/components/ui/select/choices'

import { usePromptSuggestion } from './usePromptSuggestion'

/** What to draw, the model that draws it and who pays, with what it costs and the key it needs. */
const { kind } = defineProps<{ kind: GeneratedKind }>()
const store = useEditorStore()
const { media, locale } = useI18n()
const { open, prompts } = generateDialog

/** Where the image goes, as selected when the dialog opened. */
const spot = kind === 'image' ? selectedSpot(store) : null
/** A spot asks for its own shape, which leaves the usual one as it is. */
const spotShape = ref(spot && nearestShape(spot))
const shape = computed({
  get: () => spotShape.value ?? chosenShape.value,
  set(value: ImageShape) {
    if (spotShape.value) spotShape.value = value
    else chosenShape.value = value
  }
})
const suggestion = usePromptSuggestion(store, { spot, style: chosenStyle, shape })
const { writing, failure, idea, written } = suggestion

const { models, model, id: chosenModel } = kindOf(kind).choice
const options = models.map(({ id, name }) => ({ value: id, label: name }))

/** Unknown until the store has answered; one that fails is told when the drawing is asked for. */
const keys = useDrawingKeyOrigins()
const payment = computed(() => paymentOf(model.value, keys.value ?? {}))
function payerName(payer: PayerID): string {
  if (payer === 'chatgpt') return 'ChatGPT'
  return payer === 'kalka' ? media.value.kalkaCredits : drawingServiceOf(payer).name
}
const payers = computed(() =>
  paymentsFor(model.value).map(({ payer }) => ({ value: payer, label: payerName(payer) }))
)
const chosen = computed({
  get: () => payment.value.payer,
  set: (payer: PayerID) => (chosenPayer.value = payer)
})

/** A credit is a cent. */
const CREDITS_IN_DOLLAR = 100
const cost = computed(() => {
  if (payment.value.payer === 'chatgpt') return media.value.chatGPTPrice
  const { payer, offer } = payment.value
  if (payer === 'kalka') {
    const markup = kalkaCloudAI.value?.images?.markup ?? 1
    const credits = new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 })
    return media.value.creditsPrice({
      credits: credits.format(offer.price * markup * CREDITS_IN_DOLLAR)
    })
  }
  const price = new Intl.NumberFormat(locale.value, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    // The cheapest ones cost less than a cent.
    maximumFractionDigits: 3
  }).format(offer.price)
  const billed = { provider: payerName(payer), price }
  return kind === 'svg' ? media.value.svgPrice(billed) : media.value.imagePrice(billed)
})
const about = computed(() => `${media.value[model.value.strength]} ${cost.value}`)
const example = computed(() => {
  if (writing.value) return media.value.suggestingPrompt
  return kind === 'svg' ? media.value.svgPromptExample : media.value.imagePromptExample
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

/** The service whose key is missing; null when there is nothing to ask for. */
const needsKey = computed(() => {
  const { payer } = payment.value
  if (payer === 'kalka' || payer === 'chatgpt') return null
  return keys.value?.[payer] === null ? payer : null
})
const withChatGPT = computed(() => payment.value.payer === 'chatgpt')
/** Asked of Codex only once the person wants it, as that starts a program; null until it answers. */
const chatGPTReady = computedAsync(async () => !withChatGPT.value || (await isChatGPTReady()), null)
const canGenerate = computed(
  () => prompts.value[kind].trim().length > 0 && chatGPTReady.value !== false
)

/** A missing key is asked for over the dialog, which stays as it was if none is given. */
async function submit() {
  if (!canGenerate.value) return
  const service = needsKey.value
  if (service) {
    await askForDrawingKey(service, 'waiting')
    if (!(await drawingKeys.read(service))) return
  }
  open.value = false
  // A prompt Kalka wrote is in its style already, and an SVG has none.
  const isStyled = kind === 'svg' || written.value?.style === chosenStyle.value
  const style = isStyled ? 'auto' : chosenStyle.value
  void generate(store, kind, prompts.value[kind], { shape: shape.value, spot, style })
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
        {{ spot ? media.imageSpot({ layer: spot.name }) : media.imageSpotHint }}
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
          v-model="shape"
          class="min-w-0 flex-1"
          :options="shapes"
          :label="media.imageShape"
          data-test-id="generate-shape"
        />
      </div>
      <AppSelect
        v-if="payers.length > 1"
        v-model="chosen"
        :options="payers"
        :label="media.payWith"
        :display-label="media.paidWith({ payer: payerName(chosen) })"
        data-test-id="generate-payer"
      />
      <p class="text-xs text-muted">{{ about }}</p>
    </div>
    <AppAlert v-if="needsKey" :heading="media.modelNeedsKey({ provider: payerName(needsKey) })">
      <template #actions>
        <AppButton
          size="sm"
          variant="soft"
          data-test-id="generate-add-key"
          @click="askForDrawingKey(needsKey)"
        >
          {{ media.addKey }}
        </AppButton>
      </template>
    </AppAlert>
    <AppAlert
      v-if="chatGPTReady === false"
      :heading="media.chatGPTNeedsCodex"
      :description="media.chatGPTNeedsCodexHint"
      data-test-id="generate-needs-codex"
    />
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
