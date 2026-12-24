<script setup lang="ts">
import { useCollaborationMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { sharePanel } from '@/theme/collaboration/share'

/** Prepare for developers, as the last way to share a file. */
const emit = defineEmits<{ open: [] }>()

const messages = useCollaborationMessages()
const classes = slotClasses(sharePanel())
</script>

<template>
  <section :class="[classes.section, classes.row]" data-slot="handoff-entry">
    <span :class="classes.words">
      <span :class="classes.label">{{ messages.handoffEntry }}</span>
      <span :class="classes.note">{{ messages.handoffEntryDescription }}</span>
    </span>
    <AppButton variant="soft" :aria-label="messages.handoffEntry" @click="emit('open')">
      {{ messages.handoffPrepare }}
    </AppButton>
  </section>
</template>
