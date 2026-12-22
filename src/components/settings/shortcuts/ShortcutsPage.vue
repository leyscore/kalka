<script setup lang="ts">
import ShortcutList from '@/components/keyboard-shortcuts/ShortcutList.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'

/** Settings › Shortcuts: the same list as the dialog that Help opens over a document. */
</script>

<template>
  <SettingsPage data-test-id="settings-shortcuts-panel"><ShortcutList /></SettingsPage>
</template>
