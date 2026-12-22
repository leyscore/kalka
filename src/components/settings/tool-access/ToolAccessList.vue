<script setup lang="ts">
import { computed } from 'vue'

import type { ToolAccessEntry, ToolAccessGroup } from '@/app/automation/tool-access/types'
import SettingsDisclosure from '@/components/settings/layout/SettingsDisclosure.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { toolAccess } from '@/theme/settings/tool-access'

/** The tools that only look and those that change things, each group with a switch for all of it. */
const { groups, expanded, isEnabled } = defineProps<{
  groups: ToolAccessGroup[]
  expanded: Record<ToolAccessEntry['effect'], boolean>
  isEnabled: (tool: ToolAccessEntry) => boolean
}>()
const emit = defineEmits<{
  'update:expanded': [effect: ToolAccessEntry['effect'], open: boolean]
  'set-group': [effect: ToolAccessEntry['effect'], enabled: boolean]
  'set-tool': [name: string, enabled: boolean]
}>()
const ui = toolAccess()
const filled = computed(() => groups.filter(({ tools }) => tools.length > 0))
</script>

<template>
  <div data-slot="tool-access-list">
    <SettingsDisclosure
      v-for="{ effect, label, enabled, state, tools } in filled"
      :key="effect"
      :class="ui.group()"
      :open="expanded[effect]"
      @update:open="emit('update:expanded', effect, $event)"
    >
      <template #label>{{ label }}</template>
      <template #actions>
        <AppSwitch
          :label="label"
          :state="state"
          :model-value="enabled"
          @update:model-value="emit('set-group', effect, $event)"
        />
      </template>
      <ul :class="ui.list()">
        <li v-for="tool in tools" :key="tool.name" :class="ui.tool()">
          <div :class="ui.words()">
            <code :class="ui.name()">{{ tool.name }}</code>
            <p :class="ui.description()">{{ tool.description }}</p>
          </div>
          <AppSwitch
            :label="tool.name"
            :model-value="isEnabled(tool)"
            @update:model-value="emit('set-tool', tool.name, $event)"
          />
        </li>
      </ul>
    </SettingsDisclosure>
  </div>
</template>
