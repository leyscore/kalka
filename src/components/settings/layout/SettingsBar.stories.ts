import type { Meta, StoryObj } from '@storybook/vue3-vite'

import SettingsBar from './SettingsBar.vue'

interface Args {
  heading: string
  collapsed: boolean
  canGoBack: boolean
  canGoForward: boolean
  parent?: { value: string; label: string }
}

/**
 * The bar over Settings: fold the sidebar, go between the pages opened, and the path to the one
 * shown.
 */
const meta = {
  title: 'App/Settings/Bar',
  args: { heading: 'Appearance', collapsed: false, canGoBack: false, canGoForward: false },
  render: (args) => ({
    components: { SettingsBar },
    setup: () => ({ args }),
    template:
      '<div class="flex h-11 items-center bg-canvas px-3"><SettingsBar v-bind="args" /></div>'
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<Args>

/** Just opened: nowhere to go back to yet. */
export const Opened: Story = {}

/** A page inside another one, whose name leads back to it. */
export const Nested: Story = {
  args: {
    heading: 'Tool access',
    parent: { value: 'agent', label: 'Agent' },
    canGoBack: true,
    canGoForward: true
  }
}
