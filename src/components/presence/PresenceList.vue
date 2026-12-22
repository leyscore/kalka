<script setup lang="ts">
import { useCommonMessages } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { personPicture } from '@/theme/collaboration/people'
import { presenceList } from '@/theme/collaboration/presence'

import FollowButton from './FollowButton.vue'
import PresenceAgent from './PresenceAgent.vue'
import type { PresencePersonRow } from './rows'

/** People, each followed by their agents, any of whom but yourself can be followed. */
const { rows } = defineProps<{ rows: PresencePersonRow[] }>()

const common = useCommonMessages()
const classes = slotClasses(presenceList())
</script>

<template>
  <ul data-test-id="collab-presence-list" :class="classes.root">
    <li
      v-for="{ clientId, name, picture, color, agents } in rows"
      :key="clientId === undefined ? 'self' : clientId"
    >
      <div data-slot="person" :class="classes.person">
        <img :class="personPicture()" :src="picture" alt="" draggable="false" />
        <template v-if="clientId === undefined">
          <span :class="classes.personName">
            {{ name || common.you }} ({{ common.youSuffix }})
          </span>
        </template>
        <template v-else>
          <span :class="classes.personName">{{ name }}</span>
          <FollowButton :target="{ kind: 'person', clientId }" :name="name" />
        </template>
      </div>
      <ul v-if="agents.length > 0">
        <PresenceAgent
          v-for="agent in agents"
          :key="agent.id"
          :agent="agent"
          :owner-color="color"
        />
      </ul>
    </li>
  </ul>
</template>
