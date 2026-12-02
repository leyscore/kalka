import { readKalkaArchive, writeKalkaArchive } from '@kalka/core/io/formats/kalka'
import type { SceneGraph } from '@kalka/scene-graph'

/**
 * A document the hosted MCP server works on. A server source reads it from where the server keeps
 * it and hands edits back there; open editors then receive them as any collaborator's.
 */
export interface HostedDocument {
  load(): Promise<SceneGraph>
  /** Called after each tool that changed the document, with the graph as the tool left it. */
  commit(graph: SceneGraph): Promise<void>
}

/**
 * A document kept as a `.kalka` archive, as a Kalka server keeps each file's saved copy. `save`
 * receives the archive after each edit; a server stores it as a version for editors to apply, as
 * it does with a file uploaded over WebDAV.
 */
export function kalkaArchiveDocument(
  read: () => Promise<Uint8Array>,
  save: (archive: Uint8Array) => Promise<void>
): HostedDocument {
  return {
    load: async () => readKalkaArchive(await read()),
    commit: async (graph) => save(await writeKalkaArchive(graph))
  }
}
