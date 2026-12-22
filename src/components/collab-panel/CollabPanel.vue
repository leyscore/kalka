<script setup lang="ts">
import { computed } from 'vue'

import { useCollabInjected } from '@/app/collab/context'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { renameAgent } from '@/app/presence/registry'
import { useLiveClientLink } from '@/app/prototype/share/live'
import { providePeopleActions } from '@/components/presence/follow'
import { presenceRows } from '@/components/presence/rows'
import { usePresenceSelf } from '@/components/presence/self'

import CollabSharePopover from './CollabSharePopover.vue'
import { provideCollabPanel } from './context'
import PresenceAvatars from './PresenceAvatars.vue'

/** Who is around the document on screen, and Share, at the end of the top bar. */
const panel = provideCollabPanel()
const collab = useCollabInjected()
const store = useActiveEditorStoreRef()
const self = usePresenceSelf()

const people = computed(() =>
  presenceRows(self.value, panel.room.peers, (pageId) => store.value?.graph.getNode(pageId)?.name)
)

providePeopleActions({
  following: computed(() => collab?.following.value ?? null),
  follow: (target) => collab?.follow(target),
  rename(agentId, name) {
    if (store.value) renameAgent(store.value, agentId, name)
  }
})

// The file's client link follows it for as long as it is open, not only while Share is.
useLiveClientLink(
  computed(() => panel.documentId),
  store,
  computed(() => panel.viewOnly)
)
</script>

<template>
  <div class="flex w-full items-center justify-end gap-2">
    <PresenceAvatars
      :rows="people"
      :connected="panel.room.status === 'live'"
      :in-room="panel.room.roomId !== null"
      @leave="panel.leave"
    />
    <div class="flex-1" />
    <CollabSharePopover />
  </div>
</template>
