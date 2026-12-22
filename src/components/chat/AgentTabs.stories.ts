import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { AgentTab } from '@/components/chat/panel/useAgentTeam'

import AgentTabs from './AgentTabs.vue'

interface AgentTabsProps {
  tabs: readonly AgentTab[]
  selected: string | null
}

/** A document's agents, one under the other, over the conversation of the one chosen. */
const meta = {
  title: 'App/Chat/AgentTabs',
  component: AgentTabs,
  args: {
    selected: 'Fern',
    tabs: [
      {
        name: null,
        label: 'Pebble',
        color: 'rgb(217 119 87)',
        state: 'working',
        note: 'Drawing the hero'
      },
      {
        name: 'Fern',
        label: 'Fern',
        color: 'rgb(61 159 107)',
        state: 'waiting',
        note: 'Pricing page, 1 offer of 3'
      },
      { name: 'Orbit', label: 'Orbit', color: 'rgb(140 92 217)', state: 'review', note: '' }
    ]
  },
  render: (args) => ({
    components: { AgentTabs },
    setup: () => ({ args }),
    template:
      '<div class="w-[280px] rounded-xl border border-border bg-panel"><AgentTabs v-bind="args" /></div>'
  })
} satisfies Meta<AgentTabsProps>

export default meta
type Story = StoryObj<AgentTabsProps>

export const Team: Story = {}
