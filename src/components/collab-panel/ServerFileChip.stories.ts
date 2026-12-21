import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect } from 'storybook/test'

import { on } from '@/components/presence/examples/room'

import ServerFileChip from './ServerFileChip.vue'

interface Args {
  serverName: string
  viewOnly: boolean
}

const meta: Meta<Args> = {
  title: 'App/Collaboration/Server File Chip',
  tags: ['autodocs'],
  component: ServerFileChip,
  decorators: [on('flex p-4')],
  args: { serverName: 'Acme Design', viewOnly: false }
}
export default meta

export const SavedOnServer: StoryObj<Args> = {
  async play({ canvas }) {
    await expect(canvas.getByRole('status')).toHaveTextContent('Acme Design')
  }
}

export const ViewOnly: StoryObj<Args> = {
  args: { viewOnly: true },
  async play({ canvas }) {
    await expect(canvas.getByRole('status')).toHaveAttribute('data-view-only', 'true')
  }
}

export const LongServerName: StoryObj<Args> = {
  args: { serverName: 'Acme Design Studio, Paris and Lyon offices' }
}
