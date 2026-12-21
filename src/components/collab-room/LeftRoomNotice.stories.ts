import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn } from 'storybook/test'

import { on } from '@/components/presence/examples/room'

import LeftRoomNotice from './LeftRoomNotice.vue'

interface Args {
  onDismiss: () => void
}

const meta: Meta<Args> = {
  title: 'App/Collaboration/Left Room Notice',
  tags: ['autodocs'],
  component: LeftRoomNotice,
  decorators: [on('relative h-40 bg-canvas')],
  args: { onDismiss: fn() }
}
export default meta

export const Default: StoryObj<Args> = {}

export const Dismiss: StoryObj<Args> = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Dismiss' }))
    await expect(args.onDismiss).toHaveBeenCalledOnce()
  }
}
