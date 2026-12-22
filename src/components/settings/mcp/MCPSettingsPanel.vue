<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import {
  mcpAuthenticationEnabled,
  mcpRootDirectory,
  mcpSelectionOnly
} from '@/app/automation/mcp/preferences'
import { mcpRuntime } from '@/app/automation/mcp/runtime'
import { useMCPSettings } from '@/app/automation/mcp/settings/use'
import { openToolAccessSettings } from '@/app/automation/tool-access/settings/use'
import { isTauri } from '@/app/tauri/env'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyField from '@/components/ui/input/AppCopyField.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { serverPart } from '@/theme/settings/mcp'

import MCPFailureAlert from './MCPFailureAlert.vue'
import MCPRestartButton from './MCPRestartButton.vue'

/** The server on this computer that apps reach Kalka through: its state, and what it may do. */
const { automation, common, settings } = useI18n()
const { restart, chooseRootDirectory } = useMCPSettings()
const desktop = isTauri()
const address = serverPart({ kind: 'address' })
const folder = serverPart({ kind: 'folder' })

const status = computed(() => {
  const { statusIdle, statusStarting, statusRunning, statusStopped, statusError } = automation.value
  return {
    idle: statusIdle,
    starting: statusStarting,
    running: statusRunning,
    stopped: statusStopped,
    error: statusError
  }[mcpRuntime.status]
})
</script>

<template>
  <SettingsSection data-test-id="settings-mcp-automation-panel">
    <template #title>{{ automation.localServer }}</template>
    <template #description>{{ automation.description }}</template>
    <SettingsGroup>
      <SettingsRow :label="automation.status">
        <span :class="address.value()" role="status">{{ status }}</span>
      </SettingsRow>
      <div :class="address.root()">
        <p :class="address.title()">{{ automation.address }}</p>
        <AppCopyField
          look="plain"
          :value="mcpRuntime.endpoint"
          :copy-label="common.copy"
          :copied-label="common.copied"
        />
      </div>
      <SettingsRow v-if="mcpRuntime.version" :label="automation.version">
        <code :class="address.value()">{{ mcpRuntime.version }}</code>
      </SettingsRow>
      <SettingsRow
        :label="automation.authentication"
        :description="automation.authenticationDescription"
      >
        <AppSwitch
          v-model="mcpAuthenticationEnabled"
          :label="automation.authentication"
          data-test-id="settings-mcp-authentication"
        />
      </SettingsRow>
      <SettingsRow
        :label="automation.selectionScope"
        :description="automation.selectionScopeDescription"
      >
        <AppSwitch
          v-model="mcpSelectionOnly"
          :label="automation.selectionScope"
          data-test-id="settings-mcp-selection-scope"
        />
      </SettingsRow>
      <div :class="folder.root()">
        <p :class="folder.title()">{{ automation.rootDirectory }}</p>
        <p :class="folder.path()">{{ mcpRootDirectory || automation.rootDirectoryDefault }}</p>
        <p :class="folder.words()">{{ automation.rootDirectoryDescription }}</p>
        <div v-if="desktop || mcpRootDirectory" :class="folder.actions()">
          <AppButton
            v-if="mcpRootDirectory"
            size="xs"
            variant="outline"
            @click="mcpRootDirectory = ''"
          >
            {{ automation.useDefaultRoot }}
          </AppButton>
          <AppButton
            v-if="desktop"
            size="xs"
            variant="outline"
            data-test-id="settings-mcp-root-directory"
            @click="chooseRootDirectory"
          >
            {{ automation.chooseRootDirectory }}
          </AppButton>
        </div>
      </div>
    </SettingsGroup>
    <MCPFailureAlert
      v-if="mcpRuntime.failure"
      :failure="mcpRuntime.failure"
      :restarting="mcpRuntime.checking || mcpRuntime.status === 'starting'"
      :externally-managed="mcpRuntime.externallyManaged"
      @restart="restart"
    />
    <div>
      <AppButton variant="link" @click="openToolAccessSettings('mcp')">
        {{ settings.toolAccess }}
      </AppButton>
    </div>
    <!-- A failure offers to restart on its own. -->
    <div v-if="!mcpRuntime.failure">
      <MCPRestartButton data-test-id="settings-mcp-restart" />
    </div>
  </SettingsSection>
</template>
