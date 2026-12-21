import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn } from 'storybook/test'

import type { FollowTarget } from '@/app/presence/types'

import { on, room } from './examples/room'
import PresenceList from './PresenceList.vue'
import type { PresencePersonRow } from './rows'

interface Args {
  rows: PresencePersonRow[]
  following: FollowTarget | null
  onFollow: (target: FollowTarget | null) => void
  onRename: (agentId: string, name: string) => void
}

const orbit: FollowTarget = { kind: 'agent', agentId: 'orbit' }

const meta: Meta<Args> = {
  title: 'App/Collaboration/Presence List',
  tags: ['autodocs'],
  component: PresenceList,
  decorators: [on('w-56 bg-panel p-3')],
  args: { onFollow: fn(), onRename: fn(), following: null, rows: room }
}
export default meta

export const Room: StoryObj<Args> = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Follow Orbit' }))
    await expect(args.onFollow).toHaveBeenCalledWith(orbit)
  }
}

export const FollowingAnAgent: StoryObj<Args> = {
  args: { following: orbit },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Stop following Orbit' }))
    await expect(args.onFollow).toHaveBeenCalledWith(null)
  }
}

export const RenamingYourAgent: StoryObj<Args> = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Rename Fern' }))
    const field = canvas.getByRole('textbox', { name: 'Agent name' })
    await userEvent.clear(field)
    await userEvent.type(field, 'Juniper{Enter}')
    await expect(args.onRename).toHaveBeenCalledWith('fern', 'Juniper')
  }
}

export const Alone: StoryObj<Args> = { args: { rows: room.slice(0, 1) } }
