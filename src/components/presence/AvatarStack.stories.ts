import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AvatarStack from './AvatarStack.vue'
import { on, room } from './examples/room'
import type { PresencePersonRow } from './rows'

interface Args {
  people: PresencePersonRow[]
  max: number
  size: 'sm' | 'md'
  label: string
}

const meta: Meta<Args> = {
  title: 'App/Collaboration/Avatar Stack',
  tags: ['autodocs'],
  component: AvatarStack,
  decorators: [on('bg-panel p-4')],
  args: { label: 'In this room: Dana, Ana, Ben', people: room, size: 'sm', max: 3 }
}
export default meta

export const Room: StoryObj<Args> = {}
export const Large: StoryObj<Args> = { args: { size: 'md' } }
export const MoreThanFit: StoryObj<Args> = { args: { max: 2 } }
export const Alone: StoryObj<Args> = {
  args: { label: 'In this room: Dana', people: room.slice(0, 1) }
}
