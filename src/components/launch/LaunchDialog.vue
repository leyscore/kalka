<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

import { useCommonMessages, useLaunchMessages } from '@kalka/vue'

import { launchDialog } from '@/app/editor/launch/dialog'
import { AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'

/** Shows what people will see of the site before they open it, and lets it be said. */
const LaunchPanel = defineAsyncComponent(() => import('./LaunchPanel.vue'))
const messages = useLaunchMessages()
const common = useCommonMessages()
const { open } = launchDialog
</script>

<template>
  <AppDialogRoot v-model:open="open" size="xl" data-slot="launch-dialog">
    <AppDialogHeader
      :heading="messages.title"
      :description="messages.description"
      :close-label="common.close"
    />
    <LaunchPanel />
  </AppDialogRoot>
</template>
