import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { AgentBannerState } from '@/theme/chat/sky'

import ChatCardHeader from './ChatCardHeader.vue'

interface ChatCardHeaderProps {
  name: string
  color: string
  state: AgentBannerState
  status: string
  leaves?: boolean
}

/** The top of a conversation floating over the full-screen canvas. */
const meta = {
  title: 'App/Chat/ChatCardHeader',
  component: ChatCardHeader,
  args: { name: 'Pebble', color: 'rgb(217 119 87)', state: 'working', status: 'Drawing the hero' },
  render: (args) => ({
    components: { ChatCardHeader },
    setup: () => ({ args }),
    template:
      '<div class="w-[340px] rounded-xl border border-border bg-panel"><ChatCardHeader v-bind="args" /></div>'
  })
} satisfies Meta<ChatCardHeaderProps>

export default meta
type Story = StoryObj<ChatCardHeaderProps>

export const Working: Story = {}

/** An agent the person named can leave; the main one stays. */
export const NamedAgentWaiting: Story = {
  args: {
    name: 'Fern',
    color: 'rgb(61 159 107)',
    state: 'waiting',
    status: 'Waiting for you',
    leaves: true
  }
}
