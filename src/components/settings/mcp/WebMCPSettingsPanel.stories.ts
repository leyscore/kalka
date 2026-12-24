import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import { getWebMCPTools, type WebMCPMode } from '@/app/automation/webmcp/policy'
import type { WebMCPRuntimeState } from '@/app/automation/webmcp/service'

import WebMCPSettingsPanel from './WebMCPSettingsPanel.vue'

interface Args {
  mode: WebMCPMode
  status: WebMCPRuntimeState['status']
  error: string | null
}

/** Lets an agent in the browser use the page: not at all, to look, or to change things too. */
const meta = {
  title: 'App/Settings/MCP/WebMCP',
  args: { mode: 'inspect', status: 'ready', error: null },
  render: ({ mode, status, error }) => ({
    components: { WebMCPSettingsPanel },
    setup: () => ({
      mode: ref(mode),
      state: { status, error, toolCount: status === 'ready' ? getWebMCPTools(mode).length : 0 }
    }),
    template: `
      <div class="max-w-lg bg-panel p-4">
        <WebMCPSettingsPanel v-model="mode" :state="state" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const Off: Story = { args: { mode: 'off', status: 'off' } }
export const Starting: Story = { args: { status: 'starting' } }
export const Inspect: Story = {}
export const Edit: Story = { args: { mode: 'edit' } }
export const Unsupported: Story = { args: { mode: 'off', status: 'unsupported' } }
export const Rejected: Story = {
  args: { status: 'error', error: 'The browser denied tool registration.' }
}
