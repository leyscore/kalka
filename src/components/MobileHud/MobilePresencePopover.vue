<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import HudButton from '@/components/mobile-hud/HudButton.vue'
import { useMobileRoom } from '@/components/MobileHud/room'
import AvatarStack from '@/components/presence/AvatarStack.vue'
import PresenceList from '@/components/presence/PresenceList.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { presencePopover } from '@/theme/mobile/presence-popover'

const { collaboration } = useI18n()
const { room, people, peopleLabel, statusText, following, follow, leave, rename } = useMobileRoom()
const styles = presencePopover()
</script>

<template>
  <AppPopover v-if="room.roomId !== null" :surface="styles.content()" @open-auto-focus.prevent>
    <template #trigger>
      <HudButton :label="peopleLabel" data-test-id="mobile-presence" :class="styles.trigger()">
        <span :class="styles.summary()">
          <span :data-status="room.status" :class="styles.dot()" />
          <AvatarStack :people="people" :max="4" />
        </span>
      </HudButton>
    </template>
    <p data-test-id="mobile-room-status" :class="styles.status()">{{ statusText }}</p>
    <PresenceList :rows="people" :following="following" @follow="follow" @rename="rename" />
    <AppButton variant="outline" :class="styles.leave()" @click="leave">
      {{ collaboration.disconnect }}
    </AppButton>
  </AppPopover>
</template>
