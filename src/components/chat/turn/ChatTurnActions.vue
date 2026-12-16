<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useReviewMessages } from '@kalka/vue'

import { compactTokens, durationParts } from '@/app/ai/chat/progress/estimate'
import { runDuration, type RunStats } from '@/app/ai/chat/progress/stats'
import { turnEdits } from '@/app/ai/chat/turns'
import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

const {
  messageId,
  canRegenerate = false,
  empty = false,
  reverted = false,
  stopped = false,
  undone = 0,
  edits = 0,
  reconnect = false,
  reconnecting = false,
  stats = {},
  reviewable = false
} = defineProps<{
  messageId: string
  /** How long the reply ran and the tokens it used, as far as its agent said. */
  stats?: RunStats
  canRegenerate?: boolean
  /** The reply failed before any content, so asking again is a retry. */
  empty?: boolean
  /** Every edit of the reply was undone, by Undo or Revert; it stays in the chat, marked. */
  reverted?: boolean
  /** How many of the reply's edits are undone, and how many it made. */
  undone?: number
  edits?: number
  /** The user stopped the reply before it finished. */
  stopped?: boolean
  /** The reply failed on a sign-in that expired, which asking again cannot fix. */
  reconnect?: boolean
  reconnecting?: boolean
  /** The last reply made something a second agent can review. */
  reviewable?: boolean
}>()
const emit = defineEmits<{
  regenerate: []
  revert: []
  restore: []
  reconnect: []
  review: []
}>()
const { ai, locale } = useI18n()
const review = useReviewMessages()

const timeLimited = computed(() => stats.timeLimit !== undefined)
/** What the reply cost, in time and tokens, such as “2 min 14 s” and “48.2k tokens”. */
const cost = computed(() => {
  const parts: string[] = []
  const ms = runDuration(stats)
  if (ms !== null) {
    const { minutes, seconds } = durationParts(ms)
    if (minutes === 0) parts.push(ai.value.turnDurationSeconds({ seconds }))
    else if (seconds === 0) parts.push(ai.value.turnDurationMinutes({ minutes }))
    else parts.push(ai.value.turnDuration({ minutes, seconds }))
  }
  if (stats.tokens !== undefined && stats.tokens > 0) {
    parts.push(ai.value.turnTokens({ tokens: compactTokens(stats.tokens, locale.value) }))
  }
  return parts.length > 0 ? parts : null
})

const turn = computed(() => turnEdits(messageId))
const revertable = computed(() => turn.value?.revertable === true)
const restorable = computed(() => turn.value?.restorable === true)
const partlyUndone = computed(() => undone > 0 && undone < edits)
</script>

<template>
  <div
    v-if="
      stopped ||
      timeLimited ||
      cost ||
      partlyUndone ||
      revertable ||
      reverted ||
      canRegenerate ||
      reviewable
    "
    class="flex flex-wrap items-center gap-1"
    data-slot="chat-turn-actions"
  >
    <span
      v-if="timeLimited"
      class="inline-flex items-center gap-1 px-2 text-[11px] text-muted"
      data-slot="chat-turn-time-limited"
    >
      <icon-hugeicons-time-quarter-pass class="size-3" aria-hidden="true" />
      {{ ai.turnTimeLimited({ minutes: stats.timeLimit ?? 0 }) }}
    </span>
    <span
      v-else-if="stopped"
      class="inline-flex items-center gap-1 px-2 text-[11px] text-muted"
      data-slot="chat-turn-stopped"
    >
      <icon-hugeicons-stop-circle class="size-3" aria-hidden="true" />
      {{ ai.turnStopped }}
    </span>
    <!-- What is undone shows whether or not Redo can still bring it back. -->
    <span
      v-if="partlyUndone"
      class="inline-flex items-center gap-1 px-2 text-[11px] text-muted"
      data-slot="chat-turn-undone"
    >
      <icon-hugeicons-undo-02 class="size-3" aria-hidden="true" />
      {{ ai.turnPartlyUndone({ undone, total: edits }) }}
    </span>
    <span
      v-else-if="reverted"
      class="inline-flex items-center gap-1 px-2 text-[11px] text-muted"
      data-slot="chat-turn-reverted"
    >
      <icon-hugeicons-undo-02 class="size-3" aria-hidden="true" />
      {{ ai.turnReverted }}
    </span>
    <Tip v-if="reviewable && !reverted" :label="review.askReviewHint">
      <button
        type="button"
        class="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full bg-surface/[0.07] px-2.5 text-[11px] font-medium text-surface shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_10%,transparent)] transition-[background-color,scale] duration-150 outline-none hover:bg-surface/[0.12] focus-visible:ring-1 focus-visible:ring-panel-focus active:scale-[0.96] motion-reduce:active:scale-100"
        data-test-id="chat-review-turn"
        @click="emit('review')"
      >
        <icon-hugeicons-search-visual class="size-3" aria-hidden="true" />
        {{ review.askReview }}
      </button>
    </Tip>
    <AppButton
      v-if="restorable"
      size="xs"
      variant="ghost"
      data-test-id="chat-restore-turn"
      @click="emit('restore')"
    >
      <template #leading><icon-hugeicons-redo-02 aria-hidden="true" /></template>
      {{ ai.restoreTurn }}
    </AppButton>
    <AppButton
      v-if="revertable"
      size="xs"
      variant="ghost"
      data-test-id="chat-revert-turn"
      @click="emit('revert')"
    >
      <template #leading><icon-hugeicons-undo-02 aria-hidden="true" /></template>
      {{ ai.revertTurn }}
    </AppButton>
    <AppButton
      v-if="canRegenerate && reconnect"
      size="xs"
      variant="ghost"
      data-test-id="chat-reconnect"
      :loading="reconnecting"
      @click="emit('reconnect')"
    >
      <template #leading><icon-hugeicons-key-round aria-hidden="true" /></template>
      {{ reconnecting ? ai.reconnecting : ai.reconnect }}
    </AppButton>
    <AppButton
      v-else-if="canRegenerate"
      size="xs"
      variant="ghost"
      data-test-id="chat-regenerate"
      @click="emit('regenerate')"
    >
      <template #leading><icon-hugeicons-refresh-cw aria-hidden="true" /></template>
      {{ empty ? ai.retryRequest : revertable ? ai.revertAndRegenerate : ai.regenerate }}
    </AppButton>
    <span
      v-if="cost"
      class="ms-auto inline-flex items-center gap-1 px-2 text-[11px] text-muted tabular-nums"
      data-slot="chat-turn-cost"
    >
      <icon-hugeicons-clock-01 class="size-3" aria-hidden="true" />
      <span v-for="(part, index) in cost" :key="index" :class="{ 'ms-1.5': index > 0 }">{{
        part
      }}</span>
    </span>
  </div>
</template>
