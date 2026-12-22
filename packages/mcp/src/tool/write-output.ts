import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { toUint8Array } from 'js-base64'

import { FILE_FIELDS } from '#mcp/tool/file-output'
import { resolveSafePath } from '#mcp/tool/safe-path'

/** What a tool answered. */
interface ToolOutcome {
  name: string
  result: Record<string, unknown>
}

/** Where a client wants a file, and the folder it must stay in. */
interface Destination {
  path: string
  root: string
}

/** Writes the file a tool returned inside the root, or gives `null` when it returned none. */
export async function writeToolOutput({ name, result }: ToolOutcome, { path, root }: Destination) {
  const field = FILE_FIELDS[name]
  const content = field && result[field]
  if (typeof content !== 'string') return null
  const bytes = field === 'base64' ? toUint8Array(content) : new TextEncoder().encode(content)

  // Only the real path is touched, and it is checked again after each step: someone could swap a
  // folder on the way for a link that leads out of the root.
  const { resolved, realPath } = await resolveSafePath(path, root)
  const folder = dirname(realPath)
  await mkdir(folder, { recursive: true })
  await resolveSafePath(folder, root)
  await writeFile(realPath, bytes)
  await resolveSafePath(realPath, root)
  return { written: resolved, byteLength: bytes.length }
}
