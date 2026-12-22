import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import SlotSettings from './examples/Settings.vue'
import SlotStates from './examples/States.vue'

const meta: Meta = {
  title: 'App/Editor/Properties/Slot Property',
  component: SlotStates,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Slots of a selected instance, from untouched to breaking every limit, and the settings of a slot on its main component.'
      }
    }
  }
}

export default meta

/** Queries limited to the slot called `name` in the demo. */
function inSlot(demo: HTMLElement, name: string) {
  const group = within(demo)
    .getAllByText(name)
    .map((label) => label.closest<HTMLElement>('[data-panel-field-group]'))
    .find((element) => element !== null)
  if (!group) throw new Error(`The demo has no ${name} slot`)
  return within(group)
}

export const Rows: StoryObj = {}

export const LimitsPopover: StoryObj = {
  async play({ canvasElement }) {
    await userEvent.click(inSlot(canvasElement, 'Items').getByText('3 limits'))
    const card = within(await screen.findByRole('dialog', { name: '3 limits' }))
    await waitFor(() => expect(card.getByRole('heading', { name: 'Slot limits' })).toBeVisible())
    await expect(await card.findByText('Takes 3 layers or fewer')).toBeVisible()
    await expect(card.getByText('1 layer is outside the preferred ones')).toBeVisible()
  }
}

export const AddInstances: StoryObj = {
  async play({ canvasElement }) {
    await userEvent.click(
      inSlot(canvasElement, 'Body').getByRole('button', { name: 'Add instances' })
    )
    await expect(await screen.findByText('Preferred')).toBeVisible()
    await expect(screen.getByText('Avatar')).toBeVisible()
  }
}

export const AddPreferredOnly: StoryObj = {
  async play({ canvasElement }) {
    await userEvent.click(
      inSlot(canvasElement, 'Items').getByRole('button', { name: 'Add instances' })
    )
    await expect(await screen.findByText('List item')).toBeVisible()
    await expect(screen.queryByText('Avatar')).not.toBeInTheDocument()
  }
}

export const Settings: StoryObj = {
  render: () => SlotSettings,
  async play({ canvasElement }) {
    const demo = within(canvasElement)
    await userEvent.click(demo.getByRole('button', { name: 'Slot settings' }))
    const most = await screen.findByLabelText('Maximum layers')
    await userEvent.clear(most)
    await userEvent.type(most, '5{Tab}')
    await expect(await demo.findByText('limits: 1..5')).toBeVisible()

    await userEvent.click(screen.getByRole('button', { name: 'Add preferred instances' }))
    await userEvent.click(await screen.findByRole('option', { name: /Divider/ }))
    await expect(await demo.findByText('prefer divider')).toBeVisible()
  }
}
