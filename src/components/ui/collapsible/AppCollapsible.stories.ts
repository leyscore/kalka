import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

import AppCollapsible from './AppCollapsible.vue'

interface CollapsibleArgs {
  label: string
}

function showcase(startOpen: boolean, body: string, actions = '') {
  return (args: CollapsibleArgs) => ({
    components: { AppCollapsible, AppButton },
    setup: () => ({ args, open: ref(startOpen) }),
    template: `
      <div class="max-w-md bg-panel p-4 text-surface">
        <AppCollapsible v-model:open="open" :label="args.label">
          ${actions}<p class="pb-3 text-xs text-muted">${body}</p>
        </AppCollapsible>
      </div>`
  })
}

const meta = {
  title: 'Design System/Layout/Collapsible',
  args: { label: 'Advanced settings' },
  render: showcase(false, 'Content inside the animated height wrapper.')
} satisfies Meta<CollapsibleArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Collapsed: Story = {}

export const OpenByDefault: Story = {
  render: showcase(true, 'Visible on first render.')
}

export const WithActions: Story = {
  render: showcase(
    false,
    'Row action stays next to the trigger.',
    '<template #actions><AppButton size="xs" variant="outline">Action</AppButton></template>'
  )
}

export const Toggles: Story = {
  play: async ({ canvasElement }) => {
    const story = within(canvasElement)
    const header = story.getByRole('button', { name: 'Advanced settings' })
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(header)
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    await expect(story.getByText('Content inside the animated height wrapper.')).toBeVisible()
  }
}
