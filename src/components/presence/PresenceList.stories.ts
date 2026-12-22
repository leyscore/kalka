import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect } from 'storybook/test'

import type { FollowTarget } from '@/app/presence/types'

import { asked, on, room, whileFollowing } from './examples/room'
import PresenceList from './PresenceList.vue'
import type { PresencePersonRow } from './rows'

interface Args {
  rows: PresencePersonRow[]
}
type Story = StoryObj<Args>

const orbit: FollowTarget = { kind: 'agent', agentId: 'orbit' }

const meta: Meta<Args> = {
  title: 'App/Collaboration/Presence List',
  tags: ['autodocs'],
  component: PresenceList,
  decorators: [on('w-56 bg-panel p-3'), whileFollowing(null)],
  args: { rows: room }
}
export default meta

export const Room: Story = {
  async play({ canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Follow Orbit' }))
    await expect(asked.follow).toHaveBeenCalledWith(orbit)
  }
}

export const FollowingAnAgent: Story = {
  decorators: [whileFollowing(orbit)],
  async play({ canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Stop following Orbit' }))
    await expect(asked.follow).toHaveBeenCalledWith(null)
  }
}

export const RenamingYourAgent: Story = {
  async play({ canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Rename Fern' }))
    const field = canvas.getByRole('textbox', { name: 'Agent name' })
    await userEvent.clear(field)
    await userEvent.type(field, 'Juniper{Enter}')
    await expect(asked.rename).toHaveBeenCalledWith('fern', 'Juniper')
  }
}

export const Alone: Story = { args: { rows: room.slice(0, 1) } }
