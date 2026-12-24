<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import { mcpRuntime } from '@/app/automation/mcp/runtime'
import { useMCPSettings } from '@/app/automation/mcp/settings/use'
import { useToolAccess } from '@/app/automation/tool-access/settings/list'
import { useToolAccessSettings } from '@/app/automation/tool-access/settings/use'
import type { ToolAccessEntry } from '@/app/automation/tool-access/types'
import SettingsHeading from '@/components/settings/layout/SettingsHeading.vue'
import MCPRestartButton from '@/components/settings/mcp/MCPRestartButton.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogBody } from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { settingsFill } from '@/theme/settings/layout'
import { settingsColumn } from '@/theme/settings/shell'
import { toolAccess } from '@/theme/settings/tool-access'

import ToolAccessList from './ToolAccessList.vue'

/** Settings › Tool access: what Kalka's agent may do, and what the apps connected to it may. */
const automation = useAutomationMessages()
const { target, tools, disabled, selectTarget, reset } = useToolAccessSettings()
const access = useToolAccess(tools, disabled)
const { search, expanded, enabledCount } = access
useMCPSettings()
const ui = toolAccess()

const words = computed(() => {
  const say = automation.value
  if (target.value === 'ai') {
    return { intro: say.aiToolAccessDescription, notice: say.aiToolsNotice }
  }
  return {
    intro: say.mcpToolAccessDescription,
    notice: mcpRuntime.externallyManaged ? say.externalRestartNotice : say.toolsRestartNotice
  }
})
const targets = computed(() => [
  { value: 'ai', label: automation.value.builtInAI },
  { value: 'mcp', label: automation.value.localMCP }
])
const groups = computed(() => {
  const labels = {
    read: automation.value.readOnlyTools,
    write: automation.value.sideEffectTools
  }
  return access.groups.value.map((group) => ({ ...group, label: labels[group.effect] }))
})

function fold(effect: ToolAccessEntry['effect'], open: boolean): void {
  expanded.value[effect] = open
}
</script>

<template>
  <div :class="settingsFill" data-slot="tool-access">
    <div :class="ui.bar()">
      <div :class="settingsColumn"><SettingsHeading /></div>
      <div :class="ui.toolbar()" data-slot="tool-access-toolbar">
        <SegmentedControl
          class="max-sm:w-full"
          :model-value="target"
          :options="targets"
          :label="automation.toolAccessTarget"
          @update:model-value="selectTarget"
        />
        <span :class="ui.count()">
          {{ automation.toolsEnabled({ enabled: enabledCount, total: tools.length }) }}
        </span>
        <AppButton size="xs" variant="link" @click="reset">
          {{ automation.restoreToolDefaults }}
        </AppButton>
        <AppInput
          v-model="search"
          type="search"
          :class="ui.search()"
          :placeholder="automation.searchTools"
          :aria-label="automation.searchTools"
        />
      </div>
    </div>
    <AppDialogBody :ui="{ body: 'p-5 sm:p-6' }">
      <div :class="settingsColumn">
        <p :class="ui.intro()">{{ words.intro }}</p>
        <ToolAccessList
          v-if="access.visibleTools.value.length"
          :groups="groups"
          :expanded="expanded"
          :is-enabled="access.isEnabled"
          @update:expanded="fold"
          @set-group="access.setGroupEnabled"
          @set-tool="access.setToolEnabled"
        />
        <AppPlaceholder v-else :label="automation.noMatchingTools" />
        <p :class="ui.notice()">{{ words.notice }}</p>
        <div v-if="target === 'mcp'" class="pt-2">
          <MCPRestartButton />
        </div>
      </div>
    </AppDialogBody>
  </div>
</template>
