<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { compact } from 'es-toolkit/array'
import { computed } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import { MCP_INSTALL_TARGET, type MCPFailure } from '@/app/automation/mcp/failure'
import { toast } from '@/app/shell/ui'
import TechnicalDetails from '@/components/settings/layout/TechnicalDetails.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

/** Why the local server is not running and what to do about it. */
const { failure, externallyManaged } = defineProps<{
  failure: MCPFailure
  /** Something other than Kalka started the server, so only that can start it again. */
  externallyManaged?: boolean
  restarting?: boolean
}>()
defineEmits<{ restart: [] }>()
const { copy } = useClipboard()
const automation = useAutomationMessages()

const reason = computed((): [heading: string, advice: string] => {
  const say = automation.value
  const { code, detail } = failure
  switch (code) {
    case 'not-installed':
      return [
        say.mcpFailureNotInstalled,
        say.mcpFailureNotInstalledHint({ package: MCP_INSTALL_TARGET })
      ]
    case 'permission-denied':
      return [say.mcpFailurePermission, say.mcpFailurePermissionHint]
    case 'exited':
      return [say.mcpFailureExited, say.mcpFailureExitedHint]
    case 'timeout':
      return [say.mcpFailureTimeout, say.mcpFailureTimeoutHint]
    case 'malformed':
      return [say.mcpFailureMalformed, say.mcpFailureMalformedHint]
    case 'rejected':
      return [say.mcpFailureRejected, say.mcpFailureRejectedHint]
    case 'unreachable':
      return [
        say.mcpFailureUnreachable,
        say.mcpFailureUnreachableHint({ endpoint: detail ?? 'the local server' })
      ]
    case 'port-in-use':
      return [say.mcpFailurePortInUse({ port: detail ?? '7600' }), say.mcpFailurePortInUseHint]
    case 'unknown':
      return [say.mcpFailureUnknown, say.mcpFailureUnknownHint]
  }
})

/** The advice already names the address, the port or the refusal: only the rest has more to show. */
const output = computed(() => {
  const told = ['rejected', 'unreachable', 'port-in-use'].includes(failure.code)
  return told ? undefined : failure.detail?.trim()
})

async function copyReport(): Promise<void> {
  const { code, detail } = failure
  // VueUse has a fallback of its own and never throws; waiting for it keeps the toast honest.
  await copy(compact([`code=${code}`, detail && `detail=${detail}`]).join('\n'))
  toast.info(automation.value.mcpFailureCopied)
}
</script>

<template>
  <AppAlert
    tone="error"
    data-test-id="settings-mcp-failure"
    :heading="reason[0]"
    :description="reason[1]"
  >
    <template v-if="output" #details>
      <TechnicalDetails :output="output" data-test-id="settings-mcp-failure-detail" />
    </template>
    <template #actions>
      <AppButton size="xs" variant="outline" @click="copyReport">
        {{ automation.mcpFailureCopy }}
      </AppButton>
      <AppButton
        v-bind="{ disabled: externallyManaged, loading: restarting }"
        size="xs"
        variant="outline"
        @click="$emit('restart')"
      >
        {{ externallyManaged ? automation.externallyManaged : automation.restart }}
      </AppButton>
    </template>
  </AppAlert>
</template>
