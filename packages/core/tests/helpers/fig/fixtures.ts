import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import * as v from 'valibot'

import {
  parseFigFile,
  type ParseFigFileOptions,
  type SceneGraph,
  type SceneNode
} from '@kalka/core'
import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { FIXTURES } from '../paths'
import { bufferOf } from './file'
import { collectAllNodes } from './traversal'

export { FIXTURES }

/** The types of layer Kalka draws, pages included. */
export const VALID_NODE_TYPES: ReadonlySet<string> = new Set(
  [
    'CANVAS SECTION FRAME GROUP COMPONENT COMPONENT_SET INSTANCE TEXT',
    'RECTANGLE ROUNDED_RECTANGLE ELLIPSE LINE STAR POLYGON VECTOR',
    'BOOLEAN_OPERATION CONNECTOR SHAPE_WITH_TEXT'
  ].flatMap((types) => types.split(' '))
)

export const readFixtureBytes = (name: string): Uint8Array => readFileSync(join(FIXTURES, name))

export const readFixtureArrayBuffer = (name: string): ArrayBuffer =>
  bufferOf(readFixtureBytes(name))

/** Reads a JSON fixture, which must be what `schema` says. */
export function readFixture<Schema extends v.GenericSchema>(
  name: string,
  schema: Schema
): v.InferOutput<Schema> {
  const text = new TextDecoder().decode(readFixtureBytes(name))
  return v.parse(schema, JSON.parse(text))
}

/** A record of a `.fig` file; what its fields hold is for the codec to check. */
const FigRecord = v.custom<NodeChange>((value) => typeof value === 'object' && value !== null)
const Blobs = v.array(v.string())

/** The records and blobs of a document, as Figma gave them. */
export const CapturedFigRecords = v.object({ blobs: Blobs, nodeChanges: v.array(FigRecord) })

/** What `nested-layout-scale.json` holds: a document before and after a nested padding changed. */
export const NestedLayoutScaleFixture = v.object({
  blobs: Blobs,
  before: v.array(FigRecord),
  edited: v.array(FigRecord),
  ids: v.object(v.entriesFromList(['page', 'outer', 'inner', 'nested', 'instance'], v.string()))
})

export const parseFixture = (name: string, options?: ParseFigFileOptions): Promise<SceneGraph> =>
  parseFigFile(readFixtureArrayBuffer(name), options)

/** `gold-preview.fig` read anew, for a test that changes it, with the layers of its pages. */
export async function parseGoldPreviewFixture(): Promise<{
  graph: SceneGraph
  allNodes: SceneNode[]
}> {
  const graph = await parseFixture('gold-preview.fig')
  return { graph, allNodes: collectAllNodes(graph) }
}

let goldPreview: ReturnType<typeof parseGoldPreviewFixture> | undefined

/**
 * The same, read once for all the tests of a process: it takes some 3 s and 700 MB. A test that
 * changes the document in any way, laying it out included, must read its own.
 */
export const sharedGoldPreviewFixture = () => (goldPreview ??= parseGoldPreviewFixture())
