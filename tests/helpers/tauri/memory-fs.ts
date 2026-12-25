import { mockTauriIPC } from '#tests/helpers/tauri/mocks'

function pathArg(args: unknown, options: unknown): string {
  if (typeof args === 'object' && args !== null && 'path' in args && typeof args.path === 'string')
    return args.path
  const headers: unknown =
    typeof options === 'object' && options !== null ? Reflect.get(options, 'headers') : undefined
  const path: unknown =
    typeof headers === 'object' && headers !== null ? Reflect.get(headers, 'path') : undefined
  return typeof path === 'string' ? decodeURIComponent(path) : ''
}

function argument(args: unknown, key: string): unknown {
  return typeof args === 'object' && args !== null ? Reflect.get(args, key) : undefined
}

/** Moves a file as plugin-fs's rename does, replacing what is at the new path. */
function renameFile(files: Map<string, Uint8Array>, args: unknown): void {
  const from = argument(args, 'oldPath')
  const to = argument(args, 'newPath')
  const content = typeof from === 'string' ? files.get(from) : undefined
  if (typeof from !== 'string' || typeof to !== 'string' || !content)
    throw new Error(`No file to rename at ${String(from)}`)
  files.delete(from)
  files.set(to, content)
}

function readFile(files: Map<string, Uint8Array>, path: string): number[] {
  const content = files.get(path)
  if (!content) throw new Error(`No file to read at ${path}`)
  return [...content]
}

/** A date for each content a file was given, later for each one seen later. */
const dates = new WeakMap<Uint8Array, number>()
let lastDate = 0

/** What plugin-fs's stat says of a file or a folder. */
function fileInfo(content: Uint8Array | undefined, isDirectory: boolean) {
  if (!content && !isDirectory) throw new Error('No such file')
  if (content && !dates.has(content)) dates.set(content, ++lastDate)
  return {
    isFile: Boolean(content),
    isDirectory: !content,
    isSymlink: false,
    size: content?.length ?? 0,
    mtime: content ? dates.get(content) : null
  }
}

/** A watch the app asked for, whose events a test sends. */
export interface MemoryWatch {
  paths: string[]
  options: { delayMs: number; recursive: boolean }
  onEvent: { onmessage: (event: unknown) => void }
}

/**
 * A file system in memory, answering plugin-fs the way the desktop shell does. The watches asked
 * for are added to `watches`.
 */
export async function memoryFileSystem(
  initial: Record<string, string> = {},
  watches: MemoryWatch[] = [],
  picture?: Uint8Array
) {
  const files = new Map<string, Uint8Array>(
    Object.entries(initial).map(([path, text]) => [path, new TextEncoder().encode(text)])
  )
  const isDirectory = (path: string) =>
    [...files.keys()].some((file) => file.startsWith(`${path.replace(/\/$/, '')}/`))
  await mockTauriIPC((cmd, args, options) => {
    const path = pathArg(args, options).replace(/\/$/, '')
    switch (cmd) {
      case 'plugin:fs|write_file':
      case 'plugin:fs|write_text_file':
        files.set(path, new Uint8Array(args as ArrayBuffer))
        return null
      case 'plugin:fs|read_file':
        return readFile(files, path)
      case 'render_html_image':
        return picture ?? null
      case 'plugin:fs|watch':
        return watches.push(args as MemoryWatch)
      case 'plugin:resources|close':
      case 'plugin:fs|mkdir':
        return null
      case 'plugin:fs|remove':
        for (const file of files.keys())
          if (file === path || file.startsWith(`${path}/`)) files.delete(file)
        return null
      case 'plugin:fs|rename':
        renameFile(files, args)
        return null
      case 'plugin:fs|stat':
        return fileInfo(files.get(path), isDirectory(path))
      case 'plugin:fs|exists':
        return files.has(path) || isDirectory(path)
      case 'plugin:fs|read_dir': {
        const names = new Map<string, boolean>()
        for (const file of files.keys()) {
          if (!file.startsWith(`${path}/`)) continue
          const [name, ...rest] = file.slice(path.length + 1).split('/')
          names.set(name, rest.length > 0)
        }
        return [...names].map(([name, directory]) => ({
          name,
          isDirectory: directory,
          isFile: !directory,
          isSymlink: false
        }))
      }
      default:
        throw new Error(`Unexpected ${cmd}`)
    }
  })
  return files
}
