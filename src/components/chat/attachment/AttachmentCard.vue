<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { upperFirst } from 'es-toolkit/string'
import { computed, ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { AttachmentPresentation } from '@/app/ai/attachment/presentation/types'
import { AppDialogBody, AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'
import { slotClasses } from '@/components/ui/styles'
import { chatAttachmentTheme } from '@/theme/chat/attachment'

/** One attachment of a request, small; a click shows it large with what it is. */
const { attachment } = defineProps<{ attachment: AttachmentPresentation }>()

const t = useAIMessages()
const classes = slotClasses(chatAttachmentTheme())
const viewing = ref(false)
const picture = useObjectUrl(() => attachment.preview)

/** `PNG` for an image, `Component set` for a layer. */
const kind = computed(() =>
  attachment.kind === 'image'
    ? (attachment.mediaType.split('/')[1]?.toUpperCase() ?? 'Image')
    : upperFirst(attachment.nodeType.toLowerCase().replaceAll('_', ' '))
)
const facts = computed(() => {
  const { x, y } = attachment.originalSize
  return `${kind.value}, ${Math.round(x)} × ${Math.round(y)}`
})
</script>

<template>
  <button
    type="button"
    :class="classes.card"
    :aria-label="t.viewAttachment({ name: attachment.name })"
    @click="viewing = true"
  >
    <!-- The button names the attachment; its thumbnail and caption need no second name. -->
    <img v-if="picture" alt="" :src="picture" :class="classes.thumbnail" />
    <span :class="classes.name">{{ attachment.name }}</span>
  </button>

  <AppDialogRoot v-model:open="viewing" size="xl">
    <AppDialogHeader
      :heading="attachment.name"
      :description="t.attachmentPreview"
      :close-label="t.closeAttachmentPreview"
    />
    <AppDialogBody :class="classes.viewer">
      <img v-if="picture" :alt="attachment.name" :src="picture" :class="classes.picture" />
    </AppDialogBody>
    <div :class="classes.facts">{{ facts }}</div>
  </AppDialogRoot>
</template>
