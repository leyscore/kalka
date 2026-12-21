<script setup lang="ts">
import { computed } from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { serverFileChip } from '@/theme/collaboration/share'

/** Beside a document's name, tells a file on a Kalka server from a local one. */
const { serverName, viewOnly = false } = defineProps<{
  serverName: string
  /** The person may look at the file and not change it, which matters more than where it is. */
  viewOnly?: boolean
}>()

const messages = useCollaborationMessages()
const classes = useSlotClasses(
  () => serverFileChip({ viewOnly }),
  () => undefined
)
const text = computed(() =>
  viewOnly
    ? { label: messages.value.serverViewOnlyBadge, tip: messages.value.serverViewOnly }
    : { label: serverName, tip: messages.value.serverRoomSaved({ server: serverName }) }
)
</script>

<template>
  <Tip side="bottom" :label="text.tip">
    <span
      role="status"
      :data-view-only="viewOnly || undefined"
      data-test-id="server-file-chip"
      :class="classes.root"
    >
      <icon-hugeicons-view v-if="viewOnly" aria-hidden="true" :class="classes.icon" />
      <icon-hugeicons-server-stack-01 v-else aria-hidden="true" :class="classes.icon" />
      <span :class="classes.label">{{ text.label }}</span>
    </span>
  </Tip>
</template>
