<script setup lang="ts">
import { useAIMessages } from '@kalka/vue'

import type { ImageAttachmentDraft } from '@/app/ai/attachment/image/types'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatImageDraftTheme } from '@/theme/chat/attachment'

/** The images that go with the message, each with a way to leave it out. */
const { images } = defineProps<{ images: readonly ImageAttachmentDraft[] }>()
const emit = defineEmits<{ remove: [image: ImageAttachmentDraft] }>()

const t = useAIMessages()
const classes = slotClasses(chatImageDraftTheme())
</script>

<template>
  <div :class="classes.list">
    <div v-for="image in images" :key="image.previewURL" :class="classes.item">
      <img
        height="40"
        width="40"
        :alt="image.file.name"
        :src="image.previewURL"
        :class="classes.thumbnail"
      />
      <span :class="classes.name">{{ image.file.name }}</span>
      <IconButton
        size="xs"
        :label="t.removeImageAttachment({ name: image.file.name })"
        @click="emit('remove', image)"
      >
        <icon-hugeicons-x :class="classes.removeIcon" />
      </IconButton>
    </div>
  </div>
</template>
