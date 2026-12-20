<script setup lang="ts">
import { computed } from 'vue'

import { useBriefMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  countActiveAutomations,
  frameAutomationsOf,
  openFrameAutomations
} from '@/app/frame-automations/settings'
import AppButton from '@/components/ui/button/AppButton.vue'
import { frameAutomations } from '@/theme/brief'

/**
 * Under a frame's dev status: how many automations run when a frame is marked ready, and the way
 * to set them up.
 */
const { frameId } = defineProps<{ frameId: string | null }>()
const store = useEditorStore()
const messages = useBriefMessages()
const styles = frameAutomations()
const settings = frameAutomationsOf(store)
const active = computed(() => countActiveAutomations(settings.value))
</script>

<template>
  <div :class="styles.row()" data-slot="frame-automations">
    <span :class="styles.rowLabel()">{{ messages.automations }}</span>
    <span :class="styles.rowValue()" data-slot="frame-automations-count">
      {{ active > 0 ? messages.automationsOn(active) : messages.automationsOff }}
    </span>
    <AppButton
      size="xs"
      data-test-id="frame-automations-edit"
      @click="openFrameAutomations(frameId)"
    >
      <template #leading><icon-hugeicons-flash class="size-3" /></template>
      {{ messages.automationsEdit }}
    </AppButton>
  </div>
</template>
