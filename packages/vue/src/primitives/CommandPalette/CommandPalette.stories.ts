import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import States from './examples/States.vue'

const meta: Meta = {
  title: 'Vue SDK/Primitives/Command Palette',
  component: States,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'A searchable list of commands, some opening a list of their own, without styles.'
      }
    }
  }
}
export default meta

export const Default: StoryObj = {}

export const Interaction: StoryObj = {
  async play({ canvasElement, step }) {
    const canvas = within(canvasElement)
    const search = canvas.getByRole('searchbox', { name: 'Search commands' })
    const option = (name: string | RegExp) => canvas.queryByRole('option', { name })

    await step('finds a command and runs it', async () => {
      await userEvent.click(search)
      await userEvent.type(search, 'setting')
      await expect(option(/Settings/)).toBeVisible()
      await expect(option('Undo')).not.toBeInTheDocument()
      await userEvent.click(canvas.getByRole('option', { name: /Settings/ }))
      const ran = canvas.getByRole('status', { name: 'Last selection' })
      await expect(ran).toHaveTextContent('Settings')
    })

    await step('opens a list of commands, and Backspace leaves it', async () => {
      await userEvent.clear(search)
      await userEvent.click(canvas.getByRole('option', { name: 'Export selection' }))
      await expect(option('Export selection as PNG')).toBeVisible()
      await userEvent.click(search)
      await userEvent.keyboard('{Backspace}')
      await expect(option('Export selection')).toBeVisible()
    })
  }
}
