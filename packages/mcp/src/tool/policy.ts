import { compact, uniq } from 'es-toolkit/array'

import type { ToolDescriptor, ToolPolicy } from '#mcp/tool/metadata'
import { isSelectionScopeTool, parseToolScope } from '#mcp/tool/scope'

/** The tool names of a comma-separated list, each once. */
export function parseDisabledTools(value: string | undefined): string[] {
  return uniq(compact((value ?? '').split(',').map((name) => name.trim())))
}

export function isToolEnabled(
  { name, availability }: ToolDescriptor,
  { scope, disabledTools, allowEval }: ToolPolicy
): boolean {
  const inScope = scope === 'document' || isSelectionScopeTool(name)
  return inScope && !disabledTools.includes(name) && (allowEval || availability !== 'eval')
}

/** Marks which of the tools the policy lets clients use. */
export function applyToolPolicy(
  tools: readonly ToolDescriptor[],
  policy: ToolPolicy
): ToolDescriptor[] {
  return tools.map((tool) => ({ ...tool, enabled: isToolEnabled(tool, policy) }))
}

export function serializeDisabledTools(names: readonly string[]): string {
  return names.join(',')
}

export function readToolPolicyFromEnv(env: NodeJS.ProcessEnv = process.env): ToolPolicy {
  return {
    allowEval: env.KALKA_MCP_EVAL === '1',
    disabledTools: parseDisabledTools(env.KALKA_MCP_DISABLED_TOOLS),
    scope: parseToolScope(env.KALKA_MCP_SCOPE)
  }
}
