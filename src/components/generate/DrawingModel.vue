<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { computed, watchEffect } from 'vue'

import { useI18n } from '@kalka/vue'

import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import { askForDrawingKey } from '@/app/editor/drawing-services/ask'
import { useDrawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import { drawingServiceOf, type DrawingServiceID } from '@/app/editor/drawing-services/services'
import { isChatGPTReady } from '@/app/editor/generate/chatgpt'
import { kindOf, type GeneratedKind } from '@/app/editor/generate/kinds'
import { modelFromImages, startsFromImages } from '@/app/editor/generate/models'
import {
  chosenPayer,
  keyedService,
  paymentOf,
  paymentsFor,
  type PayerID
} from '@/app/editor/generate/payers'
import { formatPrice } from '@/app/i18n/price'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** The model that draws and who pays, with what it costs and the key it needs. */
const { kind, fromImages = false } = defineProps<{
  kind: GeneratedKind
  /** Only models that can start from images are offered. */
  fromImages?: boolean
}>()
/** Whether what is chosen can draw, once it has its key. */
const ready = defineModel<boolean>('ready', { default: false })
/** The service whose key is missing; null when there is nothing to ask for. */
const missingKey = defineModel<DrawingServiceID | null>('missingKey', { default: null })
const { media, locale } = useI18n()

const choice = computed(() => kindOf(kind).choice)
const model = computed(() =>
  fromImages ? modelFromImages(choice.value) : choice.value.model.value
)
const chosenModel = computed({
  get: () => model.value.id,
  set: (id: string) => (choice.value.id.value = id)
})
const options = computed(() =>
  choice.value.models
    .filter((offered) => !fromImages || startsFromImages(offered))
    .map(({ id, name }) => ({ value: id, label: name }))
)

/** Unknown until the store has answered; one that fails is told when the drawing is asked for. */
const keys = useDrawingKeyOrigins()
const payment = computed(() => paymentOf(model.value, keys.value ?? {}, fromImages))
function payerName(payer: PayerID): string {
  if (payer === 'chatgpt') return 'ChatGPT'
  return payer === 'kalka' ? media.value.kalkaCredits : drawingServiceOf(payer).name
}
const payers = computed(() =>
  paymentsFor(model.value, fromImages).map(({ payer }) => ({
    value: payer,
    label: payerName(payer)
  }))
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
  const billed = { provider: payerName(payer), price: formatPrice(offer.price) }
  return kind === 'svg' ? media.value.svgPrice(billed) : media.value.imagePrice(billed)
})
const about = computed(() => `${media.value[model.value.strength]} ${cost.value}`)

watchEffect(() => {
  const service = keyedService(payment.value.payer)
  missingKey.value = service && keys.value?.[service] === null ? service : null
})
const withChatGPT = computed(() => payment.value.payer === 'chatgpt')
/** Asked of Codex only once the person wants it, as that starts a program; null until it answers. */
const chatGPTReady = computedAsync(async () => !withChatGPT.value || (await isChatGPTReady()), null)
watchEffect(() => (ready.value = chatGPTReady.value !== false))
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <div class="flex gap-2">
      <AppSelect
        v-model="chosenModel"
        class="min-w-0 flex-1"
        :options="options"
        :label="media.model"
        data-test-id="generate-model"
      />
      <slot />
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
  <AppAlert v-if="missingKey" :heading="media.modelNeedsKey({ provider: payerName(missingKey) })">
    <template #actions>
      <AppButton
        size="sm"
        variant="soft"
        data-test-id="generate-add-key"
        @click="askForDrawingKey(missingKey)"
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
</template>
