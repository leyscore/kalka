import { homedir } from 'node:os'
import { join } from 'node:path'

import { FORMATS } from './mcp/config/clients'
import { parseConfig, serversAt } from './mcp/config/edit'
import { readText } from './mcp/config/file'

/** A server of Codex's configuration, turned off: its address or its program, and nothing else. */
export type ServerOff = { enabled: false } & ({ url: string } | { command: string })

/** The names Kalka gives its server in the agents it connects to, and the site it is hosted on. */
const KALKA_NAMES = new Set(['kalka', 'kalka-experimental'])
const KALKA_SITE = 'kalka.design'

function isHostedKalka(url: string): boolean {
  if (!URL.canParse(url)) return false
  const { hostname } = new URL(url)
  return hostname === KALKA_SITE || hostname.endsWith(`.${KALKA_SITE}`)
}

/**
 * The entry that turns `server` off. Codex refuses to start on an entry without an address or a
 * program, so it keeps the one it has: the entry then stands on its own should Codex read another
 * configuration than this one.
 */
function turnedOff(server: unknown): ServerOff | null {
  if (typeof server !== 'object' || server === null) return null
  if ('url' in server && typeof server.url === 'string') return { url: server.url, enabled: false }
  if ('command' in server && typeof server.command === 'string')
    return { command: server.command, enabled: false }
  return null
}

/** Codex's configuration file, where the person's environment puts it. */
export const codexConfigFile = (environment: NodeJS.ProcessEnv = process.env): string =>
  join(environment.CODEX_HOME || join(homedir(), '.codex'), 'config.toml')

/**
 * The person's own connections to Kalka in Codex, such as the hosted one, each turned off. In a
 * chat of the app they lead to another Kalka than the document it is about.
 */
export async function otherKalkaServers(file: string): Promise<Record<string, ServerOff>> {
  const text = await readText(file)
  if (!text) return {}
  const { syntax, path } = FORMATS.codex
  try {
    return Object.fromEntries(
      Object.entries(serversAt(parseConfig(syntax, text), path)).flatMap(([name, server]) => {
        const off = turnedOff(server)
        const isKalka = KALKA_NAMES.has(name) || (off && 'url' in off && isHostedKalka(off.url))
        return off && isKalka ? [[name, off]] : []
      })
    )
  } catch {
    return {}
  }
}
