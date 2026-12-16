<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, ref, useTemplateRef, type ComponentPublicInstance } from 'vue'

import type { ViewportTransform } from '@kalka/core/geometry'
import { commentPosition } from '@kalka/scene-graph'
import { useReviewMessages } from '@kalka/vue'

import { commentCardPlacement } from '@/app/comments/placement'
import { useEditorStore } from '@/app/editor/active-store'
import { findingStatus, useDesignReview } from '@/app/review/use'
import BrandSpinner from '@/components/brand/BrandSpinner.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

import ReviewFindingCard from './ReviewFindingCard.vue'

/**
 * The newest design review on the canvas: a bar at the top with its score and Fix all, and a
 * numbered pin on each finding's layer that opens it. Pins keep their size at any zoom.
 */
const { view, drawn } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
  drawn?: ViewportTransform | null
}>()

const store = useEditorStore()
const review = useDesignReview(store)
const texts = useReviewMessages()
const layer = ref<HTMLElement | null>(null)
const placement = computed(() => drawn ?? view)
const verdictOpen = ref(false)

const onPage = computed(() => review.review.value?.anchor.pageId === view.currentPageId)

const pins = computed(() => {
  void store.state.sceneVersion
  void store.state.renderVersion
  if (!onPage.value) return []
  const { panX, panY, zoom } = placement.value
  return review.findings.value.flatMap((finding) => {
    const status = findingStatus(finding)
    const point = commentPosition(store.graph, finding)
    if (!point || status === 'ignored') return []
    return [{ finding, status, left: point.x * zoom + panX, top: point.y * zoom + panY }]
  })
})

const openPin = computed(() =>
  pins.value.find((pin) => pin.finding.id === review.openFinding.value)
)

const card = useTemplateRef<ComponentPublicInstance>('card')
const layerSize = useElementSize(layer)
const cardSize = useElementSize(card, undefined, { box: 'border-box' })
const cardPosition = computed(() => {
  const pin = openPin.value
  if (!pin) return null
  const { left, top } = commentCardPlacement(
    pin,
    { width: cardSize.width.value, height: cardSize.height.value },
    { width: layerSize.width.value, height: layerSize.height.value }
  )
  return { left: `${left}px`, top: `${top}px` }
})

const score = computed(() => review.review.value?.review.score)
const verdict = computed(() => review.review.value?.messages[0]?.text ?? '')

function toggle(id: string) {
  review.openFinding.value = review.openFinding.value === id ? null : id
}
</script>

<template>
  <div
    ref="layer"
    class="pointer-events-none absolute inset-0 overflow-hidden"
    data-slot="review-layer"
  >
    <div
      v-if="review.review.value && onPage"
      class="pointer-events-auto absolute bottom-20 left-1/2 flex max-w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 flex-col rounded-xl border border-glass-strong-border bg-glass-strong text-xs text-surface shadow-(--toolbar-shadow) backdrop-blur-[24px]"
      data-slot="review-bar"
      :data-state="review.working.value ? 'working' : review.stopped.value ? 'stopped' : 'done'"
      role="status"
    >
      <p
        v-if="verdictOpen && verdict && !review.working.value"
        class="border-b border-hairline px-3 py-2 leading-relaxed text-subtle"
        data-slot="review-verdict"
      >
        {{ verdict }}
      </p>
      <div class="flex items-center gap-2 py-1.5 pr-1.5 pl-2">
        <template v-if="review.working.value">
          <BrandSpinner />
          <span class="font-medium">{{ texts.reviewerName }}</span>
          <span class="text-muted">{{ texts.reviewing }}</span>
          <span v-if="review.findings.value.length" class="text-muted tabular-nums">
            {{ texts.notes(review.findings.value.length) }}
          </span>
        </template>
        <template v-else-if="review.stopped.value">
          <icon-hugeicons-alert-circle class="size-3.5 text-muted" aria-hidden="true" />
          <span class="text-muted">{{ texts.reviewStopped }}</span>
          <AppButton size="xs" variant="soft" data-test-id="review-retry" @click="review.retry()">
            {{ texts.retryReview }}
          </AppButton>
        </template>
        <template v-else>
          <button
            type="button"
            class="flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus"
            data-test-id="review-verdict-toggle"
            :aria-expanded="verdictOpen"
            @click="verdictOpen = !verdictOpen"
          >
            <span
              class="rounded-md bg-surface/[0.08] px-1.5 py-0.5 font-semibold tabular-nums"
              data-slot="review-score"
              :aria-label="texts.scoreLabel({ score: score ?? 0 })"
              >{{ texts.score({ score: score ?? 0 }) }}</span
            >
            <span class="font-medium">{{ texts.review }}</span>
            <span class="text-muted tabular-nums">{{
              texts.notes(review.findings.value.length)
            }}</span>
            <icon-hugeicons-chevron-up
              class="size-3 text-muted transition-transform data-[open]:rotate-180"
              :data-open="verdictOpen || undefined"
              aria-hidden="true"
            />
          </button>
          <AppButton
            v-if="review.pending.value.length > 0"
            size="xs"
            color="primary"
            variant="solid"
            data-test-id="review-fix-all"
            @click="review.fixAll()"
          >
            <template #leading><icon-hugeicons-ai-magic aria-hidden="true" /></template>
            {{ texts.fixAll }}
          </AppButton>
          <span v-else class="px-1 text-muted">{{ texts.allHandled }}</span>
        </template>
        <IconButton :label="texts.closeReview" data-test-id="review-close" @click="review.close()">
          <icon-hugeicons-cancel-01 class="size-3.5" />
        </IconButton>
      </div>
    </div>

    <button
      v-for="pin in pins"
      :key="pin.finding.id"
      type="button"
      class="pointer-events-auto absolute flex size-5 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-component text-[10px] font-semibold text-white tabular-nums shadow-md transition-[scale] hover:scale-110 data-[open]:scale-125 data-[severity=blocking]:bg-issue-error data-[severity=important]:bg-issue-warning data-[status=fixed]:bg-success data-[status=fixing]:animate-pulse motion-reduce:transition-none"
      data-slot="review-pin"
      :data-severity="pin.finding.review.severity"
      :data-status="pin.status"
      :data-open="review.openFinding.value === pin.finding.id || undefined"
      :aria-label="
        texts.pinLabel({
          number: pin.finding.review.number,
          text: pin.finding.messages[0]?.text ?? ''
        })
      "
      :style="{ left: `${pin.left}px`, top: `${pin.top}px` }"
      @pointerdown.stop
      @click="toggle(pin.finding.id)"
    >
      <icon-hugeicons-tick-02 v-if="pin.status === 'fixed'" class="size-3" aria-hidden="true" />
      <template v-else>{{ pin.finding.review.number }}</template>
    </button>

    <ReviewFindingCard
      v-if="openPin && cardPosition"
      ref="card"
      class="pointer-events-auto absolute"
      :finding="openPin.finding"
      :style="cardPosition"
      @fix="review.fix([openPin.finding])"
      @ignore="review.ignore(openPin.finding)"
      @close="review.openFinding.value = null"
    />
  </div>
</template>
