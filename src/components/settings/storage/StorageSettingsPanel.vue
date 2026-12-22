<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'

import { useSettingsMessages, useStorageMessages } from '@kalka/vue'

import { useStorageSettings } from '@/app/integrations/storage/settings/use'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SetupTag from '@/components/settings/layout/SetupTag.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'

import StorageEditor from './StorageEditor.vue'

/** Settings › Storage: the bucket files are kept in, and the way to what is in it. */
const settings = useSettingsMessages()
const storage = useStorageMessages()
const router = useRouter()
const connection = useStorageSettings()
const { provider, configured, dirty, busy } = connection
const editing = ref(false)
useSettingsFormGuard({ dirty, busy, cancel: () => toggle(false) }, editing)

/** Either way the draft starts again from what is saved. */
function toggle(open: boolean): void {
  connection.reset()
  editing.value = open
}

/** The workspace has its own address, and leaving that of Settings closes them. */
async function openWorkspace(): Promise<void> {
  await router.push('/storage')
}
</script>

<template>
  <StorageEditor
    v-if="editing"
    :connection="connection"
    @done="editing = false"
    @cancel="toggle(false)"
  />
  <SettingsPage v-else data-test-id="settings-storage-panel">
    <SettingsSection>
      <template #title>{{ settings.storage }}</template>
      <template #description>{{ provider.description }}</template>
      <AppActionRow @click="toggle(true)">
        {{ provider.label }}
        <template #description>
          {{ configured ? settings.configured : settings.notConfigured }}
        </template>
        <template #trailing>
          <span v-if="configured">{{ settings.edit }}</span>
          <SetupTag v-else />
          <icon-hugeicons-chevron-right class="size-3.5" />
        </template>
      </AppActionRow>
      <!-- There is nothing to open before a bucket is set up, which the row above does. -->
      <AppButton
        v-if="configured"
        class="self-start"
        variant="outline"
        data-test-id="settings-storage-open-workspace"
        @click="openWorkspace"
      >
        {{ storage.openWorkspace }}
      </AppButton>
    </SettingsSection>
  </SettingsPage>
</template>
