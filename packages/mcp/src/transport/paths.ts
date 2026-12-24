/**
 * Where a running server leaves what clients need to find it.
 *
 * Both files sit in one folder of the user's profile: the socket, which `KALKA_MCP_SOCKET` moves,
 * and the discovery file, which stays put so a client always knows where to look. The discovery
 * file names the socket in use; only `KALKA_MCP_DISCOVERY_PATH` moves it, for tests and servers run
 * by hand. The desktop app works out the default folder by itself in
 * `src/app/automation/mcp/discovery.ts` and does not read that variable.
 */

import { chmod, mkdir } from 'node:fs/promises'
import { homedir, platform } from 'node:os'
import { dirname, join } from 'node:path'

/** Folders made here are for the user alone. Windows ignores the mode and applies its own ACLs. */
const OWNER_ONLY = 0o700

const PLATFORM_NAMES: Partial<Record<NodeJS.Platform, 'macos' | 'windows' | 'linux'>> = {
  darwin: 'macos',
  win32: 'windows',
  linux: 'linux'
}

export function platformName(): 'macos' | 'linux' | 'windows' | 'other' {
  return PLATFORM_NAMES[platform()] ?? 'other'
}

/** Windows has no Unix domain sockets, so the server there listens on TCP alone. */
export function platformHasUnixSockets(): boolean {
  return platformName() !== 'windows'
}

const setting = (name: string): string | undefined => process.env[name]?.trim() || undefined

/** The folder for Kalka's runtime files under `home`, which may not exist yet. */
export function platformDir(home: string = homedir()): string {
  switch (platformName()) {
    case 'macos':
      return join(home, 'Library', 'Application Support', 'Kalka')
    case 'windows':
      return join(setting('LOCALAPPDATA') ?? join(home, 'AppData', 'Local'), 'Kalka')
    default: {
      const runtime = setting('XDG_RUNTIME_DIR')
      return runtime ? join(runtime, 'kalka') : join(home, '.kalka')
    }
  }
}

async function ownPlatformDir(): Promise<string> {
  const dir = platformDir()
  await mkdir(dir, { recursive: true, mode: OWNER_ONLY })
  if (platformHasUnixSockets()) await chmod(dir, OWNER_ONLY)
  return dir
}

/** Makes the folder of a path the user chose. One that exists, such as /tmp, keeps its mode. */
export async function makeParentDir(path: string): Promise<string> {
  const dir = dirname(path)
  await mkdir(dir, { recursive: true, mode: OWNER_ONLY })
  return dir
}

/** The folder that holds the socket, created when missing. */
export async function getSocketDir(): Promise<string> {
  const chosen = setting('KALKA_MCP_SOCKET')
  return chosen ? makeParentDir(chosen) : ownPlatformDir()
}

export async function getSocketPath(): Promise<string> {
  const dir = await getSocketDir()
  return setting('KALKA_MCP_SOCKET') ?? join(dir, 'mcp.sock')
}

export async function getDiscoveryPath(): Promise<string> {
  const chosen = setting('KALKA_MCP_DISCOVERY_PATH')
  if (!chosen) return join(await ownPlatformDir(), 'mcp.json')
  await makeParentDir(chosen)
  return chosen
}
