import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, within } from 'storybook/test'

import ChatLibrariesOffer from './ChatLibrariesOffer.vue'
import { framed } from './stories/frame'

interface Args {
  onChoose: () => void
  onDismiss: () => void
}

const meta = {
  title: 'App/Chat/Libraries Offer',
  tags: ['autodocs'],
  args: { onChoose: fn(), onDismiss: fn() },
  render: framed(ChatLibrariesOffer, 'w-72 bg-panel')
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const Offer: Story = {
  async play({ args, canvasElement }) {
    const line = within(canvasElement)
    await userEvent.click(line.getByRole('button', { name: 'Connect a reference library' }))
    await expect(args.onChoose).toHaveBeenCalledOnce()
    await userEvent.click(line.getByRole('button', { name: 'Close' }))
    await expect(args.onDismiss).toHaveBeenCalledOnce()
  }
}
