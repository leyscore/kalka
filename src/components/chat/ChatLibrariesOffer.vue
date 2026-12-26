<script setup lang="ts">
import { useAIMessages, useCommonMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatPanelTheme } from '@/theme/chat/panel'

/** One quiet line that offers to connect a design-reference library, and closes for good. */
const emit = defineEmits<{ choose: []; dismiss: [] }>()
const t = useAIMessages()
const common = useCommonMessages()
const classes = slotClasses(chatPanelTheme())
</script>

<template>
  <div data-test-id="chat-libraries-offer" :class="classes.location">
    <div :class="classes.locationText">
      <Tip as-child :label="t.librariesReminder">
        <AppButton variant="link" size="xs" @click="emit('choose')">
          {{ t.librariesLabel }}
        </AppButton>
      </Tip>
    </div>
    <IconButton size="sm" :label="common.close" @click="emit('dismiss')">
      <icon-hugeicons-cancel-01 class="size-3.5" />
    </IconButton>
  </div>
</template>
