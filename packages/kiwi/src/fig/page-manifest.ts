import { compactKiwiMessage } from '@kalka/engine'

import {
  ByteBuffer,
  compileSchema,
  createSchemaSkipper,
  encodeBinarySchema,
  findDefinition,
  type HeaderFields,
  type Schema
} from '../schema-runtime'
import { guidToString } from './guid'
import type { FigmaMessage, NodeChange } from './records'

/** A page as a list of pages shows it, known before the file's records are decoded. */
export interface FigPageManifestEntry {
  /** The GUID the page has in the file, written `session:local`. */
  sourceId: string
  name: string
  /** Its place among the pages, as a sortable key. */
  position: string | null
  /** Holds what Figma hides, such as the styles of deleted layers. */
  internalOnly: boolean
}

const ROOT = 'Message'
const RECORDS = 'nodeChanges'
const RECORD = 'NodeChange'

const PAGE_TYPES = ['DOCUMENT', 'CANVAS']
const PAGE_FIELDS = ['guid', 'parentIndex', 'phase', 'type', 'name', 'internalOnly']
const PAGE_HEADERS: HeaderFields = { [RECORD]: PAGE_FIELDS }

/** The document and page records, picked out by the engine; undefined where it cannot run. */
function pageRecordsFromEngine(
  schema: Schema,
  schemaBytes: Uint8Array,
  message: Uint8Array
): NodeChange[] | undefined {
  try {
    const picked = compactKiwiMessage({
      schema: schemaBytes,
      message,
      root: ROOT,
      records: RECORDS,
      keep: PAGE_FIELDS,
      only: { field: 'type', values: PAGE_TYPES }
    })
    if (!picked) return undefined
    const decoded = compileSchema(schema).decodeMessage?.(picked.message)
    return (decoded as Partial<FigmaMessage> | undefined)?.nodeChanges ?? []
  } catch {
    // The scan below says what is wrong with a message the engine cannot read.
    return undefined
  }
}

/** The document and page records, found by passing over every other one without building it. */
function scanPageRecords(schema: Schema, message: Uint8Array): NodeChange[] {
  const skipper = createSchemaSkipper(schema)
  const codec = compileSchema(schema, PAGE_HEADERS)
  const source = new ByteBuffer(message)
  const nextField = (type: string) => {
    const id = source.readVarUint()
    if (id === 0) return undefined
    const field = skipper.fieldsById(type).get(id)
    if (!field) throw new Error(`Invalid field ${id} in Kiwi ${type}`)
    return field
  }

  const pageTypes = new Set(
    findDefinition(schema, 'NodeType')
      ?.fields.filter(({ name }) => PAGE_TYPES.includes(name))
      .map(({ value }) => value)
  )
  const pages: NodeChange[] = []
  for (let field = nextField(ROOT); field; field = nextField(ROOT)) {
    if (field.name !== RECORDS) {
      skipper.skipField(field, source)
      continue
    }
    for (let left = source.readVarUint(); left > 0; left--) {
      const start = source.offset
      let isPage = false
      for (let part = nextField(RECORD); part; part = nextField(RECORD)) {
        if (part.name === 'type') isPage = pageTypes.has(source.readVarUint())
        else skipper.skipField(part, source)
      }
      if (!isPage) continue
      source.offset = start
      pages.push((codec[`decode${RECORD}`] as (from: ByteBuffer) => NodeChange)(source))
    }
    break
  }
  return pages
}

/**
 * A file's pages in order, read without decoding its other records. Records have no lengths, so
 * each one is still passed over, which the engine does several times faster.
 */
export function extractFigPageManifest(
  schema: Schema,
  message: Uint8Array,
  schemaBytes: Uint8Array = encodeBinarySchema(schema)
): FigPageManifestEntry[] {
  if ([ROOT, RECORD].some((type) => findDefinition(schema, type)?.kind !== 'MESSAGE')) return []
  const records = (
    pageRecordsFromEngine(schema, schemaBytes, message) ?? scanPageRecords(schema, message)
  ).filter(({ guid, phase }) => guid && phase !== 'REMOVED')

  const root = records.find(({ type }) => type === 'DOCUMENT')?.guid
  const rootId = root && guidToString(root)
  return records
    .flatMap(({ type, guid, parentIndex, name = 'Page', internalOnly = false }) => {
      const isPage =
        type === 'CANVAS' &&
        (!rootId || (parentIndex !== undefined && guidToString(parentIndex.guid) === rootId))
      if (!isPage || !guid) return []
      return [
        {
          sourceId: guidToString(guid),
          name,
          position: parentIndex?.position ?? null,
          internalOnly
        }
      ]
    })
    .sort((a, b) => compareKeys(a.position ?? '', b.position ?? ''))
}

/** Position keys sort by their characters' codes, whatever the reader's language. */
function compareKeys(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}
