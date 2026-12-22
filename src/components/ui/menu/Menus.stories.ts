import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ContextMenuItem, DropdownMenuItem } from 'reka-ui'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'

import AppButton from '@/components/ui/button/AppButton.vue'
import { stage } from '@/components/ui/story'

import ButtonMenu from './ButtonMenu.vue'
import PointerMenu from './PointerMenu.vue'

interface MenuArgs {
  onRename: () => void
}

const meta = {
  title: 'Design System/Menus/Menus',
  args: { onRename: fn() }
} satisfies Meta<MenuArgs>

export default meta
type Story = StoryObj<MenuArgs>

const inBody = () => within(document.body)

/** Under a button, lined up with its end. */
export const UnderAButton: Story = {
  render: stage<MenuArgs>(
    { AppButton, ButtonMenu, DropdownMenuItem },
    `<ButtonMenu :ui="{ content: 'min-w-40' }">
      <template #trigger><AppButton variant="soft">Collection</AppButton></template>
      <template #default="{ classes }">
        <DropdownMenuItem :class="classes.item" @select="args.onRename">Rename</DropdownMenuItem>
        <DropdownMenuItem :class="classes.item" disabled>Delete</DropdownMenuItem>
      </template>
    </ButtonMenu>`
  ),
  play: async ({ args, canvas }) => {
    const button = canvas.getByRole('button', { name: 'Collection' })
    await userEvent.click(button)
    await userEvent.click(await inBody().findByRole('menuitem', { name: 'Rename' }))
    await expect(args.onRename).toHaveBeenCalledOnce()
    await waitFor(() => expect(button).toHaveFocus())
  }
}

/** Where a right click lands on the area. */
export const AtThePointer: Story = {
  render: stage<MenuArgs>(
    { ContextMenuItem, PointerMenu },
    `<PointerMenu :ui="{ content: 'min-w-40' }">
      <template #area>
        <div class="grid h-32 w-64 place-items-center rounded-lg border border-border text-xs text-muted">
          Right-click here
        </div>
      </template>
      <template #default="{ classes }">
        <ContextMenuItem :class="classes.item" @select="args.onRename">Rename</ContextMenuItem>
      </template>
    </PointerMenu>`
  ),
  play: async ({ args, canvas }) => {
    await userEvent.pointer({ keys: '[MouseRight]', target: canvas.getByText('Right-click here') })
    await userEvent.click(await inBody().findByRole('menuitem', { name: 'Rename' }))
    await expect(args.onRename).toHaveBeenCalledOnce()
  }
}
