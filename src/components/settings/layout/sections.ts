import { computed } from 'vue'
import IconActivity from '~icons/hugeicons/activity-01'
import IconUsage from '~icons/hugeicons/analytics-01'
import IconCloud from '~icons/hugeicons/cloud'
import IconUpdates from '~icons/hugeicons/download-01'
import IconImage from '~icons/hugeicons/image-01'
import IconKeyboard from '~icons/hugeicons/keyboard'
import IconSkills from '~icons/hugeicons/magic-wand-01'
import IconDictation from '~icons/hugeicons/mic-01'
import IconAppearance from '~icons/hugeicons/paint-board'
import IconPlug from '~icons/hugeicons/plug'
import IconEditing from '~icons/hugeicons/ruler'
import IconAgent from '~icons/hugeicons/shield-01'
import IconModels from '~icons/hugeicons/sparkles'
import IconUser from '~icons/hugeicons/user'

import { useI18n } from '@kalka/vue'

import { toolAccessTarget } from '@/app/automation/tool-access/settings/use'
import { settingsSection, type SettingsSection } from '@/app/settings/open'

import type { SettingsSidebarGroup } from './sidebar'

/** The sections in the sidebar's order, what the open one is called and what it is for. */
export function useSettingsSections() {
  const { settings: messages } = useI18n()

  const groups = computed<SettingsSidebarGroup[]>(() => [
    {
      id: 'general',
      label: messages.value.general,
      sections: [
        { value: 'server', label: messages.value.account, icon: IconUser },
        { value: 'appearance', label: messages.value.appearance, icon: IconAppearance },
        { value: 'editing', label: messages.value.editing, icon: IconEditing },
        { value: 'shortcuts', label: messages.value.navShortcuts, icon: IconKeyboard }
      ]
    },
    {
      id: 'ai',
      label: messages.value.groupAI,
      sections: [
        { value: 'ai', label: messages.value.navModels, icon: IconModels },
        { value: 'agent', label: messages.value.navAgent, icon: IconAgent },
        { value: 'mcp', label: messages.value.mcp, icon: IconPlug },
        { value: 'skills', label: messages.value.skills, icon: IconSkills },
        { value: 'dictation', label: messages.value.navDictation, icon: IconDictation },
        { value: 'usage', label: messages.value.usage, icon: IconUsage }
      ]
    },
    {
      id: 'files',
      label: messages.value.groupFiles,
      sections: [
        { value: 'storage', label: messages.value.navSharedStorage, icon: IconCloud },
        { value: 'media', label: messages.value.navImages, icon: IconImage }
      ]
    },
    {
      id: 'application',
      label: messages.value.groupApplication,
      sections: [
        { value: 'updates', label: messages.value.navUpdates, icon: IconUpdates },
        { value: 'diagnostics', label: messages.value.diagnostics, icon: IconActivity }
      ]
    }
  ])
  const listed = computed(() => groups.value.flatMap((group) => group.sections))

  const purposes = computed<Record<SettingsSection, string>>(() => ({
    server: messages.value.accountDescription,
    appearance: messages.value.appearanceDescription,
    editing: messages.value.editingDescription,
    shortcuts: messages.value.shortcutsDescription,
    ai: messages.value.aiDescription,
    agent: messages.value.agentDescription,
    mcp: messages.value.mcpDescription,
    tools: messages.value.chooseToolsDescription,
    skills: messages.value.skillsDescription,
    dictation: messages.value.dictationDescription,
    usage: messages.value.usageDescription,
    storage: messages.value.storageDescription,
    media: messages.value.mediaDescription,
    updates: messages.value.updatesDescription,
    diagnostics: messages.value.diagnosticsDescription
  }))

  /** Tool access is a page inside the agent's or MCP's, whichever's tools it shows. */
  const parent = computed(() => {
    if (settingsSection.value !== 'tools') return undefined
    const value = toolAccessTarget.value === 'ai' ? ('agent' as const) : ('mcp' as const)
    const label = value === 'agent' ? messages.value.navAgent : messages.value.mcp
    return { value, label }
  })
  const title = computed(() =>
    parent.value
      ? messages.value.toolAccess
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
