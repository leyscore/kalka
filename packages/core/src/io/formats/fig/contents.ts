import { figArchiveMetaJSON, KALKA_ARCHIVE_PREFIX, type FigImageEntry } from '@kalka/fig'
import { figImageEntries } from '@kalka/fig/node-change'
import { projectFontFiles, type SceneGraph } from '@kalka/scene-graph'

import { figThumbnail, type FigThumbnailOptions } from './thumbnail'

/** How a `.fig` is written besides its records. */
export interface FigFileExtrasOptions extends FigThumbnailOptions {
  /** The name `meta.json` records for the file. */
  documentName?: string
}

/** What a `.fig` archive holds next to its records. */
export interface FigFileContents {
  thumbnailPNG: Uint8Array
  metaJSON: string
  /** The images, and the document's fonts, each under the path it has in the archive. */
  images: FigImageEntry[]
}

/** Gathers those, with the images under the names `nameImagesForFigma` gave them. */
export async function figFileContents(
  graph: SceneGraph,
  imageNames: ReadonlyMap<string, string>,
  { documentName, ...drawing }: FigFileExtrasOptions
): Promise<FigFileContents> {
  const thumbnail = await figThumbnail(graph, drawing)
  const images = figImageEntries(graph.images, imageNames)
  // Figma passes over a folder it does not know, which leaves room for the fonts.
  for (const { path, content } of projectFontFiles(graph.fonts))
    images.push({ name: `${KALKA_ARCHIVE_PREFIX}${path}`, data: content })
  const metaJSON = figArchiveMetaJSON({
    // Figma's name for a file nobody named.
    fileName: documentName || 'Untitled',
    backgroundColor: thumbnail.background,
    thumbnailSize: thumbnail.size,
    renderCoordinates: thumbnail.region,
    exportedAt: new Date()
  })
  return { thumbnailPNG: thumbnail.png, metaJSON, images }
}
