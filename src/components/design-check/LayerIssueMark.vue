<script setup lang="ts">
import { computed } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import type { LayerIssueMark } from '@/app/editor/design-check/layers'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { layerIssueMark as theme } from '@/theme/design-check'

/** What the design check found on a layer, as an icon, or only inside it, as a dot. */
const { mark } = defineProps<{ mark: LayerIssueMark }>()

const messages = useDesignCheckMessages()
const label = computed(() => {
  const { layerIssues, layerContainsIssues } = messages.value
  return mark.own ? layerIssues({ count: mark.count }) : layerContainsIssues
})
const styles = computed(() => theme({ severity: mark.severity }))
</script>

<template>
  <Tip :label="label">
    <span
      role="img"
      :aria-label="label"
      :data-issue-own="mark.own || undefined"
      :data-issue-severity="mark.severity"
      :class="styles.root()"
    >
      <span v-if="!mark.own" :class="styles.dot()" />
      <SeverityIcon v-else :severity="mark.severity" />
    </span>
  </Tip>
</template>
