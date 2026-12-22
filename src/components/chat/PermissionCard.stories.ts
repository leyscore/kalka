import type { ToolCallUpdate } from '@agentclientprotocol/sdk'
import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import { rejectCurrentPermission, requestPermissionFromUser } from '@/app/ai/acp/permission'

import PermissionCard from './PermissionCard.vue'

let answered: ReturnType<typeof requestPermissionFromUser>

/** Has an agent wait for this tool call, and leaves no question behind for the next story. */
function asking(toolCall: Omit<ToolCallUpdate, 'toolCallId'>) {
  return () => {
    answered = requestPermissionFromUser({
      sessionId: 'story',
      toolCall: { toolCallId: 'story', ...toolCall },
      options: [
        { optionId: 'always', name: 'Always allow npm install', kind: 'allow_always' },
        { optionId: 'once', name: 'Allow', kind: 'allow_once' },
        { optionId: 'no', name: 'Reject', kind: 'reject_once' }
      ]
    })
    return () => rejectCurrentPermission()
  }
}

const meta = {
  title: 'App/Chat/Permission Card',
  component: PermissionCard,
  render: () => ({
    components: { PermissionCard },
    template: '<div class="w-80 bg-canvas py-2"><PermissionCard /></div>'
  })
} satisfies Meta<typeof PermissionCard>

export default meta
type Story = StoryObj<typeof meta>

/** A command, exactly as it would run, and why. The least lasting answer comes first. */
export const Command: Story = {
  beforeEach: asking({
    kind: 'execute',
    title: 'Bash',
    rawInput: { command: 'npm install motion', description: 'Adds the library the photos use.' }
  }),
  play: async ({ canvasElement }) => {
    const [first] = within(canvasElement).getAllByRole('button')
    await userEvent.click(first)
    await expect(await answered).toEqual({ outcome: { outcome: 'selected', optionId: 'once' } })
  }
}

/** A page on the web. */
export const Website: Story = {
  beforeEach: asking({ kind: 'fetch', rawInput: { url: 'https://example.com/pricing' } })
}

/** A tool Kalka knows nothing about shows everything it would run with. */
export const UnknownTool: Story = {
  beforeEach: asking({ kind: 'other', title: 'create_issue', rawInput: { title: 'Fix the menu' } })
}
