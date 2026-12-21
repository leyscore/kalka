import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import Picker from './examples/Picker.vue'

const meta = {
  title: 'Design System/Selection/Picker',
  component: Picker,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'A searchable list in groups that opens beside the properties panel. Comfortable rows show a thumbnail and a description, compact rows suit bare names such as variables, and the grid shows thumbnails alone with the highlighted one named in the footer.'
      }
    }
  }
} satisfies Meta<typeof Picker>

export default meta
type Story = StoryObj<typeof meta>

/**
 * Opens one of the example's pickers by its trigger and waits for the search field to take focus.
 * Returns the story and the whole page, where the popover lands.
 */
async function open(canvasElement: HTMLElement, trigger: string, search: string) {
  const story = within(canvasElement)
  const page = within(canvasElement.ownerDocument.body)
  await userEvent.click(story.getByRole('button', { name: trigger }))
  const field = await page.findByPlaceholderText(search)
  await waitFor(() => expect(field).toHaveFocus())
  return { story, page }
}

const chosen = (story: ReturnType<typeof within>) => story.getByText(/^Chosen:/)

export const Default: Story = {}

/** Groups come in the order of their first item; the description says where an item comes from. */
export const Components: Story = {
  play: async ({ canvasElement }) => {
    const { page } = await open(canvasElement, 'Add instances', 'Search components')
    await expect(page.getAllByText('Marketing kit')).toHaveLength(2)
  }
}

export const KeyboardSearch: Story = {
  play: async ({ canvasElement }) => {
    const { story, page } = await open(canvasElement, 'Add instances', 'Search components')
    await userEvent.keyboard('butt')
    await expect(page.queryByText('Badge')).toBeNull()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await waitFor(() => expect(chosen(story)).toHaveTextContent('Chosen: button'))
  }
}

export const CompactWithFooter: Story = {
  play: async ({ canvasElement }) => {
    const { page } = await open(canvasElement, 'Apply variable', 'Search variables')
    await expect(page.getByRole('button', { name: /Create number variable/ })).toBeVisible()
  }
}

/** Opening highlights the first variable for the keys, but only a key press previews one. */
export const PreviewOnlyWhenChosen: Story = {
  play: async ({ canvasElement }) => {
    const { story } = await open(canvasElement, 'Apply variable', 'Search variables')
    const previewing = story.getByText(/^Previewing:/)
    await expect(previewing).toHaveTextContent('Previewing: none')
    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() => expect(previewing).toHaveTextContent('Previewing: spacing/8'))
  }
}

/** In the grid, down moves a whole row of eight: from the first shape to the ninth, a star. */
export const Grid: Story = {
  play: async ({ canvasElement }) => {
    const { story } = await open(canvasElement, 'Insert shape', 'Search shapes')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await waitFor(() => expect(chosen(story)).toHaveTextContent('Chosen: star'))
  }
}
