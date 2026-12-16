function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function message(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** ACP can wrap an MCP reply in { result, error: null }, including on success. */
export function outputFailure(output: unknown): { message: string | null } | null {
  if (!record(output)) return null
  const { error } = output
  if (error && (typeof error !== 'string' || error.trim())) {
    return { message: message(record(error) ? error.message : error) }
  }
  const reply = output.isError === true ? output : output.result
  if (!record(reply) || reply.isError !== true) return null
  if (Array.isArray(reply.content)) {
    for (const item of reply.content) {
      if (record(item) && item.type === 'text' && message(item.text)) {
        return { message: message(item.text) }
      }
    }
  }
  return { message: null }
}

/** A terminal failed status may carry its explanation only in rawOutput. */
export function failureDetail(output: unknown): string | null {
  return outputFailure(output)?.message ?? message(record(output) ? output.message : output)
}
