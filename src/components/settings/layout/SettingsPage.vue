<script setup lang="ts">
import { AppDialogBody, AppDialogFooter } from '@/components/ui/dialog'
import { settingsColumn } from '@/theme/settings/shell'

import SettingsHeading from './SettingsHeading.vue'
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <AppDialogBody :ui="{ body: 'px-5 pt-4 pb-16 sm:px-8 md:pt-11' }">
      <!-- A row's label and its control stay within reach of each other on a wide window. -->
      <div :class="settingsColumn" data-slot="settings-page"><SettingsHeading /><slot /></div>
    </AppDialogBody>
    <AppDialogFooter v-if="$slots.footer">
      <slot name="footer" />
    </AppDialogFooter>
  </div>
</template>
