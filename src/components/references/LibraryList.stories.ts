import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { ReferenceLibrary, ReferenceLibraryState } from '@/app/integrations/mcp/libraries'
import { SUGGESTED_MCP_CONNECTIONS } from '@/app/integrations/mcp/suggested'

import LibraryList from './LibraryList.vue'

const STATES: ReferenceLibraryState[] = ['connected', 'off', 'available']
const LIBRARIES: ReferenceLibrary[] = SUGGESTED_MCP_CONNECTIONS.map((library, index) => ({
  ...library,
  state: STATES[index] ?? 'available',
  connection: STATES[index] === 'available' ? undefined : `mcp-${library.key}`,
  error: ''
}))

interface LibraryListProps {
  libraries: readonly ReferenceLibrary[]
  place: 'menu' | 'settings'
}

const meta = {
  title: 'App/References/Library List',
  component: LibraryList,
  args: { libraries: LIBRARIES, place: 'menu' },
  render: (args) => ({
    components: { LibraryList },
    setup: () => ({ args }),
    template: '<div class="w-80 bg-panel p-1.5"><LibraryList v-bind="args" /></div>'
  })
} satisfies Meta<LibraryListProps>

export default meta
type Story = StoryObj<typeof meta>

/** In the Attach menu: in use, switched off, and not connected yet. */
export const InTheMenu: Story = {}

/** In Settings, where a row also opens its connection and says what connecting takes. */
export const InSettings: Story = { args: { place: 'settings' } }
