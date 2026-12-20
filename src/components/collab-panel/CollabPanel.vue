<script setup lang="ts">
import { computed } from 'vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { useLiveClientLink } from '@/app/prototype/share/live'
import CollabAvatarStack from '@/components/collab-panel/CollabAvatarStack.vue'
import CollabSharePopover from '@/components/collab-panel/CollabSharePopover.vue'
import { provideCollabPanel } from '@/components/collab-panel/context'

const collab = provideCollabPanel()
const store = useActiveEditorStoreRef()
// The file's client link follows it while it is open, Share panel open or not.
useLiveClientLink(
  computed(() => (collab.inServerRoom && collab.state.roomId ? collab.state.roomId : null)),
  store,
  computed(() => collab.viewOnly)
)
</script>

<template>
  <div class="flex w-full items-center justify-end gap-2">
    <CollabAvatarStack />
    <div class="flex-1" />
    <CollabSharePopover />
  </div>
</template>
