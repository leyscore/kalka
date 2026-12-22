<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

import { useI18n } from '@kalka/vue'

import HudButton from '@/components/mobile-hud/HudButton.vue'
import { useMobileRoom } from '@/components/MobileHud/room'
import AvatarStack from '@/components/presence/AvatarStack.vue'
import PresenceList from '@/components/presence/PresenceList.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { presencePopover } from '@/theme/mobile/presence-popover'

const { collaboration } = useI18n()
const { room, people, peopleLabel, statusText, following, follow, leave, rename } = useMobileRoom()
const styles = presencePopover()
</script>

<template>
  <PopoverRoot v-if="room.roomId !== null">
    <PopoverTrigger as-child>
      <HudButton :label="peopleLabel" data-test-id="mobile-presence" :class="styles.trigger()">
        <span :class="styles.summary()">
          <span :data-status="room.status" :class="styles.dot()" />
          <AvatarStack :people="people" :max="4" />
        </span>
      </HudButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        side="bottom"
        align="center"
        :side-offset="8"
        :modal="false"
        :class="styles.content()"
        @open-auto-focus.prevent
      >
        <p data-test-id="mobile-room-status" :class="styles.status()">{{ statusText }}</p>
        <PresenceList :rows="people" :following="following" @follow="follow" @rename="rename" />
        <AppButton variant="outline" :class="styles.leave()" @click="leave">
          {{ collaboration.disconnect }}
        </AppButton>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
