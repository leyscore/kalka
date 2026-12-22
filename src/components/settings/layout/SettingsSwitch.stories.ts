import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import SettingsGroup from './SettingsGroup.vue'
import SettingsSwitch from './SettingsSwitch.vue'

interface Args {
  label: string
  description?: string
  on: boolean
}

const meta = {
  title: 'App/Settings/Layout/Switch',
  args: {
    label: 'Snap to objects',
    description: 'Align layers to nearby edges and centers.',
    on: true
  },
  render: (args) => ({
    components: { SettingsGroup, SettingsSwitch },
    setup: () => ({ args, on: ref(args.on) }),
    template: `
      <div class="max-w-xl">
        <SettingsGroup>
          <SettingsSwitch v-model="on" :label="args.label" :description="args.description" />
        </SettingsGroup>
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const PressingTheWords: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const control = canvas.getByRole('switch')
    await expect(control).toBeChecked()
    await userEvent.click(canvas.getByText('Snap to objects'))
    await expect(control).not.toBeChecked()
  }
}
export const WithoutDescription: Story = { args: { description: undefined, on: false } }
