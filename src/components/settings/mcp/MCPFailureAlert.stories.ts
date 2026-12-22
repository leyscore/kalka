import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import type { MCPFailure, MCPFailureCode } from '@/app/automation/mcp/failure'

import MCPFailureAlert from './MCPFailureAlert.vue'

interface Args {
  /** The reasons to show, one alert for each. */
  codes: MCPFailureCode[]
  restarting: boolean
  externallyManaged: boolean
}

/** What the server, the system or the browser would have written for each reason. */
const DETAILS: Record<MCPFailureCode, string> = {
  timeout: 'no health response from http://127.0.0.1:7600/health',
  exited: 'Error: listen EADDRINUSE: address already in use 127.0.0.1:7600',
  'not-installed': '/opt/homebrew/bin, /usr/local/bin, /Users/you/.bun/bin',
  'permission-denied': 'shell command kalka-mcp-http not allowed by ACL',
  'port-in-use': '7600',
  unreachable: 'http://127.0.0.1:7600/mcp',
  rejected: 'HTTP 401',
  malformed: 'HTTP 200',
  unknown: 'Failed to fetch'
}
const ALL: MCPFailureCode[] = [
  'not-installed',
  'permission-denied',
  'exited',
  'timeout',
  'rejected',
  'malformed',
  'unreachable',
  'port-in-use',
  'unknown'
]

/** Kalka's own server did not start or does not answer: why, and what helps. */
const meta = {
  title: 'App/Settings/MCP/Failure Alert',
  args: { codes: ['timeout'], restarting: false, externallyManaged: false },
  render: ({ codes, ...state }) => ({
    components: { MCPFailureAlert },
    setup: () => ({
      state,
      failures: codes.map((code): MCPFailure => ({ code, detail: DETAILS[code] }))
    }),
    template: `
      <div class="flex max-w-xl flex-col gap-3 bg-panel p-4 text-surface">
        <MCPFailureAlert
          v-for="failure in failures"
          :key="failure.code"
          v-bind="state"
          :failure="failure"
        />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const StartupTimeout: Story = {}
export const NotInstalled: Story = { args: { codes: ['not-installed'] } }
export const RejectedToken: Story = { args: { codes: ['rejected'] } }
export const Unreachable: Story = { args: { codes: ['unreachable'] } }
export const PortInUse: Story = { args: { codes: ['port-in-use'] } }
export const AllReasons: Story = { args: { codes: ALL } }
export const Restarting: Story = { args: { restarting: true } }
/** Whoever started the server restarts it, not Kalka. */
export const ExternallyManaged: Story = { args: { externallyManaged: true } }

/** What the server wrote stays out of the alert, and out of what is read aloud, until asked for. */
export const DetailsExpandOnDemand: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const details = canvas.getByRole('button', { name: 'Details' })
    await expect(details).toHaveAttribute('aria-expanded', 'false')
    await expect(canvas.queryByText(DETAILS.timeout)).toBeNull()
    await userEvent.click(details)
    await expect(canvas.getByText(DETAILS.timeout)).toBeVisible()
  }
}
