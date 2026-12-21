import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

import AppConfirmationDialog from './AppConfirmationDialog.vue'
import AppDialog from './AppDialog.vue'
import AppDialogBody from './AppDialogBody.vue'
import AppDialogFooter from './AppDialogFooter.vue'
import AppDialogHeader from './AppDialogHeader.vue'
import AppDialogRoot from './AppDialogRoot.vue'

const meta = {
  title: 'Design System/Overlays/Dialog',
  component: AppDialogRoot,
  tags: ['autodocs']
} satisfies Meta<typeof AppDialogRoot>

export default meta
type Story = StoryObj<typeof meta>

/** The page, where a dialog lands through its portal. */
const page = () => within(document.body)

/** A dialog assembled from its parts: root, header, body and footer. */
export const Standard: Story = {
  render: () => ({
    components: { AppButton, AppDialogRoot, AppDialogHeader, AppDialogBody, AppDialogFooter },
    setup: () => ({ open: ref(false) }),
    template: `
      <AppButton @click="open = true">Rename page</AppButton>
      <AppDialogRoot v-model:open="open" size="sm">
        <AppDialogHeader heading="Rename page" description="Links to this page keep working." close-label="Close" />
        <AppDialogBody><p class="text-xs text-surface">The new name shows in the pages list and in exports.</p></AppDialogBody>
        <AppDialogFooter><AppButton color="primary" variant="solid" @click="open = false">Done</AppButton></AppDialogFooter>
      </AppDialogRoot>
    `
  }),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Rename page' }))
    await expect(page().getByRole('dialog')).toBeVisible()
    await userEvent.click(page().getByRole('button', { name: 'Done' }))
    await expect(page().queryByRole('dialog')).not.toBeInTheDocument()
  }
}

/** Asking before a step that cannot be undone; cancelling leaves everything as it was. */
export const Confirmation: Story = {
  render: () => ({
    components: { AppButton, AppConfirmationDialog },
    setup: () => ({ open: ref(false) }),
    template: `
      <AppButton color="error" @click="open = true">Delete page</AppButton>
      <AppConfirmationDialog
        v-model:open="open"
        heading="Delete this page?"
        description="Its frames and comments are deleted with it."
        cancel-label="Cancel"
        confirm-label="Delete"
        tone="danger"
      />
    `
  }),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete page' }))
    await expect(page().getByRole('alertdialog')).toBeVisible()
    await userEvent.click(page().getByRole('button', { name: 'Cancel' }))
    await expect(page().queryByRole('alertdialog')).not.toBeInTheDocument()
  }
}

/** `AppDialog` builds the same frame from props and slots. */
export const SemanticWrapper: Story = {
  render: () => ({
    components: { AppButton, AppDialog },
    setup: () => ({ open: ref(false) }),
    template: `
      <AppButton @click="open = true">Share prototype</AppButton>
      <AppDialog v-model:open="open" heading="Share prototype" description="Anyone with the link can view it." close-label="Close">
        <p class="text-xs text-surface">The link opens the first frame of the flow.</p>
        <template #footer><AppButton color="primary" variant="solid" @click="open = false">Copy link</AppButton></template>
      </AppDialog>
    `
  })
}
