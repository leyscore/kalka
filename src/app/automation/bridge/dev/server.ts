import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { compact } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import { platformHasUnixSockets } from '@kalka/mcp/transport'

import type { DevMCPConfiguration } from '@/app/automation/mcp/dev-control'

import { serverEnvironment } from './environment'
import { untilHealthy } from './health'
import { childReady } from './ready'

const EXIT_GRACE_MS = 2_000
const COMMAND = ['bun', 'run', 'packages/mcp/src/index.ts']

export interface DevMCPServerOptions {
  browserURL: string
  corsOrigin: string
  httpPort: number
  /** The name Portless serves the MCP server under, when the app itself runs through Portless. */
  portlessServiceName: string | null
  /** Tells this checkout's server from others on the machine. */
  runtimeId: string
}

/** A private folder for a server's socket and discovery file, the same at each start. */
async function runtimeFolder(runtimeId: string): Promise<string> {
  const name = createHash('sha256').update(runtimeId).digest('hex').slice(0, 16)
  const folder = join(tmpdir(), 'kalka-mcp', name)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  return folder
}

const hasEnded = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null

/**
 * The MCP server `bun run dev` runs next to Vite. One child runs at a time, and what starts, stops
 * or restarts it waits for what was asked before.
 */
export class DevMCPServer {
  private child: ChildProcess | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private configuration: DevMCPConfiguration = {
    scope: 'document',
    disabledTools: [],
    rootDirectory: '',
    authenticationEnabled: true
  }

  constructor(
    private readonly authToken: string | null,
    private readonly options: DevMCPServerOptions
  ) {}

  start = (): Promise<void> => this.after(() => this.launch())

  stop = (): Promise<void> => this.after(() => this.end())

  /** Runs with `configuration`; a server already running with it is left alone. */
  configure(configuration: DevMCPConfiguration): Promise<void> {
    return this.after(async () => {
      if (this.child && isEqual(this.configuration, configuration)) return
      this.configuration = configuration
      await this.end()
      await this.launch()
    })
  }

  private after(step: () => Promise<void>): Promise<void> {
    const done = this.queue.then(step)
    this.queue = done.catch(() => undefined)
    return done
  }

  /** Asks the child to exit, and makes it when it takes too long. */
  private async end(): Promise<void> {
    const { child } = this
    this.child = null
    if (!child || hasEnded(child)) return
    const exited = new Promise((resolve) => {
      child.once('exit', resolve)
    })
    child.kill()
    const force = setTimeout(() => child.kill('SIGKILL'), EXIT_GRACE_MS)
    await exited
    clearTimeout(force)
  }

  private async launch(): Promise<void> {
    const { browserURL, corsOrigin, httpPort, portlessServiceName } = this.options
    const folder = await runtimeFolder(this.options.runtimeId)
    const socketPath = platformHasUnixSockets() ? join(folder, 'mcp.sock') : null
    const address = { httpPort, corsOrigin, socketPath, discoveryPath: join(folder, 'mcp.json') }
    const marker = `kalka-ready:${randomUUID()}`
    const [program, ...args] = portlessServiceName
      ? ['portless', 'run', '--name', portlessServiceName, ...COMMAND]
      : COMMAND
    const child = spawn(program, args, {
      stdio: ['ignore', 'inherit', 'pipe'],
      env: {
        ...serverEnvironment(process.env, address, this.configuration, this.authToken),
        KALKA_MCP_READY_MARKER: marker
      }
    })
    this.child = child
    const lost = () => {
      if (this.child === child) this.child = null
    }

    child.on('error', ({ message }) => {
      console.error(`[MCP] Failed to spawn automation server: ${message}`)
      lost()
    })
    child.on('exit', (code) => {
      if (code) console.error(`[MCP] Server exited with code ${code}`)
      lost()
    })
    child.stderr.on('data', (printed: Buffer) => {
      if (!printed.includes('EADDRINUSE')) {
        process.stderr.write(printed)
        return
      }
      const places = compact([browserURL, socketPath && `socket ${socketPath}`]).join(' or ')
      const advice = 'Is another Kalka instance running?'
      console.error(`\x1b[31m[MCP] MCP bind failed (${places}). ${advice}\x1b[0m`)
      child.kill()
      lost()
    })

    await childReady(child, marker).catch((error: unknown) => {
      child.kill()
      throw error
    })
    await untilHealthy(browserURL, {
      assertRunning: () => {
        if (this.child === child && !hasEnded(child)) return
        throw new Error('MCP child exited before becoming ready')
      }
    })
  }
}
