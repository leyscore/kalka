<script setup lang="ts">
import { compact } from 'es-toolkit'
import { computed } from 'vue'

import { useI18n, useReviewMessages } from '@kalka/vue'

import type { EarlyEnd } from '@/app/ai/chat/metadata'
import { compactTokens, durationParts } from '@/app/ai/chat/progress/estimate'
import { runDuration, type RunStats } from '@/app/ai/chat/progress/stats'
import { turnEdits } from '@/app/ai/chat/turns'
import AskAgainButton from '@/components/chat/turn/AskAgainButton.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatTurnActionsTheme } from '@/theme/chat/turn'

/** The row under a reply: how it ended, what can be done about it, and what it cost. */
const {
  edits = 0,
  undone = 0,
  stats = {},
  canRegenerate,
  empty,
  messageId,
  reverted,
  reviewable,
  ended = null
} = defineProps<{
  messageId: string
  /** How long the reply ran and the tokens it used, as far as its agent said. */
  stats?: RunStats
  /** How many edits the reply made, and how many of them are undone. */
  edits?: number
  undone?: number
  /** Every edit of the reply was undone, by Undo or Revert; it stays in the chat, marked. */
  reverted?: boolean
  /** How the reply ended before it was finished. */
  ended?: EarlyEnd | null
  /** The reply failed before any content, so asking again is a retry. */
  empty?: boolean
  canRegenerate?: boolean
  /** The last reply made something a second agent can review. */
  reviewable?: boolean
  /** The reply failed on a sign-in that expired, which asking again cannot fix. */
  reconnect?: boolean
  reconnecting?: boolean
}>()
const emit = defineEmits<{
  regenerate: []
  reconnect: []
  revert: []
  restore: []
  review: []
}>()

const { ai: t, locale } = useI18n()
const reviewTexts = useReviewMessages()
const classes = slotClasses(chatTurnActionsTheme())
const history = computed(() => turnEdits(messageId))

const duration = computed(() => {
  const ms = runDuration(stats)
  if (ms === null) return null
  const { minutes, seconds } = durationParts(ms)
  if (minutes === 0) return t.value.turnDurationSeconds({ seconds })
  if (seconds === 0) return t.value.turnDurationMinutes({ minutes })
  return t.value.turnDuration({ minutes, seconds })
})
/** What the reply cost, in time and tokens, such as “2 min 14 s” and “48.2k tokens”. */
const cost = computed(() =>
  compact([
    duration.value,
    stats.tokens && stats.tokens > 0
      ? t.value.turnTokens({ tokens: compactTokens(stats.tokens, locale.value) })
      : null
  ])
)

/** Why the reply ended early. The time limit is a stop too, and says more than Stopped. */
const ending = computed(() => {
  if (stats.timeLimit !== undefined) return 'time-limited'
  return ended
})
/** What of the reply's edits is undone, whether or not Redo can still bring it back. */
const undoing = computed(() => {
  if (undone > 0 && undone < edits) {
    return { slot: 'undone', text: t.value.turnPartlyUndone({ undone, total: edits }) }
  }
  return reverted ? { slot: 'reverted', text: t.value.turnReverted } : null
})
const askAgain = computed(() => {
  if (empty) return t.value.retryRequest
  return history.value?.revertable ? t.value.revertAndRegenerate : t.value.regenerate
})
const shown = computed(
  () =>
    ending.value !== null ||
    undoing.value !== null ||
    cost.value.length > 0 ||
    history.value?.revertable === true ||
    canRegenerate ||
    reviewable
)
</script>

<template>
  <div v-if="shown" data-slot="chat-turn-actions" :class="classes.root">
    <span v-if="ending" :class="classes.note" :data-slot="`chat-turn-${ending}`">
      <template v-if="ending === 'time-limited'">
        <icon-hugeicons-time-quarter-pass :class="classes.noteIcon" aria-hidden="true" />
        {{ t.turnTimeLimited({ minutes: stats.timeLimit ?? 0 }) }}
      </template>
      <template v-else-if="ending === 'cut-off'">
        <icon-hugeicons-unlink-01 :class="classes.noteIcon" aria-hidden="true" />
        {{ t.turnCutOff }}
      </template>
      <template v-else>
        <icon-hugeicons-stop-circle :class="classes.noteIcon" aria-hidden="true" />
        {{ t.turnStopped }}
      </template>
    </span>
    <span v-if="undoing" :class="classes.note" :data-slot="`chat-turn-${undoing.slot}`">
      <icon-hugeicons-undo-02 :class="classes.noteIcon" aria-hidden="true" />
      {{ undoing.text }}
    </span>
    <Tip v-if="reviewable && !reverted" :label="reviewTexts.askReviewHint">
      <button
        type="button"
        data-test-id="chat-review-turn"
        :class="classes.review"
        @click="emit('review')"
      >
        <icon-hugeicons-search-visual :class="classes.noteIcon" aria-hidden="true" />
        {{ reviewTexts.askReview }}
      </button>
    </Tip>
    <AppButton
      v-if="history?.restorable"
      data-test-id="chat-restore-turn"
      variant="ghost"
      size="xs"
      @click="emit('restore')"
    >
      <template #leading><icon-hugeicons-redo-02 aria-hidden="true" /></template>
      {{ t.restoreTurn }}
    </AppButton>
    <AppButton
      v-if="history?.revertable"
      data-test-id="chat-revert-turn"
      variant="ghost"
      size="xs"
      @click="emit('revert')"
    >
      <template #leading><icon-hugeicons-undo-02 aria-hidden="true" /></template>
      {{ t.revertTurn }}
    </AppButton>
    <AskAgainButton
      v-if="canRegenerate"
      of="reply"
      :label="askAgain"
      :reconnect="reconnect"
      :reconnecting="reconnecting"
      @ask="emit('regenerate')"
      @reconnect="emit('reconnect')"
    />
    <span v-if="cost.length > 0" data-slot="chat-turn-cost" :class="classes.cost">
      <icon-hugeicons-clock-01 :class="classes.noteIcon" aria-hidden="true" />
      <span v-for="part in cost" :key="part" :class="classes.costPart">{{ part }}</span>
    </span>
  </div>
</template>
