import { computed } from 'vue'
import IconActivity from '~icons/hugeicons/activity-01'
import IconCloud from '~icons/hugeicons/cloud'
import IconImage from '~icons/hugeicons/image-01'
import IconPlug from '~icons/hugeicons/plug'
import IconSettings from '~icons/hugeicons/settings-01'
import IconSparkles from '~icons/hugeicons/sparkles'
import IconUser from '~icons/hugeicons/user'

import { useSettingsMessages } from '@kalka/vue'

import { settingsSection, type SettingsSection } from '@/app/settings/open'

import type { SettingsSidebarGroup } from './sidebar'

/** The sections in the sidebar's order, what the open one is called and what it is for. */
export function useSettingsSections() {
  const messages = useSettingsMessages()

  const groups = computed<SettingsSidebarGroup[]>(() => [
    {
      id: 'account',
      label: messages.value.account,
      sections: [
        { value: 'server', label: messages.value.account, icon: IconUser },
        { value: 'general', label: messages.value.preferences, icon: IconSettings }
      ]
    },
    {
      id: 'workspace',
      label: messages.value.groupWorkspace,
      sections: [
        { value: 'storage', label: messages.value.navSharedStorage, icon: IconCloud },
        { value: 'media', label: messages.value.navImages, icon: IconImage }
      ]
    },
    {
      id: 'ai',
      label: messages.value.groupAI,
      sections: [
        { value: 'ai', label: messages.value.navKalkaAI, icon: IconSparkles },
        { value: 'mcp', label: messages.value.navAgents, icon: IconPlug }
      ]
    },
    {
      id: 'advanced',
      label: messages.value.groupAdvanced,
      sections: [{ value: 'diagnostics', label: messages.value.diagnostics, icon: IconActivity }]
    }
  ])
  const listed = computed(() => groups.value.flatMap((group) => group.sections))

  const purposes = computed<Record<SettingsSection, string>>(() => ({
    server: messages.value.accountDescription,
    general: messages.value.preferencesDescription,
    storage: messages.value.storageDescription,
    media: messages.value.mediaDescription,
    ai: messages.value.aiDescription,
    mcp: messages.value.mcpDescription,
    tools: messages.value.chooseToolsDescription,
    usage: messages.value.usageDescription,
    diagnostics: messages.value.diagnosticsDescription
  }))

  /** Tool access is a page inside Agents and MCP: reached from it, with a way back to it. */
  const parent = computed(() => (settingsSection.value === 'tools' ? ('mcp' as const) : undefined))
  const title = computed(() =>
    parent.value
      ? messages.value.chooseTools
      : (listed.value.find(({ value }) => value === settingsSection.value)?.label ?? '')
  )

  return {
    groups,
    parent,
    title,
    purpose: computed(() => purposes.value[settingsSection.value]),
    isListed: (value: string): value is SettingsSection =>
      listed.value.some((section) => section.value === value)
  }
}
