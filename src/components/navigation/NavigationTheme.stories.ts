import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect } from 'storybook/test'

import NavigationStates from './examples/States.vue'

const meta = {
  title: 'App/Editor/Navigation',
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: 'Page list, Layers/Assets segmented tabs, and document TabBar theme states.'
      }
    }
  },
  component: NavigationStates
} satisfies Meta<typeof NavigationStates>

export default meta
type Story = StoryObj<typeof meta>

/** Every state a row or a tab can be in marks itself, which the theme's classes select on. */
const MARKS: [label: string, attribute: string, value?: string][] = [
  ['Active', 'data-active'],
  ['Active tab', 'data-active'],
  ['Dragging', 'data-dragging'],
  ['Drop before', 'data-drop-position', 'before']
]

export const Dark: Story = {
  globals: { theme: 'dark' },
  async play({ canvas }) {
    for (const [label, attribute, value] of MARKS) {
      const element = canvas.getByLabelText(label)
      await (value === undefined
        ? expect(element).toHaveAttribute(attribute)
        : expect(element).toHaveAttribute(attribute, value))
    }
  }
}

export const Light: Story = { globals: { theme: 'light' } }
