import type * as TauriFiles from '@tauri-apps/plugin-fs'
import * as v from 'valibot'

import type { DiscoveryInfo } from '@kalka/mcp/discovery'

import { MCP_FOLDER } from './address'
import { assertCompatibleServer, type AutomationHealth } from './health'

/** The one field the app reads; the MCP package checks the whole file. */
const discoveryJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.looseObject({ authToken: v.nullish(v.string(), null) })
) satisfies v.GenericSchema<string, Pick<DiscoveryInfo, 'authToken'>>

/**
 * The folder under home where the server leaves its files, as `packages/mcp/src/transport/paths.ts`
 * has it. The page cannot read the variables that move it, `LOCALAPPDATA` and `XDG_RUNTIME_DIR`.
 */
function serverFolder(): string[] {
  const { platform } = navigator
  if (platform.includes('Mac')) return ['Library', 'Application Support', 'Kalka']
  return platform.includes('Win') ? ['AppData', 'Local', 'Kalka'] : ['.kalka']
}

export async function homeFolder(): Promise<string> {
  const { homeDir } = await import('@tauri-apps/api/path')
  const home = await homeDir()
  if (!home) throw new Error('homeDir() returned an empty string')
  return home
}

/** Where the discovery file is unless a variable moved it. */
async function usualPath(): Promise<string> {
  const { join } = await import('@tauri-apps/api/path')
  const folder = MCP_FOLDER ?? (await join(await homeFolder(), ...serverFolder()))
  return join(folder, 'mcp.json')
}

/** What `read` finds, or `otherwise` for a file that is not there or that the app may not open. */
async function fromDisk<T>(otherwise: T, read: (fs: typeof TauriFiles) => Promise<T>): Promise<T> {
  return import('@tauri-apps/plugin-fs').then(read).catch(() => otherwise)
}

const isThere = (path: string) => fromDisk(false, ({ exists }) => exists(path))

const tokenIn = (path: string) =>
  fromDisk<string | null>(
    null,
    async ({ readTextFile }) => v.parse(discoveryJSON, await readTextFile(path)).authToken
  )

/** Whether `path` is a discovery file under `home`, with nothing in it that leads out again. */
function isUnderHome(path: string, home: string): boolean {
  const separator = home.includes('\\') ? '\\' : '/'
  const leadsOut = path.split(/[\\/]/).includes('..')
  return path.startsWith(home + separator) && path.endsWith('mcp.json') && !leadsOut
}

/**
 * The discovery file of the running server. Its health check says where that is, but anyone may
 * answer there, so the usual place comes first. The place it names counts only when the usual one
 * has no file, as when a variable moved the folder, and only under the user's home.
 */
async function discoveryFile(named: string | undefined): Promise<string> {
  const usual = await usualPath()
  if (!named || named === usual || (await isThere(usual))) return usual
  if (!isUnderHome(named, await homeFolder())) return usual
  console.warn(`[MCP] No discovery file at "${usual}"; using "${named}", which the server names`)
  return named
}

/** Whether a server left its discovery file in the usual place. */
export const serverLeftFile = async (): Promise<boolean> => isThere(await usualPath())

/** The token in the file of the server that gave `health`, where it left one. */
export const discoveredToken = async (health: AutomationHealth): Promise<string | null> =>
  tokenIn(await discoveryFile(health.discoveryPath))

/** The token for a server found running, `null` when it takes calls without one. */
export async function tokenFor(health: AutomationHealth): Promise<string | null> {
  assertCompatibleServer(health)
  const token = await discoveredToken(health)
  if (token || !health.authRequired) return token
  throw new Error(
    'MCP server requires authentication but the discovery token could not be read. ' +
      'Ensure the discovery file is accessible and contains an auth token.'
  )
}

/**
 * Throws while the server that gave `health` has no discovery file. It writes one once it listens,
 * so until then no token does not mean that it needs none.
 */
export async function assertFileWritten({ discoveryPath }: AutomationHealth): Promise<void> {
  const file = await discoveryFile(discoveryPath)
  if (await isThere(file)) return
  throw new Error(
    `MCP server not yet ready — discovery file not found at ${file}. ` +
      'Wait for the server to finish starting and try again.'
  )
}
