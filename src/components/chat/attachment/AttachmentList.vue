<script setup lang="ts">
import type { AttachmentPresentation } from '@/app/ai/attachment/presentation/types'
import AttachmentCard from '@/components/chat/attachment/AttachmentCard.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatRequestTheme } from '@/theme/chat/turn'

/** The images and layers a request carried. */
const { attachments } = defineProps<{ attachments: AttachmentPresentation[] }>()
const classes = slotClasses(chatRequestTheme())
</script>

<template>
  <div :class="classes.attachments">
    <AttachmentCard v-for="item in attachments" :key="item.id" :attachment="item" />
  </div>
</template>
