import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { ReasoningDisplay } from '@/app/settings/preferences/store'

import ReasoningBlock from './ReasoningBlock.vue'
import { framed } from './stories/frame'

interface Args {
  display: ReasoningDisplay
  streaming: boolean
  text: string
}

const THOUGHTS = [
  'I’ll inspect the selected frame, compare its spacing, and arrange the summary cards.',
  'The layout should keep a consistent **24 px gap**.'
].join('\n\n')

const meta = {
  title: 'App/Chat/Reasoning',
  args: { display: 'collapsed', streaming: false, text: THOUGHTS },
  render: framed(ReasoningBlock, 'w-80')
} satisfies Meta<Args>
export default meta
type Story = StoryObj<typeof meta>

export const Collapsed: Story = {}
export const Expanded: Story = { args: { display: 'expanded' } }
export const WhileThinking: Story = { args: { display: 'while-thinking', streaming: true } }
