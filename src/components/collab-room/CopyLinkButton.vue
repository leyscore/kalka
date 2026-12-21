<script setup lang="ts">
import { useCollaborationMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'

/** Copies a link, and says it did for as long as `copied` holds. */
const { copied, label } = defineProps<{ copied: boolean; label: string }>()

const messages = useCollaborationMessages()
</script>

<template>
  <AppButton>
    <template #leading>
      <icon-hugeicons-check v-if="copied" class="size-3" />
      <icon-hugeicons-copy v-else class="size-3" />
    </template>
    {{ copied ? messages.linkCopied : label }}
  </AppButton>
</template>
