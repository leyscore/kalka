<script setup lang="ts">
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'

import type { PreferenceToggle } from './toggles'

/** A group of on/off preferences, one line each, and whatever else belongs with them. */
const { toggles } = defineProps<{ toggles: PreferenceToggle[] }>()
</script>

<template>
  <SettingsGroup>
    <SettingsSwitch
      v-for="toggle in toggles"
      :key="toggle.id"
      :model-value="toggle.on"
      :label="toggle.label"
      :description="toggle.description"
      :data-test-id="`settings-${toggle.id}`"
      @update:model-value="toggle.set"
    />
    <slot />
  </SettingsGroup>
</template>
