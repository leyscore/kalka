import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { ToolChange } from '@/app/ai/tools/changes/types'

import { png } from '../stories/fixtures'
import { framed } from '../stories/frame'
import ToolChangeView from './ToolChangeView.vue'

/** A card moved right and recolored, as pictured before, after, and where the two differ. */
const PICTURES = {
  before: png(
    'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAYAAAACRf2iAAAAgklEQVR42u3bsQkAIAxE0ewquH8KCysdQUgThFf8Be7VF7n2UV9hBAAABACAAAAQAAACAODVmPltAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8BFz0hMAAAIAQAAACAAAVburId+HNheO5AAAAABJRU5ErkJggg=='
  ),
  after: png(
    'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAYAAAACRf2iAAAAgUlEQVR42u3bMREAIAwEwUjAMrIii4KCCmRkwmxxBn7rj7XPVV1hBAAABACAAAAQAAACAKC6kbNtAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkJMeAAEAIAAABACAAPzbA4wnD7kKs8uLAAAAAElFTkSuQmCC'
  ),
  highlight: png(
    'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAYAAAACRf2iAAAAaElEQVR42u3RAQkAAAjAMDvZyf4NtIABRHZ4gkVIkiRJkiTdrrPa+wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAkSZIk6W8DhJ0lO3L6NnEAAAAASUVORK5CYII='
  )
}
const card = (x: number, color: string) =>
  `<Frame name="Card" x={${x}} w={48} h={36} bg="${color}">\n  <Text>Starter</Text>\n</Frame>`

const structure: ToolChange = {
  jsx: { before: card(12, '#6366F1'), after: card(36, '#10B981') },
  nodeIds: ['12:4'],
  pageId: '0:1',
  toolCallId: 'move-card'
}

const meta = {
  title: 'App/Chat/Tool Change',
  args: { change: structure },
  render: framed(ToolChangeView, 'w-80')
} satisfies Meta<{ change: ToolChange }>
export default meta
type Story = StoryObj<typeof meta>

export const Visual: Story = {
  args: {
    change: { ...structure, images: { ...PICTURES, changedRatio: 0.42, height: 56, width: 96 } }
  }
}
export const StructureOnly: Story = {}
