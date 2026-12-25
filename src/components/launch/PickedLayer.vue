<script setup lang="ts">
import { useLaunchMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { launchPartTheme } from '@/theme/launch'

/** The layer that a picture of the site is drawn from, and how to pick another. */
const { name } = defineProps<{
  label: string
  /** The layer's name, once one is picked. */
  name?: string
}>()
const emit = defineEmits<{ pick: []; remove: [] }>()
const messages = useLaunchMessages()
const ui = launchPartTheme()
</script>

<template>
  <div role="group" :aria-label="label" :class="ui.field()">
    <span :class="ui.label()">{{ label }}</span>
    <div :class="ui.picture()">
      <AppButton variant="soft" data-slot="launch-pick" @click="emit('pick')">
        {{ messages.choose }}
      </AppButton>
      <span :class="ui.pictureName()">{{ name }}</span>
      <IconButton v-if="name !== undefined" :label="messages.remove" @click="emit('remove')">
        <icon-hugeicons-cancel-01 class="size-3.5" />
      </IconButton>
    </div>
  </div>
</template>
