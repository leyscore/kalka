<script setup lang="ts">
import { useAIMessages } from '@kalka/vue'

import { setupTag } from '@/theme/settings/layout'

/** Says a row leads to something not set up yet. */
const messages = useAIMessages()
</script>

<template>
  <span :class="setupTag">{{ messages.modelSetUp }}</span>
</template>
