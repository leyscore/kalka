<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import HudButton from '@/components/mobile-hud/HudButton.vue'
import { useShareLink } from '@/components/MobileHud/room'

const { collaboration } = useI18n()
const share = useShareLink()
</script>

<template>
  <HudButton :label="collaboration.share" @click="share">
    <template #leading><icon-hugeicons-share-01 class="size-3.5" /></template>
  </HudButton>
</template>
