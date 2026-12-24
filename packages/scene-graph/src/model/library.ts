import type { ExportFormatId } from '../export-format'

/** An asset of a library, in one of the revisions the library published. */
export interface LibraryAssetIdentity {
  assetKey: string
  libraryId: string
  revisionId: string
}

/** Where a copy of a library's asset comes from. */
export interface LibraryAssetSource {
  identity: LibraryAssetIdentity
  sourceNodeId: string | null
  readOnly: boolean
}

type LibraryRevision = Pick<LibraryAssetIdentity, 'libraryId' | 'revisionId'>

/** A library the document uses, or used and turned off. */
export interface EnabledLibraryBinding extends LibraryRevision {
  enabled: boolean
}

/** What a document is published under, for others to use its components. */
export interface SourceLibraryPublication extends LibraryRevision {
  name: string
  catalogSource?: string
}

/** What a plugin stored on a layer or in the document under one of its keys. */
export interface PluginDataEntry {
  pluginId: string
  key: string
  value: string
}

/** A button a plugin put in the panel of a layer, to run one of its commands again. */
export interface PluginRelaunchDataEntry extends Pick<PluginDataEntry, 'pluginId'> {
  command: string
  message: string
  isDeleted: boolean
}

export interface ExportSetting {
  format: ExportFormatId
  scale: number
}
