import { readFile, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join, posix } from 'node:path'

import * as v from 'valibot'

/**
 * The list, kept in a Storybook folder, of what each document and page exported there. Exporting
 * again only removes files on it, never one that a person added.
 */
export const MANIFEST_FILE = '.kalka-stories.json'

/** Files the export writes directly in the output folder: stories and generated components. */
const OWN_FILE = /^[^/]+\.(stories\.ts|vue|tsx|module\.css)$/
/** A variant's design image, in its story's `<Name>.design/` folder. */
const DESIGN_IMAGE = /^[^/]+\.design\/[^/]+\.png$/
/** A document's shared files in `kalka/<document>/`: its fonts and design tokens. */
const SHARED_FILE = /^kalka\/[^/]+\/(fonts\.css|tokens\.css|fonts\/[^/]+\.(woff2|woff|otf|ttf))$/

/**
 * A file the export writes: a story, a generated component and its stylesheet, a design image,
 * or a document's fonts and tokens. The manifest is read from disk and may have been edited, so
 * nothing it lists may point anywhere else.
 */
export function isGeneratedPath(path: string): boolean {
  if (isAbsolute(path) || posix.normalize(path) !== path || path.startsWith('..')) return false
  return OWN_FILE.test(path) || DESIGN_IMAGE.test(path) || SHARED_FILE.test(path)
}

const storyOwner = v.object({ source: v.string(), page: v.string() })
const generatedPath = v.pipe(
  v.string(),
  v.check(isGeneratedPath, 'Expected a path the Storybook export writes.')
)
const storyManifest = v.object({
  version: v.literal(1),
  files: v.record(generatedPath, storyOwner)
})
const manifestJSON = v.pipe(v.string(), v.parseJson(), storyManifest)

export type StoryOwner = v.InferOutput<typeof storyOwner>
export type StoryManifest = v.InferOutput<typeof storyManifest>

const isMissing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT'

/** The manifest of an output folder, with no files in one that was never exported to. */
export async function readManifest(outputDir: string): Promise<StoryManifest> {
  const path = join(outputDir, MANIFEST_FILE)
  const written = await readFile(path, 'utf8').catch((error: unknown) => {
    if (isMissing(error)) return null
    throw error
  })
  if (written === null) return { version: 1, files: {} }
  const { success, output } = v.safeParse(manifestJSON, written)
  if (success) return output
  const advice = 'remove it together with the stories it listed, then export again'
  throw new Error(`${path} is not a valid Kalka stories manifest; ${advice}.`)
}

/** Goes through a draft, since a list cut short would lose track of the files already there. */
export async function writeManifest(outputDir: string, manifest: StoryManifest): Promise<void> {
  const [finished, draft] = ['', '.tmp'].map((end) => join(outputDir, MANIFEST_FILE + end))
  await writeFile(draft, `${JSON.stringify(manifest, null, 2)}\n`)
  await rename(draft, finished)
}
