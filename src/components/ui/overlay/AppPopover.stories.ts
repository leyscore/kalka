import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { PopoverTrigger } from 'reka-ui'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import AppButton from '@/components/ui/button/AppButton.vue'
import { stage } from '@/components/ui/story'

import AppPopover from './AppPopover.vue'
import { usePopoverUI } from './popover'

const meta = {
  title: 'Design System/Overlays/Popover',
  component: AppPopover,
  parameters: { layout: 'centered' }
} satisfies Meta<typeof AppPopover>

export default meta
type Story = StoryObj

const surface = () => ({ surface: usePopoverUI({ content: 'w-56 p-3 text-xs' }).content })
/** A popover takes the name of the button that opens it. */
const panel = (name: string) => within(document.body).findByRole('dialog', { name })

/** Beside its button; Escape closes it and gives the focus back. */
export const FromAButton: Story = {
  render: stage(
    { AppButton, AppPopover },
    `<AppPopover :surface="surface">
      <template #trigger><AppButton variant="soft">Change</AppButton></template>
      Shown to the others in the room.
    </AppPopover>`,
    surface
  ),
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Change' })
    await userEvent.click(button)
    await panel('Change')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(button).toHaveFocus())
  }
}

/** Beside a whole row, which holds the button that opens it. */
export const BesideARow: Story = {
  render: stage(
    { AppButton, AppPopover, PopoverTrigger },
    `<AppPopover :surface="surface" side="left" align="start">
      <template #anchor>
        <div class="flex w-64 items-center justify-between rounded-lg border border-border p-2 text-xs">
          Brand color
          <PopoverTrigger as-child><AppButton>Edit</AppButton></PopoverTrigger>
        </div>
      </template>
      Stands clear of the row, not of the button.
    </AppPopover>`,
    surface
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Edit' }))
    await expect(await panel('Edit')).toHaveAttribute('data-side', 'left')
  }
}
