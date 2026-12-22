import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import type { MCPConnectionDraft } from '@/app/integrations/mcp'
import type { CredentialStatus } from '@/app/settings/credentials/types'

import MCPConnectionEditor from './MCPConnectionEditor.vue'

interface Args {
  /** What differs from an empty form. */
  saved: Partial<MCPConnectionDraft>
  tokenStatus: CredentialStatus
  busy: boolean
  error: string
}

const EMPTY: MCPConnectionDraft = {
  id: null,
  name: '',
  enabled: false,
  transportType: 'streamable-http',
  url: '',
  command: '',
  authenticationType: 'none'
}
const LIBRARY: Partial<MCPConnectionDraft> = {
  id: 'mcp-story',
  name: 'Design library',
  enabled: true,
  url: 'https://example.com/mcp',
  authenticationType: 'bearer'
}

/** A server the agent can use tools from: a new one, or one with a token already saved. */
const meta = {
  title: 'App/Settings/MCP/Connection Editor',
  args: { saved: LIBRARY, tokenStatus: 'configured', busy: false, error: '' },
  render: ({ saved, ...state }) => ({
    components: { MCPConnectionEditor },
    setup: () => ({ state, token: ref(''), draft: ref({ ...EMPTY, ...saved }) }),
    template: `
      <div class="max-w-lg bg-panel p-4">
        <MCPConnectionEditor v-bind="state" v-model:draft="draft" v-model:token="token" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const Create: Story = { args: { saved: {}, tokenStatus: 'missing' } }
export const Edit: Story = {}
export const Saving: Story = { args: { busy: true } }
export const MissingCredential: Story = { args: { tokenStatus: 'missing' } }
export const CredentialFailure: Story = {
  args: {
    tokenStatus: 'missing',
    error: 'The credential store is locked. Unlock it and try again.'
  }
}
