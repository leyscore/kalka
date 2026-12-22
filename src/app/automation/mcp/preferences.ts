import { useLocalStorage } from '@vueuse/core'
import { ref } from 'vue'

import type { MCPToolScope, ToolDescriptor } from '@kalka/mcp/tools'

import { runtimeSupportsTool } from '@/app/automation/tool-access/runtime'

/** A setting of the MCP server, kept on this computer. */
const setting = <T extends string | boolean | string[]>(name: string, initial: T) =>
  useLocalStorage<T>(`kalka:mcp:${name}`, initial)

/** Whether a client must show the server's token. */
export const mcpAuthenticationEnabled = setting<boolean>('authentication-enabled', true)
/** The one folder file tools may reach; the home folder when empty. */
export const mcpRootDirectory = setting<string>('root-directory', '')
export const disabledMCPTools = setting<string[]>('disabled-tools', [])
/** Whether MCP clients may read only the selected layers; see `MCPToolScope`. */
export const mcpSelectionOnly = setting<boolean>('selection-only', false)

export const mcpScope = (): MCPToolScope => (mcpSelectionOnly.value ? 'selection' : 'document')

/** The running server's tools that people can turn off, once it told them. */
export const configurableMCPTools = ref<ToolDescriptor[]>([])

/** Scripts have a switch of their own, and some tools do not work in this app. */
const isConfigurable = ({ name, availability }: ToolDescriptor) =>
  runtimeSupportsTool(name) && availability !== 'eval'

export const setMCPToolDescriptors = (tools: ToolDescriptor[]): void =>
  void (configurableMCPTools.value = tools.filter(isConfigurable))
