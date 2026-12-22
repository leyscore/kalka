import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import * as v from 'valibot'

import {
  getSocketDir,
  getSocketPath,
  getDiscoveryPath,
  platformDir,
  platformHasUnixSockets,
  platformName
} from '../../src/transport/paths'

describe('transport/paths', () => {
  describe('set by the environment', () => {
    const NAMES = ['KALKA_MCP_SOCKET', 'KALKA_MCP_DISCOVERY_PATH'] as const
    const before = NAMES.map((name) => process.env[name])
    let folder = ''

    beforeEach(() => {
      folder = join(tmpdir(), `kalka-paths-${randomUUID()}`)
    })
    afterEach(() => {
      NAMES.forEach((name, index) => {
        const value = before[index]
        if (value === undefined) Reflect.deleteProperty(process.env, name)
        else process.env[name] = value
      })
      rmSync(folder, { recursive: true, force: true })
    })

    it('are used as they are, and their folder is made', async () => {
      const [socket, discovery] = [join(folder, 'a', 'mcp.sock'), join(folder, 'b', 'mcp.json')]
      process.env.KALKA_MCP_SOCKET = socket
      process.env.KALKA_MCP_DISCOVERY_PATH = discovery
      expect(await getSocketPath()).toBe(socket)
      expect(await getSocketDir()).toBe(dirname(socket))
      expect(statSync(dirname(socket)).isDirectory()).toBe(true)
      // The discovery file is written next to itself first, then renamed into place.
      expect(await getDiscoveryPath()).toBe(discovery)
      expect(statSync(dirname(discovery)).isDirectory()).toBe(true)
    })
  })

  // Platform defaults are resolved against a temporary home, never the real
  // profile, where a running Kalka app keeps its socket and discovery file.
  describe('platformDir', () => {
    it('resolves the platform directory inside the given home', () => {
      const home = join(tmpdir(), 'kalka-test-home')
      const dir = platformDir(home)
      if (process.platform === 'darwin') {
        expect(dir).toBe(join(home, 'Library', 'Application Support', 'Kalka'))
      } else if (process.platform === 'win32') {
        expect(dir.toLowerCase()).toContain('kalka')
      } else if (process.env.XDG_RUNTIME_DIR?.trim()) {
        expect(dir).toBe(join(process.env.XDG_RUNTIME_DIR.trim(), 'kalka'))
      } else {
        expect(dir).toBe(join(home, '.kalka'))
      }
    })
  })

  describe('defaults without overrides', () => {
    it('keeps the socket and discovery file in the platform directory, whatever the socket override', () => {
      const home = mkdtempSync(join(tmpdir(), 'kalka-test-home-'))
      const env: Record<string, string> = {}
      for (const [key, value] of Object.entries(process.env)) {
        if (!key.startsWith('KALKA_MCP_') && value !== undefined) env[key] = value
      }
      Object.assign(env, {
        HOME: home,
        USERPROFILE: home,
        LOCALAPPDATA: home,
        XDG_RUNTIME_DIR: home
      })
      const overrideSocket = join(home, 'override', 'mcp.sock')
      const script = `
        import { getDiscoveryPath, getSocketPath } from ${JSON.stringify(import.meta.resolve('../../src/transport/paths'))}
        const socket = await getSocketPath()
        process.env.KALKA_MCP_SOCKET = ${JSON.stringify(overrideSocket)}
        console.log(JSON.stringify({ socket, discovery: await getDiscoveryPath() }))
      `
      try {
        const result = Bun.spawnSync([process.execPath, '-e', script], {
          cwd: import.meta.dir,
          env
        })
        expect(result.stderr.toString()).toBe('')
        const paths = v.parse(
          v.pipe(
            v.string(),
            v.parseJson(),
            v.object({ socket: v.string(), discovery: v.string() })
          ),
          result.stdout.toString()
        )
        if (process.platform !== 'win32') {
          expect(paths.socket.startsWith(home)).toBe(true)
          expect(basename(paths.socket)).toBe('mcp.sock')
        }
        expect(paths.discovery.startsWith(home)).toBe(true)
        expect(basename(paths.discovery)).toBe('mcp.json')
        expect(dirname(paths.discovery)).not.toBe(dirname(overrideSocket))
      } finally {
        rmSync(home, { recursive: true, force: true })
      }
    })
  })

  it('know the platform and whether it has Unix sockets', () => {
    expect(['macos', 'linux', 'windows', 'other']).toContain(platformName())
    expect(platformHasUnixSockets()).toBe(process.platform !== 'win32')
  })
})
