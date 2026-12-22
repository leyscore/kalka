/** A tool's input or output that has named fields. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A text worth showing: `value` itself, unless it says nothing. */
function words(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** The first text of an MCP reply's content. */
function replyText(content: unknown): string | null {
  if (!Array.isArray(content)) return null
  for (const item of content) {
    const text = isRecord(item) && item.type === 'text' ? words(item.text) : null
    if (text) return text
  }
  return null
}

/**
 * Whether a tool's output says it failed, and why when it does. ACP can wrap an MCP reply in
 * `{ result, error: null }`, including on success.
 */
export function outputFailure(output: unknown): { message: string | null } | null {
  if (!isRecord(output)) return null
  const { error, result, isError } = output
  if (typeof error === 'string' ? error.trim() : error) {
    return { message: words(isRecord(error) ? error.message : error) }
  }
  const reply = isError === true ? output : result
  if (!isRecord(reply) || reply.isError !== true) return null
  return { message: replyText(reply.content) }
}

/** A terminal failed status may carry its explanation only in rawOutput. */
export function failureDetail(output: unknown): string | null {
  const told = outputFailure(output)?.message
  return told ?? words(isRecord(output) ? output.message : output)
}
