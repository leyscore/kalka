<script setup lang="ts">
import { computed } from 'vue'

import type { ReviewFindingThread } from '@kalka/scene-graph'
import { useReviewMessages } from '@kalka/vue'

import { findingStatus } from '@/app/review/use'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/** One finding of a review, beside its pin: what is wrong, the fix, and Fix or Ignore. */
const { finding } = defineProps<{ finding: ReviewFindingThread }>()
const emit = defineEmits<{ fix: []; ignore: []; close: [] }>()
const texts = useReviewMessages()

const status = computed(() => findingStatus(finding))
const severity = computed(() => texts.value[finding.review.severity])
const reply = computed(() => (finding.messages.length > 1 ? finding.messages.at(-1) : undefined))
</script>

<template>
  <section
    class="w-72 rounded-xl border border-float-border bg-float p-3 text-xs text-surface shadow-lg"
    data-slot="review-finding-card"
    :data-status="status"
    :aria-label="
      texts.pinLabel({ number: finding.review.number, text: finding.messages[0]?.text ?? '' })
    "
  >
    <header class="flex items-center gap-2">
      <span
        class="flex size-5 shrink-0 items-center justify-center rounded-full bg-component text-[10px] font-semibold text-white tabular-nums data-[severity=blocking]:bg-issue-error data-[severity=important]:bg-issue-warning"
        :data-severity="finding.review.severity"
        aria-hidden="true"
        >{{ finding.review.number }}</span
      >
      <span class="font-medium">{{ severity }}</span>
      <span
        v-if="status !== 'open'"
        class="rounded-full bg-surface/[0.07] px-1.5 py-0.5 text-[10px] text-muted data-[status=fixed]:text-success"
        :data-status="status"
        >{{ texts[status] }}</span
      >
      <IconButton
        class="ml-auto"
        :label="texts.closeReview"
        data-test-id="review-finding-close"
        @click="emit('close')"
      >
        <icon-hugeicons-cancel-01 class="size-3.5" />
      </IconButton>
    </header>
    <p class="mt-2 leading-relaxed">{{ finding.messages[0]?.text }}</p>
    <p class="mt-2 rounded-lg bg-surface/[0.05] px-2.5 py-2 leading-relaxed text-subtle">
      <span class="font-medium text-surface">{{ texts.suggestedFix }}</span>
      {{ finding.review.fix }}
    </p>
    <p v-if="reply" class="mt-2 leading-relaxed text-muted">
      <span class="font-medium text-surface">{{ reply.author.name }}</span>
      {{ reply.text }}
    </p>
    <footer v-if="status === 'open'" class="mt-3 flex justify-end gap-1.5">
      <AppButton
        size="sm"
        variant="soft"
        data-test-id="review-finding-ignore"
        @click="emit('ignore')"
      >
        {{ texts.ignore }}
      </AppButton>
      <AppButton
        size="sm"
        color="primary"
        variant="solid"
        data-test-id="review-finding-fix"
        @click="emit('fix')"
      >
        <template #leading><icon-hugeicons-ai-magic aria-hidden="true" /></template>
        {{ texts.fix }}
      </AppButton>
    </footer>
  </section>
</template>
