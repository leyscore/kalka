<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages, vTestId } from '@kalka/vue'

import type { MCPClientState, MCPClientStatus } from '@/app/automation/mcp/clients'
import AppButton from '@/components/ui/button/AppButton.vue'
import { clientList } from '@/theme/settings/mcp'

import MCPClientFeedback from './MCPClientFeedback.vue'

/** One app on this computer: whether it is there and connected, and the button that connects it. */
const { client, state } = defineProps<{ client: MCPClientStatus; state: MCPClientState }>()
const emit = defineEmits<{ connect: []; extend: [] }>()
const automation = useAutomationMessages()
const ui = clientList()

const presence = computed(() => {
  if (client.connected) {
    return { state: 'connected', label: automation.value.clientConnectedStatus }
  }
  return client.installed
    ? { state: 'detected', label: automation.value.clientDetected }
    : { state: 'missing', label: automation.value.clientNotInstalled }
})
</script>

<template>
  <li v-test-id="`mcp-client-${client.id}`" :class="ui.line()">
    <div :class="ui.client()">
      <span :class="ui.dot()" :data-state="presence.state" aria-hidden="true" />
      <div :class="ui.words()">
        <p :class="ui.name()">{{ client.name }}</p>
        <p :class="ui.status()">{{ presence.label }}</p>
      </div>
      <AppButton
        v-if="client.extension"
        size="xs"
        variant="ghost"
        :loading="state.state === 'opening'"
        :data-test-id="`mcp-client-extension-${client.id}`"
        @click="emit('extend')"
      >
        {{ automation.clientInstallExtension }}
      </AppButton>
      <AppButton
        size="xs"
        :variant="client.connected ? 'ghost' : 'outline'"
        :loading="state.state === 'connecting'"
        :data-test-id="`mcp-client-connect-${client.id}`"
        @click="emit('connect')"
      >
        {{ client.connected ? automation.clientReconnect : automation.clientConnect }}
      </AppButton>
    </div>
    <MCPClientFeedback :client="client" :state="state" />
  </li>
</template>
