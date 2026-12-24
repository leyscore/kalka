import type { SceneGraph } from '@kalka/scene-graph'

import { fontManager, weightToStyle } from '#core/text/fonts'
import { fontFamilyKey } from '#core/text/inter'

type Digest = Uint8Array<ArrayBuffer>

/** Each loaded font file's SHA-1, worked out once for as long as the file is loaded. */
const digestsOfFiles = new WeakMap<ArrayBuffer, Promise<Digest>>()

/** Figma checks a text's font by the SHA-1 of its file; zeros stand for one nothing can hash. */
async function hashFile(file: ArrayBuffer): Promise<Digest> {
  if (typeof crypto === 'undefined') return new Uint8Array(20)
  return new Uint8Array(await crypto.subtle.digest('SHA-1', file))
}

function digestOf(file: ArrayBuffer): Promise<Digest> {
  const known = digestsOfFiles.get(file)
  if (known) return known
  const digest = hashFile(file)
  digestsOfFiles.set(file, digest)
  return digest
}

const FACE_FIELDS = ['fontFamily', 'fontWeight', 'italic', 'styleRuns'] as const

/** The faces a document's text names, by the `family|style` key records look digests up by. */
function facesInText(graph: SceneGraph) {
  const faces = new Map<string, { family: string; style: string }>()
  const texts = graph.idsOfType([...graph.nodeIds()], 'TEXT')
  for (const text of graph.readNodeFields(texts, FACE_FIELDS)) {
    const add = (family = text.fontFamily, weight = text.fontWeight, italic = text.italic) => {
      const style = weightToStyle(weight, italic)
      faces.set(`${family}|${style}`, { family, style })
    }
    add()
    for (const { style } of text.styleRuns) add(style.fontFamily, style.fontWeight, style.italic)
  }
  return faces
}

/**
 * The digest of every loaded font the document's text uses. An edit made while files are hashed
 * can bring in another font, so the text is read again until it names no new one: nothing runs
 * between that last look and the caller, whose records the digests then all cover. A document
 * that keeps Figma's Inter 3.19 gets that file's digest under the name its text has, Inter.
 */
export async function settleFontDigestMap(graph: SceneGraph): Promise<Map<string, Uint8Array>> {
  const digests = new Map<string, Digest | null>()
  for (;;) {
    const added = [...facesInText(graph)].filter(([key]) => !digests.has(key))
    if (added.length === 0) break
    const read = added.map(async ([key, { family, style }]) => {
      const file = fontManager.loadedData(fontFamilyKey(family, graph.interVersion), style)
      return [key, file && (await digestOf(file))] as const
    })
    for (const [key, digest] of await Promise.all(read)) digests.set(key, digest)
  }
  return new Map([...digests].flatMap(([key, digest]) => (digest ? [[key, digest]] : [])))
}
