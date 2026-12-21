import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, screen } from 'storybook/test'

import type { FollowTarget } from '@/app/presence/types'
import { colors, on, person, room } from '@/components/presence/examples/room'
import type { PresencePersonRow } from '@/components/presence/rows'

import PresenceAvatars from './PresenceAvatars.vue'

interface Args {
  rows: PresencePersonRow[]
  following: FollowTarget | null
  connected: boolean
  inRoom: boolean
  onFollow: (target: FollowTarget | null) => void
  onRename: (agentId: string, name: string) => void
  onLeave: () => void
}

const meta: Meta<Args> = {
  title: 'App/Collaboration/Presence Avatars',
  tags: ['autodocs'],
  component: PresenceAvatars,
  // What the avatars open needs room under them.
  decorators: [on('flex justify-end bg-panel p-3 pb-48')],
  args: {
    rows: room,
    following: null,
    inRoom: true,
    connected: true,
    onFollow: fn(),
    onRename: fn(),
    onLeave: fn()
  }
}
export default meta

export const Room: StoryObj<Args> = {}

export const FollowingSomeone: StoryObj<Args> = {
  args: { following: { kind: 'person', clientId: 2 } }
}

export const YourMenu: StoryObj<Args> = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Dana (you)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Leave room' }))
    await expect(args.onLeave).toHaveBeenCalledOnce()
  }
}

export const ManyPeople: StoryObj<Args> = {
  args: {
    rows: [
      ...room,
      person('Cleo', colors.cleo, { clientId: 4 }),
      person('Eli', colors.ben, { clientId: 5 }),
      person('Fay', colors.ana, { clientId: 6 })
    ]
  }
}

export const Alone: StoryObj<Args> = {
  args: { rows: room.slice(0, 1), connected: false, inRoom: false }
}
