<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import {
  mcpAuthenticationEnabled,
  mcpRootDirectory,
  mcpSelectionOnly
} from '@/app/automation/mcp/preferences'
import { mcpRuntime } from '@/app/automation/mcp/runtime'
import { useMCPSettings } from '@/app/automation/mcp/settings/use'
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
const automation = useAutomationMessages()
const { restart, chooseRootDirectory } = useMCPSettings()
const desktop = isTauri()
const address = serverPart({ kind: 'address' })
const folder = serverPart({ kind: 'folder' })

/** Who may connect, and what they may see. */
const limits = computed(() => {
  const say = automation.value
  return [
    {
      id: 'authentication',
      label: say.authentication,
      description: say.authenticationDescription,
      on: mcpAuthenticationEnabled
    },
    {
      id: 'selection-scope',
      label: say.selectionScope,
      description: say.selectionScopeDescription,
      on: mcpSelectionOnly
    }
  ]
})
const failure = computed(() => {
  const { failure: cause, checking, status: state, externallyManaged } = mcpRuntime
  return (
    cause && { failure: cause, externallyManaged, restarting: checking || state === 'starting' }
  )
})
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
  <SettingsSection
    data-test-id="settings-mcp-automation-panel"
    :heading="automation.localServer"
    :description="automation.description"
  >
    <SettingsGroup>
      <SettingsRow :label="automation.status">
        <span :class="address.value()" role="status">{{ status }}</span>
      </SettingsRow>
      <div :class="address.root()">
        <p :class="address.title()">{{ automation.address }}</p>
        <AppCopyField look="plain" :value="mcpRuntime.endpoint" />
      </div>
      <SettingsRow v-if="mcpRuntime.version" :label="automation.version">
        <code :class="address.value()">{{ mcpRuntime.version }}</code>
      </SettingsRow>
      <SettingsRow
        v-for="{ id, label, description, on } in limits"
        :key="id"
        v-bind="{ label, description }"
      >
        <AppSwitch
          :model-value="on.value"
          :label="label"
          :data-test-id="`settings-mcp-${id}`"
          @update:model-value="on.value = $event"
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
    <!-- A failure offers to restart on its own. -->
    <MCPFailureAlert v-if="failure" v-bind="failure" @restart="restart" />
    <div v-else>
      <MCPRestartButton data-test-id="settings-mcp-restart" />
    </div>
  </SettingsSection>
</template>
