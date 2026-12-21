<script setup lang="ts">
import { HoverCardContent, HoverCardPortal, HoverCardRoot, HoverCardTrigger } from 'reka-ui'
import { computed } from 'vue'

import type { FollowTarget } from '@/app/presence/types'
import { useFollowToggle } from '@/components/presence/follow'
import PersonAvatar from '@/components/presence/PersonAvatar.vue'
import PresenceList from '@/components/presence/PresenceList.vue'
import type { PresencePersonRow } from '@/components/presence/rows'
import { slotClasses } from '@/components/ui/styles'
import { peopleControls } from '@/theme/collaboration/people'
import { presenceCard } from '@/theme/collaboration/presence'

/** A collaborator in the avatar stack: clicking follows them, pointing shows their agents. */
const { person, clientId, following } = defineProps<{
  person: PresencePersonRow
  clientId: number
  following: FollowTarget | null
}>()
const emit = defineEmits<{ follow: [target: FollowTarget | null] }>()

const controls = slotClasses(peopleControls())
const card = slotClasses(presenceCard())
const toggle = useFollowToggle(() => following)
const target = computed<FollowTarget>(() => ({ kind: 'person', clientId }))
const followed = computed(() => toggle.isOn(target.value))
</script>

<template>
  <HoverCardRoot :open-delay="250" :close-delay="150">
    <HoverCardTrigger as-child>
      <button
        type="button"
        data-test-id="collab-peer-avatar"
        :data-following="followed || undefined"
        :aria-label="toggle.label(target, person.name)"
        :class="controls.trigger"
        @click="emit('follow', toggle.toggled(target))"
      >
        <PersonAvatar :person="person" :name="person.name" :followed="followed" interactive />
      </button>
    </HoverCardTrigger>
    <HoverCardPortal>
      <HoverCardContent
        align="end"
        :side-offset="8"
        :class="card.root"
        data-test-id="collab-peer-card"
      >
        <PresenceList :rows="[person]" :following="following" @follow="emit('follow', $event)" />
      </HoverCardContent>
    </HoverCardPortal>
  </HoverCardRoot>
</template>
