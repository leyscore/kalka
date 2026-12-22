<script setup lang="ts">
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { computed } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import {
  DESIGN_ISSUE_SEVERITIES,
  type DesignIssueCounts,
  type DesignIssueSeverity
} from '@/app/editor/design-check/issues'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { designCheck } from '@/theme/design-check'

/** One toggle per severity, with its count: those left on are the ones listed. */
const { counts } = defineProps<{ counts: DesignIssueCounts }>()
const listed = defineModel<DesignIssueSeverity[]>({ required: true })

const messages = useDesignCheckMessages()
const styles = designCheck()

const toggles = computed(() => {
  const { errors, warnings, suggestions, filterBySeverity } = messages.value
  const names = { error: errors, warning: warnings, info: suggestions }
  return DESIGN_ISSUE_SEVERITIES.map((severity) => ({
    severity,
    count: counts[severity],
    name: `${names[severity]}: ${counts[severity]}`,
    tip: filterBySeverity({ severity: names[severity] })
  }))
})
</script>

<template>
  <ToggleGroupRoot
    v-model="listed"
    type="multiple"
    :aria-label="messages.filterSeverities"
    :class="styles.filters()"
  >
    <Tip v-for="toggle in toggles" :key="toggle.severity" as-child :label="toggle.tip">
      <ToggleGroupItem :value="toggle.severity" :aria-label="toggle.name" :class="styles.filter()">
        <SeverityIcon :severity="toggle.severity" />
        {{ toggle.count }}
      </ToggleGroupItem>
    </Tip>
  </ToggleGroupRoot>
</template>
