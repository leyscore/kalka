import * as v from 'valibot'

import { MCP_TOOL_SCOPES } from '@kalka/mcp/tools'

/** Where the page asks the development server to run MCP with another configuration. */
export const DEV_MCP_RESTART_PATH = '/__kalka/mcp/restart'

const toolName = v.pipe(v.string(), v.trim(), v.maxLength(128), v.regex(/^[a-z0-9_:-]+$/))

/** Tools to turn off, each once; the server gets them as one line, which has a limit too. */
const toolNames = v.pipe(
  v.array(toolName),
  v.maxLength(512),
  v.transform((names) => [...new Set(names)]),
  v.check((names) => names.join(',').length <= 65_536)
)

const configuration = v.object({
  scope: v.picklist(MCP_TOOL_SCOPES),
  authenticationEnabled: v.boolean(),
  disabledTools: toolNames,
  rootDirectory: v.pipe(v.string(), v.maxLength(4_096))
})

/** What people can set about the MCP server, as the page sends it to the development server. */
export type DevMCPConfiguration = v.InferOutput<typeof configuration>

export function parseDevMCPConfiguration(value: unknown): DevMCPConfiguration | null {
  const { success, output } = v.safeParse(configuration, value)
  return success ? output : null
}
