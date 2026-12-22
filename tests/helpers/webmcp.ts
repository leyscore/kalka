import type { WebMCP } from 'webmcp-types'

/** A browser that lets pages register tools, which a test then finds in {@link tools}. */
export class FakeModelContext {
  readonly tools = new Map<string, WebMCP.ModelContextTool>()

  /** @param refuseAfter how many tools it accepts before it refuses the next. */
  constructor(private readonly refuseAfter = Number.POSITIVE_INFINITY) {}

  registerTool = async (
    tool: WebMCP.ModelContextTool,
    options?: WebMCP.ModelContextRegisterToolOptions
  ): Promise<void> => {
    if (this.tools.size >= this.refuseAfter) throw new Error('Permission denied')
    if (this.tools.has(tool.name)) throw new Error(`${tool.name} is registered twice`)
    this.tools.set(tool.name, tool)
    options?.signal?.addEventListener('abort', () => this.tools.delete(tool.name), { once: true })
  }

  /** A tool as the page's agent calls it. The function outlives the registration. */
  caller(name: string) {
    const tool = this.tools.get(name)
    if (!tool) throw new Error(`${name} is not registered`)
    return (args: Record<string, unknown>, signal = new AbortController().signal) =>
      tool.execute(args, { signal })
  }
}
