import type { Meta, StoryObj } from '@storybook/vue3-vite'

import SettingsLink from './SettingsLink.vue'

interface Args {
  words: string
  href: string
}

/** Leads out of Kalka: to a guide, or to where a service hands out its keys. */
const meta = {
  title: 'App/Settings/Layout/Link',
  args: { words: 'Get API key', href: 'https://www.pexels.com/api/' },
  render: (args) => ({
    components: { SettingsLink },
    setup: () => ({ args }),
    template: '<SettingsLink :href="args.href">{{ args.words }}</SettingsLink>'
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const APIKey: Story = {}
export const Documentation: Story = {
  args: {
    words: 'WebMCP setup guide',
    href: 'https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md#webmcp'
  }
}
