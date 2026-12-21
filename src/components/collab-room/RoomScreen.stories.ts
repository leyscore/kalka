import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, screen } from 'storybook/test'

import type { PendingRoomStatus } from '@/app/collab/room/status'
import { on } from '@/components/presence/examples/room'

import RoomScreen from './RoomScreen.vue'

interface Args {
  status: PendingRoomStatus
  name: string
  sender?: string
  othersWaiting?: string[]
  serverName?: string
  desktopLink?: string
  downloadURL?: string
  copied?: boolean
  onCopyLink: () => void
  onRename: (name: string) => void
  onSignIn: () => void
  onLeave: () => void
}

const meta: Meta<Args> = {
  title: 'App/Collaboration/Room Screen',
  tags: ['autodocs'],
  component: RoomScreen,
  decorators: [on('relative h-[480px] bg-canvas')],
  args: {
    status: 'waiting',
    name: 'Teal Fox',
    onCopyLink: fn(),
    onRename: fn(),
    onSignIn: fn(),
    onLeave: fn()
  }
}
export default meta

const serverName = 'Acme Design'

export const Connecting: StoryObj<Args> = { args: { status: 'connecting' } }
export const LookingForPeople: StoryObj<Args> = { args: { status: 'looking' } }
export const ReceivingTheFile: StoryObj<Args> = { args: { status: 'receiving', sender: 'Ana' } }
export const Unreachable: StoryObj<Args> = { args: { status: 'unreachable' } }

export const OpeningFromServer: StoryObj<Args> = { args: { serverName, status: 'connecting' } }
export const ServerFileEmpty: StoryObj<Args> = { args: { serverName, status: 'empty' } }
export const SignInToOpenUnknownServer: StoryObj<Args> = { args: { status: 'signed-out' } }

export const ServerFileMissing: StoryObj<Args> = {
  args: { serverName, status: 'missing' },
  async play({ args, canvas, userEvent }) {
    // Closing the file is all there is to do.
    await userEvent.click(canvas.getByRole('button'))
    await expect(args.onLeave).toHaveBeenCalledOnce()
  }
}

export const SignInToOpen: StoryObj<Args> = {
  args: { serverName, status: 'signed-out' },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Sign in' }))
    await expect(args.onSignIn).toHaveBeenCalledOnce()
  }
}

export const Waiting: StoryObj<Args> = {}
export const WaitingWithOthers: StoryObj<Args> = { args: { othersWaiting: ['Ben', 'Teal Fox'] } }
export const LinkCopied: StoryObj<Args> = { args: { copied: true } }

export const WaitingInDesktopBrowser: StoryObj<Args> = {
  args: {
    desktopLink: 'kalka://join?room=abcdefghijklmnopqrstuvwxyz012345',
    downloadURL: 'https://github.com/leyscore/kalka/releases/latest'
  }
}

export const Actions: StoryObj<Args> = {
  async play({ args, canvas, userEvent }) {
    for (const [name, handler] of [
      ['Copy link', args.onCopyLink],
      ['Leave', args.onLeave]
    ] as const) {
      await userEvent.click(canvas.getByRole('button', { name }))
      await expect(handler).toHaveBeenCalledOnce()
    }
  }
}

export const Rename: StoryObj<Args> = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Change' }))
    const field = await screen.findByLabelText('Your name')
    await userEvent.clear(field)
    await userEvent.type(field, 'Dana{Enter}')
    await expect(args.onRename).toHaveBeenCalledWith('Dana')
  }
}
