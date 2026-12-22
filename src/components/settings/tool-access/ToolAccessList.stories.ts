import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { computed, reactive, ref } from 'vue'

import type { ToolAccessEntry, ToolAccessGroup } from '@/app/automation/tool-access/types'

import ToolAccessList from './ToolAccessList.vue'

type Effect = ToolAccessEntry['effect']
interface Args {
  /** Tools turned off from the start. */
  off: string[]
  unfolded: boolean
}

function tools(count: number, effect: Effect, name: string, description: string) {
  return Array.from({ length: count }, (_, index): ToolAccessEntry => {
    return { effect, description, name: `${name}_${index + 1}` }
  })
}
const CATALOG = {
  read: tools(
    60,
    'read',
    'inspect_component',
    'Inspect a component and its properties in the active document. Narrow the selection to inspect fewer layers.'
  ),
  write: tools(20, 'write', 'edit_component', 'Change a property on one or more components.')
}

/** Which tools agents may use. A group's switch is half on while some of its tools are off. */
const meta = {
  title: 'App/Settings/Tool Access/List',
  args: { off: [], unfolded: true },
  render: (args) => ({
    components: { ToolAccessList },
    setup: () => {
      const off = reactive(new Set(args.off))
      const isEnabled = ({ name }: ToolAccessEntry) => !off.has(name)
      function setTool(name: string, enabled: boolean) {
        if (enabled) off.delete(name)
        else off.add(name)
      }
      function groupOf(effect: Effect, label: string): ToolAccessGroup {
        const members = CATALOG[effect]
        const on = members.filter(isEnabled).length
        const mixed = on > 0 && on < members.length
        return { effect, label, tools: members, enabled: on > 0, state: mixed ? 'mixed' : 'idle' }
      }
      return {
        isEnabled,
        setTool,
        setGroup: (effect: Effect, enabled: boolean) =>
          CATALOG[effect].forEach(({ name }) => setTool(name, enabled)),
        groups: computed(() => [groupOf('read', 'Read-only'), groupOf('write', 'Changes')]),
        expanded: ref({ read: args.unfolded, write: false })
      }
    },
    template: `
      <div class="max-w-lg bg-panel p-3 text-surface">
        <ToolAccessList
          :groups="groups"
          :expanded="expanded"
          :is-enabled="isEnabled"
          @update:expanded="(effect, open) => (expanded[effect] = open)"
          @set-group="setGroup"
          @set-tool="setTool"
        />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const LongCatalog: Story = {}
export const CollapsedGroup: Story = { args: { unfolded: false } }
export const MixedAccess: Story = { args: { off: ['inspect_component_1'] } }
export const ToggleAccess: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const first = canvas.getByRole('switch', { name: 'inspect_component_1' })
    await userEvent.click(first)
    await expect(first).not.toBeChecked()
    await userEvent.click(canvas.getByRole('button', { name: 'Changes' }))
    await expect(canvas.getByRole('switch', { name: 'edit_component_1' })).toBeVisible()
  }
}
