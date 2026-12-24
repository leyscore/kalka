import * as v from 'valibot'

import type { SceneGraph, SceneNode, Variable, VariableCollection } from '@kalka/scene-graph'

/**
 * What a library is, as schemas first: a catalog hands revisions back from disk, IndexedDB or a
 * shared bucket, so the shape that is checked on the way in is the one the types come from.
 */
export const COMPONENT_LIBRARY_SCHEMA_VERSION = 1

const Version = v.literal(COMPONENT_LIBRARY_SCHEMA_VERSION)
const ByteValue = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(255))

/** Bytes as they are, or as `JSON.stringify` leaves them: an object keyed by index. */
const Bytes = v.union([
  v.instance(Uint8Array),
  v.pipe(
    v.record(v.string(), ByteValue),
    // No hash covers images, so a missing or foreign key would shift them unnoticed.
    v.check(
      (bytes) => Object.keys(bytes).every((key, at) => key === `${at}`),
      'Expected byte indexes 0 to length - 1'
    ),
    v.transform((bytes) => Uint8Array.from(Object.values(bytes)))
  )
])

const AssetDescriptor = v.object({
  /** What names the asset in every revision, whatever it is called. */
  key: v.string(),
  type: v.picklist(['COMPONENT', 'COMPONENT_SET']),
  name: v.string(),
  description: v.string(),
  /** The asset's root in its own revision's graph. */
  sourceNodeId: v.string(),
  contentHash: v.string(),
  thumbnail: v.optional(Bytes)
})

const Manifest = v.object({
  schemaVersion: Version,
  libraryId: v.string(),
  name: v.string(),
  revisionId: v.string(),
  previousRevisionId: v.nullable(v.string()),
  publishedAt: v.string(),
  description: v.string(),
  assets: v.array(AssetDescriptor)
})

const NodeIdentity = v.looseObject({
  id: v.string(),
  type: v.string(),
  parentId: v.nullable(v.string()),
  childIds: v.array(v.string()),
  // Null for a layer that never came from a file; an asset's last resort for a key.
  source: v.looseObject({ id: v.nullable(v.string()) })
})
const VariableIdentity = v.looseObject({
  id: v.string(),
  collectionId: v.string(),
  valuesByMode: v.record(v.string(), v.unknown())
})
const CollectionIdentity = v.looseObject({
  id: v.string(),
  modes: v.array(v.unknown()),
  variableIds: v.array(v.string())
})

/**
 * An entry of a graph table. Only the fields that loading and validation follow are checked: a
 * schema of whole layers would repeat the scene graph's types.
 */
const entryOf = <T>(identity: v.GenericSchema) =>
  v.tuple([v.string(), v.custom<T>((value) => v.is(identity, value))])

const PortableGraph = v.object({
  rootId: v.string(),
  nodes: v.array(entryOf<SceneNode>(NodeIdentity)),
  images: v.array(v.tuple([v.string(), Bytes])),
  variables: v.array(entryOf<Variable>(VariableIdentity)),
  variableCollections: v.array(entryOf<VariableCollection>(CollectionIdentity)),
  activeMode: v.array(v.tuple([v.string(), v.string()])),
  documentColorSpace: v.picklist(['srgb', 'display-p3'])
})

export const SerializedLibraryRevisionSchema = v.object({
  manifest: Manifest,
  graph: PortableGraph
}) satisfies v.GenericSchema<unknown, SerializedComponentLibraryRevision>

export const LibrarySummarySchema = v.object({
  libraryId: v.string(),
  name: v.string(),
  latestRevisionId: v.string(),
  publishedAt: v.string(),
  assetCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
})

export const StoredLibraryLatestManifestSchema = v.object({
  schemaVersion: Version,
  summary: LibrarySummarySchema
})

export type LibraryAssetDescriptor = v.InferOutput<typeof AssetDescriptor>
export type LibraryAssetType = LibraryAssetDescriptor['type']
export type ComponentLibraryManifest = v.InferOutput<typeof Manifest>
export type LibrarySummary = v.InferOutput<typeof LibrarySummarySchema>
export type StoredLibraryLatestManifest = v.InferOutput<typeof StoredLibraryLatestManifestSchema>

type LibraryMap = 'images' | 'variables' | 'variableCollections' | 'activeMode'

/** The layers of a library and what they use, in lists that JSON and IndexedDB can hold. */
export type SerializedLibraryGraph = { nodes: Array<[string, SceneNode]> } & {
  [Name in LibraryMap]: SceneGraph[Name] extends Map<string, infer Value>
    ? Array<[string, Value]>
    : never
} & Pick<SceneGraph, 'rootId' | 'documentColorSpace'> &
  // Absent from revisions published before there were such settings.
  Partial<Pick<SceneGraph, 'interVersion' | 'thumbnailNodeId'>>

/** A published state of a library: what it holds, and the layers it is made of. */
export type ComponentLibraryRevision = { manifest: ComponentLibraryManifest; graph: SceneGraph }

/** A revision as catalogs store it. */
export type SerializedComponentLibraryRevision = {
  manifest: ComponentLibraryManifest
  graph: SerializedLibraryGraph
}

type RevisionIdentity = Pick<ComponentLibraryManifest, 'libraryId' | 'name'>
type RevisionDetails = Partial<
  Pick<ComponentLibraryManifest, 'description' | 'previousRevisionId' | 'publishedAt'>
>

export type PublishLibraryInput = RevisionIdentity &
  RevisionDetails & {
    graph: SceneGraph
    /** The components to publish; every one the document shows when left out. */
    assetNodeIds?: string[]
  }

/** Where libraries are published to and read from. */
export interface LibraryCatalog {
  listLibraries(): Promise<LibrarySummary[]>
  /** The named revision, or the latest one. */
  getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision>
  /** Rejects when `previousRevisionId` is no longer the latest. */
  publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision>
}

type AssetArrival = { kind: 'added' | 'removed'; asset: LibraryAssetDescriptor }
type AssetEdit = {
  kind: 'modified' | 'renamed'
  previous: LibraryAssetDescriptor
  asset: LibraryAssetDescriptor
}
export type LibraryAssetChange = AssetArrival | AssetEdit

/** The layers of some components on their own, away from their document. */
export type PortableLibrarySnapshot = { graph: SceneGraph; assetRoots: SceneNode[] }
