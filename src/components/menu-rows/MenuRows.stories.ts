import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, screen, userEvent } from 'storybook/test'

import AppButton from '@/components/ui/button/AppButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { stage } from '@/components/ui/story'

import MenuRows from './MenuRows.vue'

interface RowsArgs {
  onRename: () => void
}

const meta = {
  title: 'App/Menus/Menu Rows',
  args: { onRename: fn() }
} satisfies Meta<RowsArgs>

export default meta

/** Rows described as data: groups, a submenu, a shortcut, and a row that deletes. */
export const FromData: StoryObj<RowsArgs> = {
  render: stage<RowsArgs>(
    { AppButton, ButtonMenu, MenuRows },
    `<ButtonMenu :ui="{ content: 'min-w-44' }">
      <template #trigger><AppButton variant="soft">Layer</AppButton></template>
      <MenuRows :groups="[
        { heading: 'Selection', actions: [
          { id: 'story-rename', label: 'Rename', shortcut: '⌘R', run: args.onRename },
          { id: 'story-move', label: 'Move to', sub: [{ actions: [{ id: 'story-top', label: 'The top' }] }] }
        ] },
        { actions: [] },
        { actions: [{ id: 'story-delete', label: 'Delete', danger: true }] }
      ]" />
    </ButtonMenu>`
  ),
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Layer' }))
    // A group without rows draws no line of its own.
    await expect(await screen.findAllByRole('separator')).toHaveLength(1)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to' }))
    await screen.findByRole('menuitem', { name: 'The top' })
    await userEvent.click(screen.getByRole('menuitem', { name: /Rename/ }))
    await expect(args.onRename).toHaveBeenCalledOnce()
  }
}
