import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, screen, userEvent, waitFor } from 'storybook/test'

import { agentAccess, webAccess } from '@/app/ai/chat/preferences'

import ChatOptions from './ChatOptions.vue'

const meta = {
  title: 'App/Chat/Options',
  component: ChatOptions,
  beforeEach: () => {
    const before = { access: agentAccess.value, web: webAccess.value }
    return () => {
      agentAccess.value = before.access
      webAccess.value = before.web
    }
  },
  render: () => ({
    components: { ChatOptions },
    template: '<div class="flex h-96 items-end bg-panel p-4"><ChatOptions versions /></div>'
  })
} satisfies Meta<typeof ChatOptions>

export default meta
type Story = StoryObj<typeof meta>

/** What the agent does without asking: choosing keeps the choice for the next message. */
export const Access: Story = {
  play: async () => {
    await userEvent.click(screen.getByTestId('chat-options-trigger'))
    await userEvent.click(await screen.findByTestId('chat-access-auto'))
    await expect(agentAccess.value).toBe('auto')
  }
}

/** An agent held back shows it in color, on its button. */
export const HeldBack: Story = {
  play: async () => {
    agentAccess.value = 'read'
    webAccess.value = 'off'
    await waitFor(() =>
      expect(screen.getByTestId('chat-options-trigger')).toHaveAttribute('data-restricted', 'true')
    )
  }
}
