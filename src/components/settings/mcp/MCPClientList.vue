<script setup lang="ts">
import { partition } from 'es-toolkit/array'
import { computed, onMounted, ref } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import { canConnectMCPClients, useMCPClients } from '@/app/automation/mcp/clients'
import { clientList } from '@/theme/settings/mcp'

import MCPClientEntry from './MCPClientEntry.vue'
import MCPManualClient from './MCPManualClient.vue'

/** The apps that can design through Kalka. Those on this computer show; the rest are a click away. */
const automation = useAutomationMessages()
const { clients, config, refresh, connect, installExtension, stateOf } = useMCPClients()
const ui = clientList()
const all = ref(false)

const connectable = computed(() => canConnectMCPClients && clients.value.length > 0)
const sorted = computed(() => {
  const [here, elsewhere] = partition(clients.value, (client) => client.installed)
  return { here, elsewhere, split: here.length > 0 && elsewhere.length > 0 }
})
const shown = computed(() => (sorted.value.split && !all.value ? sorted.value.here : clients.value))

onMounted(refresh)
</script>

<template>
  <div :class="ui.root()" data-test-id="mcp-client-list">
    <div v-if="connectable" :class="ui.card()">
      <ul :class="ui.lines()">
        <MCPClientEntry
          v-for="client in shown"
          :key="client.id"
          :client="client"
          :state="stateOf(client.id)"
          @connect="connect(client.id)"
          @extend="installExtension(client.id)"
        />
      </ul>
      <button
        v-if="sorted.split"
        type="button"
        :class="ui.more()"
        :aria-expanded="all"
        @click="all = !all"
      >
        <icon-hugeicons-chevron-right :class="ui.chevron()" />
        {{ automation.clientsMore({ count: sorted.elsewhere.length }) }}
      </button>
    </div>
    <MCPManualClient :config="config" :foldable="connectable" />
  </div>
</template>
