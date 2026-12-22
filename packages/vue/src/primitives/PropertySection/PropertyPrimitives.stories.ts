import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import States from './examples/States.vue'

const meta: Meta = {
  title: 'Vue SDK/Primitives/Property Primitives',
  component: States,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'What a property panel is made of, without styles: sections, segmented controls, and typed lists of fills, strokes or effects.'
      }
    }
  }
}
export default meta

export const StateMatrix: StoryObj = {
  async play({ canvasElement, step }) {
    const canvas = within(canvasElement)
    const button = (name: string) => canvas.getByRole('button', { name })

    await step('a section stays open when its title is clicked, as in Figma', async () => {
      await userEvent.click(canvas.getByText('Shape', { exact: true }))
      await expect(button('Wide')).toBeVisible()
    })

    await step('one segment is on, by pointer or keyboard', async () => {
      await userEvent.click(button('Wide'))
      await expect(button('Wide')).toHaveAttribute('data-state', 'on')
      await userEvent.keyboard('{ArrowRight}{Enter}')
      await expect(button('Tall')).toHaveAttribute('data-state', 'on')
      await expect(button('Wide')).toHaveAttribute('data-state', 'off')
    })

    await step('segments can also be plain actions', async () => {
      await userEvent.click(button('Turn right'))
      await expect(canvas.getByText('Turned 90°')).toBeVisible()
    })

    await step('a list hides, shows, adds and removes items', async () => {
      const paint = canvas.getByText('Paint 2').closest('[data-slot="item"]')
      await userEvent.click(canvas.getAllByRole('button', { name: 'Hide' })[0])
      await expect(paint).toHaveAttribute('data-hidden')
      await userEvent.click(button('Show'))
      await expect(paint).not.toHaveAttribute('data-hidden')
      await userEvent.click(button('Paint over'))
      await expect(canvas.getByText('Paint 3')).toBeVisible()
      await userEvent.click(canvas.getAllByRole('button', { name: 'Delete' })[0])
      await expect(canvas.queryByText('Paint 3')).toBeNull()
    })

    await step('an empty section offers its first item', async () => {
      await userEvent.click(button('Cast a shadow'))
      await expect(canvas.getByText('Soft')).toBeVisible()
    })
  }
}
