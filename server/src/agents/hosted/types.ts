/**
 * The hosted agent engine as the server uses it: built from the Kalka repository's packages by
 * `scripts/embed-hosted.mjs` (`packages/mcp/src/hosted/engine.ts`), or absent. Only the parts the
 * server calls are typed; documents and graphs stay opaque.
 */

export interface ToolResult {
  content: unknown[]
  isError?: boolean
  _meta?: Record<string, unknown>
}

/** A room member without an editor: the document kept in step with the room's Yjs updates. */
export interface GraphPeer {
  readonly graph: unknown
  readonly ydoc: unknown
  /** Applies a Yjs V2 update from the room. */
  receive(update: Uint8Array): void
  /** Makes this peer's graph the room's document, for a room that has none. */
  share(): void
  /** This peer's edits since the last call, as one Yjs V2 update, or null. */
  flush(): Promise<Uint8Array | null>
  dispose(): void
}

export interface DocumentSession {
  run(
    name: string,
    args: Record<string, unknown>,
    pageId?: string
  ): Promise<{ result: ToolResult; changed: boolean }>
}

/** A page a browser draws: its HTML with every asset inline, and the image to make of it. */
export interface CaptureRequest {
  html: string
  width: number
  height: number
  scale: number
  format: 'PNG' | 'JPG'
  quality?: number
}

export type CapturePage = (request: CaptureRequest) => Promise<Uint8Array | null>

/** Draws layers as an image; opaque to the server, which only passes it on. */
export type DrawLayers = (nodeIds: string[], options: Record<string, unknown>) => Promise<Uint8Array | null>

export interface HostedDocumentInfo {
  id: string
  name: string
  updatedAt?: number
  canEdit: boolean
}

export interface HostedMCPOptions {
  listDocuments(): Promise<HostedDocumentInfo[]>
  createDocument?(name: string): Promise<HostedDocumentInfo>
  runTool(documentId: string, name: string, args: Record<string, unknown>, pageId?: string): Promise<ToolResult>
  name?: string
  version?: string
  instructions?: string
}

export interface HostedEngine {
  createGraphPeer(): GraphPeer
  createDocumentSession(options: { graph: unknown; draw?: DrawLayers }): DocumentSession
  createHostedMCP(options: HostedMCPOptions): { handle(request: Request): Promise<Response> }
  drawWithBrowser(graph: unknown, capture: CapturePage): DrawLayers
  /** The peer's whole document as a room stores its snapshot: a deflated Yjs V2 update. */
  snapshot(ydoc: unknown): Uint8Array
  /** A stored snapshot as a Yjs V2 update. */
  restore(snapshot: Uint8Array): Uint8Array
}
