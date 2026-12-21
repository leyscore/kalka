import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, within } from 'storybook/test'

import ChatRunLocation from './ChatRunLocation.vue'
import { framed } from './stories/frame'

interface Args {
  agent: string
  page: string
  onOpen: () => void
}

const meta = {
  title: 'App/Chat/Run Location',
  tags: ['autodocs'],
  args: { agent: 'Fern', onOpen: fn(), page: 'Checkout' },
  render: framed(ChatRunLocation, 'w-72 bg-panel')
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

export const OnAnotherPage: Story = {
  async play({ args, canvasElement }) {
    const line = within(within(canvasElement).getByRole('status'))
    await expect(line.getByText('Fern is working on “Checkout”')).toBeVisible()
    await userEvent.click(line.getByRole('button', { name: 'Go to page' }))
    await expect(args.onOpen).toHaveBeenCalledOnce()
  }
}
export const LongPageName: Story = {
  args: { page: 'Onboarding flow — empty states, errors, and the long tail of edge cases' }
}
