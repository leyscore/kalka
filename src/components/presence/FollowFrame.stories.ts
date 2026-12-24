import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn } from 'storybook/test'

import type { Followed } from '@/app/presence/following'

import { colors, on } from './examples/room'
import FollowFrame from './FollowFrame.vue'

interface Args {
  followed: Followed
  onStop: () => void
}

const meta: Meta<Args> = {
  title: 'App/Collaboration/Follow Frame',
  component: FollowFrame,
  decorators: [on('relative h-64 w-[480px] bg-canvas')],
  args: { onStop: fn() }
}
export default meta

const byChoice = { color: colors.ana, auto: false }

export const FollowingAPerson: StoryObj<Args> = {
  args: { followed: { ...byChoice, kind: 'person', id: 'person:1', name: 'Ana' } },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole('status')).toHaveTextContent('Following Ana')
    await userEvent.click(canvas.getByRole('button', { name: 'Stop following' }))
    await expect(args.onStop).toHaveBeenCalledOnce()
  }
}

export const FollowingTheirAgent: StoryObj<Args> = {
  args: { followed: { ...byChoice, kind: 'agent', id: 'agent:orbit', name: 'Orbit', owner: 'Ana' } }
}
