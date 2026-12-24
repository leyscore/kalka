import { isEqual } from 'es-toolkit'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { changedLayerFields, diffVariables } from '@kalka/scene-graph/diff'

import { isReaderPagePending } from '#core/kiwi/fig/session/document-state'

import { PROJECT_FILE, STYLES_FILE, TOKENS_CSS_FILE, TOKENS_FILE } from './constants'
import { readKalkaFolder, type KalkaFile } from './folder'
import { parseProject, type Project } from './project'

const decoder = new TextDecoder()
const encoder = new TextEncoder()

function sameBytes(a: Uint8Array, b: Uint8Array | undefined): boolean {
  if (!b || a.length !== b.length) return false
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false
  return true
}

function projectOf(bytes: Uint8Array | undefined): Project | null {
  if (!bytes) return null
  try {
    return parseProject(decoder.decode(bytes))
  } catch {
    return null
  }
}

/**
 * Whether two layers, and the layers inside them, are the same: the same fields, children in
 * the same order. Layers pair by place rather than by id: an element written by hand has no
 * `data-kalka-id`, so each reading gives it a new one.
 */
function sameTree(before: SceneGraph, a: SceneNode, after: SceneGraph, b: SceneNode): boolean {
  if (a.type !== b.type || a.childIds.length !== b.childIds.length) return false
  // The style id a definition's element carries is kept in the source record, which diffs skip.
  if (a.source.id !== b.source.id) return false
  if (changedLayerFields(a, b).some((field) => field !== 'derivedTextGlyphs')) return false
  return a.childIds.every((id, index) => {
    const childA = before.getNode(id)
    const childB = after.getNode(b.childIds[index])
    return !!childA && !!childB && sameTree(before, childA, after, childB)
  })
}

/** Whether what every page relies on is unchanged: classes, variables, fonts, settings. */
function sameShared(before: SceneGraph, after: SceneGraph): boolean {
  const rootA = before.getNode(before.rootId)
  const rootB = after.getNode(after.rootId)
  if (!rootA || !rootB) return false
  if (changedLayerFields(rootA, rootB).length > 0) return false
  return (
    diffVariables(before, after).length === 0 &&
    before.fonts.size > 0 === after.fonts.size > 0 &&
    before.documentColorSpace === after.documentColorSpace &&
    before.interVersion === after.interVersion
  )
}

const JSONText = v.pipe(v.string(), v.parseJson())

function sameJSON(a: Uint8Array, b: Uint8Array): boolean {
  const left = v.safeParse(JSONText, decoder.decode(a))
  const right = v.safeParse(JSONText, decoder.decode(b))
  return left.success && right.success && isEqual(left.output, right.output)
}

/** Whether a page may say a blur in the props of a layer that `project.json` will not tell apart. */
function hasOlderBlurs({ settings }: Project, page: Uint8Array | undefined): boolean {
  if (settings?.blurRadius !== undefined || !page) return false
  return /_BLUR|GLASS/.test(decoder.decode(page))
}

/**
 * A save of a Kalka folder that leaves alone what did not change. `written` is the folder as
 * `writeKalkaFolder` makes it from `graph`; `previous` is the folder as it is now, before the
 * save. A page whose layers, and whatever its HTML relies on, are as `previous` gives them keeps
 * its file byte for byte, with the formatting, comments and elements a person wrote by hand;
 * `styles.css`, the tokens and `project.json` keep theirs the same way. Everything else is as
 * written, so Git shows only what the save really changed.
 */
export function keepUnchangedKalkaFiles(
  graph: SceneGraph,
  written: readonly KalkaFile[],
  previous: ReadonlyMap<string, Uint8Array>
): KalkaFile[] {
  const writtenProject = projectOf(written.find((file) => file.path === PROJECT_FILE)?.content)
  const previousProject = projectOf(previous.get(PROJECT_FILE))
  if (!writtenProject || !previousProject) return [...written]
  let before: SceneGraph
  try {
    before = readKalkaFolder(previous)
  } catch {
    return [...written]
  }

  const kept = new Set<string>()
  if (sameShared(before, graph)) {
    kept.add(STYLES_FILE)
    kept.add(TOKENS_FILE)
    kept.add(TOKENS_CSS_FILE)
    const previousFiles = new Map(previousProject.pages.map((page) => [page.id, page.file]))
    for (const page of writtenProject.pages) {
      if (previousFiles.get(page.id) !== page.file) continue
      // Still in the file the document was opened from: here it is empty, and the write is not.
      if (isReaderPagePending(graph, page.id)) continue
      if (hasOlderBlurs(previousProject, previous.get(page.file))) continue
      const a = before.getNode(page.id)
      const b = graph.getNode(page.id)
      if (!a || !b) continue
      if (a.name === b.name && sameTree(before, a, graph, b)) kept.add(page.file)
    }
  }

  return written.map((file) => {
    const old = previous.get(file.path)
    if (!old || sameBytes(file.content, old)) return file
    if (kept.has(file.path)) return { path: file.path, content: old }
    if (file.path !== PROJECT_FILE) return file
    const project = keptProject(writtenProject, previousProject, kept)
    if (sameJSON(project, old)) return { path: file.path, content: old }
    return { path: file.path, content: project }
  })
}

/**
 * `project.json` with the entries of the pages kept as they were: a page kept byte for byte keeps
 * the artboards its file has, not those of layers Kalka gave new ids to when reading it.
 */
function keptProject(written: Project, previous: Project, kept: ReadonlySet<string>): Uint8Array {
  const before = new Map(previous.pages.map((page) => [page.id, page]))
  const pages = written.pages.map((page) => {
    const old = before.get(page.id)
    return old && kept.has(page.file) ? old : page
  })
  return encoder.encode(`${JSON.stringify({ ...written, pages }, null, 2)}\n`)
}
