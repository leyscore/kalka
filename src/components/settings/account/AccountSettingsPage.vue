<script setup lang="ts">
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import ServerSettingsPanel from '@/components/settings/server/ServerSettingsPanel.vue'

import AccountProfile from './AccountProfile.vue'
</script>

<template>
  <SettingsPage>
    <div class="flex flex-col gap-6" data-test-id="settings-account-panel">
      <AccountProfile />
      <ServerSettingsPanel />
    </div>
  </SettingsPage>
</template>
