<script setup lang="ts">
import { computed } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import type { DesignIssueCounts } from '@/app/editor/design-check/issues'
import Tip from '@/components/ui/overlay/Tip.vue'
import { pageIssueBadge } from '@/theme/design-check'

/**
 * How many problems a page has, beside its name in the page list. Suggestions do not count, and
 * a page without problems, or not checked yet (`null`), shows nothing.
 */
const { counts } = defineProps<{ counts: DesignIssueCounts | null }>()

const messages = useDesignCheckMessages()

const badge = computed(() => {
  const problems = [
    { severity: 'error' as const, name: messages.value.errors, count: counts?.error ?? 0 },
    { severity: 'warning' as const, name: messages.value.warnings, count: counts?.warning ?? 0 }
  ].filter(({ count }) => count > 0)
  if (problems.length === 0) return null
  const [{ severity }] = problems
  const total = problems.reduce((sum, { count }) => sum + count, 0)
  return {
    severity,
    text: total > 99 ? '99+' : total,
    label: problems.map(({ name, count }) => `${name}: ${count}`).join(', '),
    class: pageIssueBadge({ severity })
  }
})
</script>

<template>
  <Tip v-if="badge" :label="badge.label">
    <span
      role="img"
      :aria-label="badge.label"
      :data-issue-severity="badge.severity"
      :class="badge.class"
    >
      {{ badge.text }}
    </span>
  </Tip>
</template>
