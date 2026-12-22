import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, within } from 'storybook/test'

import States from './examples/States.vue'
import VirtualizedTree from './examples/Virtualized.vue'

interface StatesArgs {
  adjacent?: boolean
}

const description =
  'The rows of the layers panel: selected with and without the focus, hidden, locked, dragged, taking a drop, marked with design issues, and renamed.'

export default {
  title: 'App/Editor/Layer Tree',
  component: States,
  tags: ['autodocs'],
  parameters: { docs: { description: { component: description } } }
} satisfies Meta<StatesArgs>

type Story = StoryObj<StatesArgs>

export const Virtualized: Story = {
  render: () => ({ components: { VirtualizedTree }, template: '<VirtualizedTree />' })
}

export const AdjacentRows: Story = { args: { adjacent: true } }

export const StateMatrix: Story = {
  play: async ({ canvasElement }) => {
    const states = within(canvasElement)
    /** A row tells its state in an attribute; its arrow is named after its layer. */
    const expectState = (name: string, attribute: string, value = 'true') =>
      expect(states.getByRole('button', { name }).closest('[data-slot="row"]')).toHaveAttribute(
        attribute,
        value
      )
    await expectState('Selected focused', 'data-focused')
    await expectState('Selected unfocused', 'data-selected')
    await expectState('Hidden', 'data-hidden')
    await expectState('Dragging', 'data-dragging')
    await expectState('Child drop', 'data-drop-position', 'child')
  }
}
