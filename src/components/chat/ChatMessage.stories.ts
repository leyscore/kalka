import type { Meta, StoryObj } from '@storybook/vue3-vite'
import type { UIMessage } from 'ai'
import { expect, fn, userEvent } from 'storybook/test'

import ChatMessage from './ChatMessage.vue'
import { call, reply, request, text, thought } from './stories/fixtures'
import { framed } from './stories/frame'

interface Args {
  message: UIMessage
  streaming?: boolean
  canRegenerate?: boolean
  canRetry?: boolean
  reconnect?: boolean
  reconnecting?: boolean
  onRegenerate?: () => void
  onReconnect?: () => void
}

const asked = request('user-message', 'Rename these cells using the selected layer.')
const answer = [text('Done. Names now follow `Cell_R{row}C{col}`, from `Row_1` through `Row_4`.')]
/** A reply stopped in the middle of a call, as the chat settles it. */
const cutShort = [
  thought('Laying out a month grid.'),
  call(
    'render',
    'stopped-call',
    { jsx: '<Frame name="Calendar" />' },
    {
      state: 'output-error',
      errorText: 'The reply ended before this call finished. It did not change the document.'
    }
  )
]
/** Claude Code over ACP, once its sign-in expired. */
const signedOut = reply('sign-in-expired-message', [
  { type: 'step-start' },
  text('Failed to authenticate: OAuth session expired and could not be refreshed')
])
/** Two edits, the second undone by Undo in the editor or the chat's Revert. */
const halfUndone = reply(
  'partly-undone-message',
  [
    call('node_resize', 'resize', { id: '0:1', width: 200, height: 60 }, { output: { id: '0:1' } }),
    call('set_opacity', 'fade', { id: '0:1', value: 0.5 }, { output: { id: '0:1' } }),
    text('Widened the card and faded it.')
  ],
  {
    undo: {
      edits: [
        { tool: 'node_resize', toolCallId: 'resize' },
        { tool: 'set_opacity', toolCallId: 'fade' }
      ],
      undone: ['fade']
    }
  }
)

const meta = {
  title: 'App/Chat/Message',
  parameters: { layout: 'centered' },
  args: { message: asked },
  render: framed(ChatMessage, 'w-96 rounded-xl bg-panel p-4 text-surface')
} satisfies Meta<Args>
export default meta
type Story = StoryObj<Args>

const slot = (root: HTMLElement, name: string) => root.querySelector(`[data-slot="${name}"]`)
const button = (root: HTMLElement, id: string) => root.querySelector(`[data-test-id="${id}"]`)

export const User: Story = {}
export const Assistant: Story = { args: { message: reply('assistant-message', answer) } }
export const Streaming: Story = { args: { ...Assistant.args, streaming: true } }
export const Reasoning: Story = {
  args: {
    message: reply('reasoning-message', [
      thought('Inspecting the selected hierarchy.'),
      text('The hierarchy is consistent.')
    ])
  }
}

/** Nothing of a stopped reply reads as running any more. */
export const Stopped: Story = {
  args: { message: reply('stopped-message', cutShort, { stopped: true }) },
  async play({ canvasElement }) {
    await expect(slot(canvasElement, 'chat-turn-stopped')).toBeVisible()
    const thoughts = slot(canvasElement, 'chat-reasoning-trigger')
    await expect(thoughts).not.toHaveAttribute('data-streaming')
  }
}

/** What a failure left of a reply says so, for as long as the conversation is kept. */
export const CutOff: Story = {
  args: { message: reply('cut-off-message', cutShort, { cutOff: true }), canRegenerate: true },
  async play({ canvasElement }) {
    await expect(slot(canvasElement, 'chat-turn-cut-off')).toBeVisible()
    await expect(slot(canvasElement, 'chat-turn-stopped')).toBeNull()
    await expect(button(canvasElement, 'chat-regenerate')).toBeVisible()
  }
}

/** The time limit is named, in place of a plain Stopped. */
export const StoppedAtTimeLimit: Story = {
  args: {
    message: reply('time-limited-message', cutShort, {
      stopped: true,
      run: { startedAt: 0, finishedAt: 120_400, timeLimit: 2 }
    })
  },
  async play({ canvasElement }) {
    await expect(slot(canvasElement, 'chat-turn-time-limited')).toBeVisible()
    await expect(slot(canvasElement, 'chat-turn-stopped')).toBeNull()
  }
}

export const PartlyUndone: Story = {
  args: { message: halfUndone },
  async play({ canvasElement }) {
    await expect(slot(canvasElement, 'chat-turn-undone')).toBeVisible()
    const marks = canvasElement.querySelectorAll('[data-slot="chat-tool-undone"]')
    await expect(marks).toHaveLength(1)
  }
}

/** A finished reply says how long it ran and the tokens it used. */
export const WithRunCost: Story = {
  args: {
    canRegenerate: true,
    message: reply('cost-message', answer, {
      run: { startedAt: 0, finishedAt: 134_000, tokens: 48_200 }
    })
  },
  async play({ canvasElement }) {
    await expect(slot(canvasElement, 'chat-turn-cost')).toBeVisible()
  }
}

/** Asking again cannot fix an expired sign-in, so the reply offers Reconnect instead. */
export const SignInExpired: Story = {
  args: {
    canRegenerate: true,
    message: signedOut,
    onReconnect: fn(),
    onRegenerate: fn(),
    reconnect: true
  },
  async play({ args, canvasElement }) {
    await expect(button(canvasElement, 'chat-regenerate')).toBeNull()
    const reconnect = button(canvasElement, 'chat-reconnect')
    await expect(reconnect).toBeVisible()
    if (reconnect) await userEvent.click(reconnect)
    await expect(args.onReconnect).toHaveBeenCalledOnce()
    await expect(args.onRegenerate).not.toHaveBeenCalled()
  }
}

/** The same before any reply: the request is what offers it. */
export const RequestSignInExpired: Story = {
  args: { canRetry: true, onReconnect: fn(), reconnect: true },
  async play({ args, canvasElement }) {
    await expect(button(canvasElement, 'chat-retry')).toBeNull()
    const reconnect = button(canvasElement, 'chat-reconnect')
    if (reconnect) await userEvent.click(reconnect)
    await expect(args.onReconnect).toHaveBeenCalledOnce()
  }
}

export const Reconnecting: Story = {
  args: { canRegenerate: true, message: signedOut, reconnect: true, reconnecting: true },
  async play({ canvasElement }) {
    await expect(button(canvasElement, 'chat-reconnect')).toBeDisabled()
  }
}
