<script setup lang="ts">
import { computed } from 'vue'

import { useDiagnosticsMessages } from '@kalka/vue'

import type { UsageTotals } from '@/app/usage/summarize'
import { usageTotals } from '@/theme/settings/usage'

import { useUsageFormat } from './useUsageFormat'

/** Four numbers that say it all: what it cost, how much went through, and how much was reused. */
const { paid, totals } = defineProps<{
  totals: UsageTotals
  /** The part of the cost billed to the person's API keys. */
  paid: number | null
}>()
const t = useDiagnosticsMessages()
const format = useUsageFormat()
const ui = usageTotals()

const shown = computed(() => {
  const { cached, cost, replies, tokens } = totals
  const none = t.value.usageNotReported
  return [
    {
      id: 'cost',
      name: t.value.usageCost,
      value: cost === null ? none : format.cost(cost),
      hint: paid === null ? t.value.usageCostHint : t.value.usagePaid({ cost: format.cost(paid) })
    },
    {
      id: 'tokens',
      name: t.value.usageTokens,
      value: format.tokens(tokens),
      hint: t.value.usageTokensHint
    },
    {
      id: 'cached',
      name: t.value.usageCached,
      value: cached === null ? none : format.share(cached),
      hint: t.value.usageCachedHint
    },
    {
      id: 'replies',
      name: t.value.usageReplies,
      value: format.count(replies),
      hint:
        replies > 0 ? t.value.usagePerReply({ tokens: format.tokens(tokens / replies) }) : undefined
    }
  ]
})
</script>

<template>
  <dl :class="ui.root()" data-test-id="settings-usage-totals">
    <div v-for="{ hint, id, name, value } in shown" :key="id" :class="ui.total()">
      <dt :class="ui.name()">{{ name }}</dt>
      <dd :class="ui.value()">{{ value }}</dd>
      <dd v-if="hint" :class="ui.hint()">{{ hint }}</dd>
    </div>
  </dl>
</template>
