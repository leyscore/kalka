<script setup lang="ts">
import { HoverCardContent, HoverCardPortal, HoverCardRoot, HoverCardTrigger } from 'reka-ui'
import { computed } from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { follow, presenceOf } from '@/app/presence/registry'
import type { FollowTarget } from '@/app/presence/types'
import { slotClasses } from '@/components/ui/styles'
import { presenceCard } from '@/theme/collaboration/presence'

import AvatarStack from './AvatarStack.vue'
import PresenceList from './PresenceList.vue'
import { pagePresenceRows } from './rows'
import { usePresenceSelf } from './self'

/**
 * Around a page in a list of pages: pointing at it shows who is there and what their agents do on
 * it, to follow them. A page nobody is on is left as it is.
 */
const { pageId } = defineProps<{ pageId: string }>()

const messages = useCollaborationMessages()
const store = useActiveEditorStoreRef()
const self = usePresenceSelf()
const classes = slotClasses(presenceCard())

const presence = computed(() => store.value && presenceOf(store.value))
const people = computed(() =>
  presence.value ? pagePresenceRows(self.value, presence.value.peers.value, pageId) : []
)

function choose(target: FollowTarget | null): void {
  if (store.value) follow(store.value, target)
}
</script>

<template>
  <slot v-if="people.length === 0" />
  <HoverCardRoot v-else :open-delay="350" :close-delay="150">
    <HoverCardTrigger as-child>
      <slot />
    </HoverCardTrigger>
    <HoverCardPortal>
      <HoverCardContent
        side="right"
        align="start"
        :side-offset="8"
        :class="classes.root"
        data-test-id="page-presence-card"
      >
        <div :class="classes.heading">
          <AvatarStack :people="people" size="md" />
          <span :class="classes.title">{{ messages.onThisPage }}</span>
        </div>
        <PresenceList
          :rows="people"
          :following="presence?.following.value ?? null"
          @follow="choose"
        />
      </HoverCardContent>
    </HoverCardPortal>
  </HoverCardRoot>
</template>
