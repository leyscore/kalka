<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { openToolAccessSettings } from '@/app/automation/tool-access/settings/use'
import { webmcpMode } from '@/app/automation/webmcp/preferences'
import { webmcpRuntime } from '@/app/automation/webmcp/runtime'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { settingsFill } from '@/theme/settings/layout'

import MCPClientList from './MCPClientList.vue'
import MCPConnectionsSection from './MCPConnectionsSection.vue'
import MCPSettingsPanel from './MCPSettingsPanel.vue'
import RemoteAgentsPanel from './RemoteAgentsPanel.vue'
import WebMCPSettingsPanel from './WebMCPSettingsPanel.vue'

/** Settings › MCP: who may use Kalka's tools, and the servers Kalka's agent may use. */
const { automation, settings } = useI18n()
</script>

<template>
  <div :class="settingsFill" data-test-id="settings-mcp-panel">
    <MCPConnectionsSection>
      <SettingsSection data-test-id="settings-mcp-clients">
        <template #title>{{ automation.clientsTitle }}</template>
        <template #description>{{ automation.clientsDescription }}</template>
        <MCPClientList />
      </SettingsSection>
      <RemoteAgentsPanel />
      <WebMCPSettingsPanel v-model="webmcpMode" :state="webmcpRuntime" />
      <SettingsSection>
        <template #title>{{ settings.agentRights }}</template>
        <template #description>{{ settings.connectedAgentRightsDescription }}</template>
        <SettingsGroup>
          <SettingsRow
            :label="settings.drawingTools"
            :description="settings.drawingToolsDescription"
          >
            <AppButton
              variant="outline"
              :aria-label="`${settings.choose}: ${settings.drawingTools}`"
              data-test-id="settings-choose-tools"
              @click="openToolAccessSettings('mcp')"
            >
              {{ settings.choose }}
            </AppButton>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
      <MCPSettingsPanel />
    </MCPConnectionsSection>
  </div>
</template>
