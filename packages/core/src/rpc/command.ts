import type { SceneGraph } from '@kalka/scene-graph'

/** A question the CLI and the MCP server ask about a document, answered with plain JSON. */
export interface RPCCommand<Args = unknown, Answer = unknown> {
  name: string
  execute: (graph: SceneGraph, args: Args) => Answer | Promise<Answer>
}

/** An answer that explains why there is none, for a caller to show as it is. */
export interface RPCFailure {
  error: string
}
