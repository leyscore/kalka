<script setup lang="ts">
import { computed } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { agentSetupCheck } from '@/theme/settings/agents'

/** One thing an agent needs, whether it is there, and the button that puts it there. */
const {
  ready,
  fix,
  fixing = false,
  disabled = false
} = defineProps<{
  ready: boolean
  /** What the button says. Without it there is none, and the `link` slot can offer another way. */
  fix?: string
  fixing?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ fix: [] }>()
const ui = computed(() => agentSetupCheck({ ready }))
</script>

<template>
  <li :class="ui.root()" :data-status="ready ? 'available' : 'missing'">
    <icon-hugeicons-circle-check v-if="ready" :class="ui.icon()" aria-hidden="true" />
    <icon-hugeicons-circle-dashed v-else :class="ui.icon()" aria-hidden="true" />
    <span :class="ui.words()"><slot /></span>
    <AppButton
      v-if="fix"
      variant="outline"
      size="xs"
      :loading="fixing"
      :disabled="disabled"
      @click="emit('fix')"
    >
      {{ fix }}
    </AppButton>
    <slot v-else name="link" />
  </li>
</template>
