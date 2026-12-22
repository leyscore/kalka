import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, screen, userEvent } from 'storybook/test'

import { agentAccess, webAccess } from '@/app/ai/chat/preferences'

import ChatRights from './ChatRights.vue'

const meta = {
  title: 'App/Chat/Rights',
  component: ChatRights,
  beforeEach: () => {
    const before = { access: agentAccess.value, web: webAccess.value }
    return () => {
      agentAccess.value = before.access
      webAccess.value = before.web
    }
  },
  render: () => ({
    components: { ChatRights },
    template: '<div class="flex h-96 items-end bg-panel p-4"><ChatRights /></div>'
  })
} satisfies Meta<typeof ChatRights>

export default meta
type Story = StoryObj<typeof meta>

/** What the agent does without asking: choosing keeps the choice for the next message. */
export const Access: Story = {
  play: async () => {
    await userEvent.click(screen.getByTestId('chat-access-trigger'))
    await userEvent.click(await screen.findByTestId('chat-access-auto'))
    await expect(agentAccess.value).toBe('auto')
  }
}

/** An agent held back shows it in color, on both icons. */
export const HeldBack: Story = {
  play: async () => {
    agentAccess.value = 'read'
    webAccess.value = 'off'
    await expect(screen.getByTestId('chat-access-trigger')).toHaveAttribute(
      'data-restricted',
      'true'
    )
  }
}
