/**
 * Where things are in a bucket. Kalka keeps to one folder, so a bucket can be shared with other
 * software; buckets already in use depend on every name here.
 */
export const KALKA_FOLDER = 'kalka_storage'
export const DOCUMENTS_FOLDER = `${KALKA_FOLDER}/canvases/`

/** An object that says the folder is Kalka's, written the first time a bucket is connected. */
export const FOLDER_MARKER = {
  key: `${KALKA_FOLDER}/.kalka-namespace`,
  body: JSON.stringify({ app: 'kalka', version: 1 })
} as const

const DOCUMENT_FILE = new RegExp(`^${DOCUMENTS_FOLDER}([^/]+)\\.fig$`)

/** The objects one document is made of: itself, its name and date, and its picture. */
export function documentKeys(id: string) {
  const base = DOCUMENTS_FOLDER + id
  return { file: `${base}.fig`, details: `${base}.meta.json`, picture: `${base}.thumb.jpg` }
}

/** The document a key is the file of; null for any other object. */
export function documentIdOfKey(key: string): string | null {
  return DOCUMENT_FILE.exec(key)?.[1] ?? null
}
