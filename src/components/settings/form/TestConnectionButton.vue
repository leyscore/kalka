<script setup lang="ts">
import { useCommonMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'

/** Tries the connection as it is typed, before anything is saved. */
const { testing, disabled = false } = defineProps<{ testing: boolean; disabled?: boolean }>()
const common = useCommonMessages()
</script>

<template>
  <AppButton variant="outline" :loading="testing" :disabled="disabled">
    <template #leading>
      <slot name="icon"><icon-hugeicons-plug-zap aria-hidden="true" /></slot>
    </template>
    {{ testing ? common.testingConnection : common.testConnection }}
  </AppButton>
</template>
