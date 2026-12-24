import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { TabsRoot } from 'reka-ui'
import IconCloud from '~icons/hugeicons/cloud'
import IconPlug from '~icons/hugeicons/plug'
import IconSettings from '~icons/hugeicons/settings-01'
import IconSparkles from '~icons/hugeicons/sparkles'

import SettingsSidebar from './SettingsSidebar.vue'
import type { SettingsSidebarGroup } from './sidebar'

const groups: SettingsSidebarGroup[] = [
  {
    id: 'general',
    label: 'General',
    sections: [{ value: 'appearance', label: 'Appearance', icon: IconSettings }]
  },
  {
    id: 'files',
    label: 'Files',
    sections: [{ value: 'storage', label: 'Shared storage', icon: IconCloud }]
  },
  {
    id: 'ai',
    label: 'AI',
    sections: [
      { value: 'ai', label: 'Models', icon: IconSparkles },
      { value: 'mcp', label: 'MCP', icon: IconPlug }
    ]
  }
]

type Args = { canLeave: boolean; section: string; collapsed: boolean }

/**
 * The sidebar of Settings: the way back, the person, then the sections, which are the tabs of the
 * page beside it. While a section holds an editor of its own, the way back waits.
 */
const meta = {
  title: 'App/Settings/Sidebar',
  args: { canLeave: true, section: 'ai', collapsed: false },
  render: (args) => ({
    components: { SettingsSidebar, TabsRoot },
    setup: () => ({
      args,
      groups,
      profile: { name: 'Baurice Ley', detail: 'On this computer', initials: 'BL' }
    }),
    template: `
      <TabsRoot :model-value="args.section" orientation="vertical" class="flex h-[560px] w-[252px] data-[folded=true]:w-[60px]" :data-folded="args.collapsed">
        <SettingsSidebar
          :groups="groups"
          :profile="profile"
          label="Settings"
          back-label="Back"
          :can-leave="args.canLeave"
          :collapsed="args.collapsed"
        />
      </TabsRoot>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** A model being edited: its own Back leads out of the editor first. */
export const Editing: Story = { args: { canLeave: false } }

/** Folded: icons only, the sections keep their names for assistive technology. */
export const Folded: Story = { args: { collapsed: true } }
