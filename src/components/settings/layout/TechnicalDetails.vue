<script setup lang="ts">
import { useAutomationMessages } from '@kalka/vue'

import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import { technicalOutput } from '@/theme/settings/layout'

/** What a tool printed when it failed, folded and never translated. Attributes go to the text. */
defineOptions({ inheritAttrs: false })
const { output } = defineProps<{ output: string }>()
const automation = useAutomationMessages()
</script>

<template>
  <AppCollapsible
    :label="automation.mcpFailureDetails"
    :ui="{ trigger: 'text-muted hover:text-surface', content: 'mt-1' }"
  >
    <pre :class="technicalOutput" v-bind="$attrs">{{ output }}</pre>
  </AppCollapsible>
</template>
