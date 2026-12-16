import { describe, expect, it } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { stat } from 'node:fs/promises'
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
} from '#mcp/transport/paths'

import { repoPath } from '#tests/helpers/paths'

describe('transport/paths', () => {
  describe('getSocketDir', () => {
    it('returns a valid directory path', async () => {
      const dir = await getSocketDir()
      expect(dir).toBeTruthy()
      expect(typeof dir).toBe('string')
    })

    it('respects KALKA_MCP_SOCKET env override', async () => {
      const originalSocket = process.env.KALKA_MCP_SOCKET
      process.env.KALKA_MCP_SOCKET = join(tmpdir(), 'test-kalka-socket', 'mcp.sock')
      try {
        const dir = await getSocketDir()
        expect(dir).toBe(join(tmpdir(), 'test-kalka-socket'))
      } finally {
        if (originalSocket == null) {
          delete process.env.KALKA_MCP_SOCKET
        } else {
          process.env.KALKA_MCP_SOCKET = originalSocket
        }
      }
    })

    it('creates the directory if it does not exist', async () => {
      const testDir = join(tmpdir(), `kalka-test-${Date.now()}`)
      const originalSocket = process.env.KALKA_MCP_SOCKET
      process.env.KALKA_MCP_SOCKET = `${testDir}/mcp.sock`
      try {
        const dir = await getSocketDir()
        expect(dir).toBe(testDir)
        const info = await stat(dir).catch(() => null)
        expect(info).not.toBeNull()
        expect(info?.isDirectory()).toBe(true)
      } finally {
        if (originalSocket == null) {
          delete process.env.KALKA_MCP_SOCKET
        } else {
          process.env.KALKA_MCP_SOCKET = originalSocket
        }
        const { rm } = await import('node:fs/promises')
        await rm(testDir, { recursive: true, force: true }).catch(() => null)
      }
    })
  })

  describe('getSocketPath', () => {
    it('respects KALKA_MCP_SOCKET override', async () => {
      const originalSocket = process.env.KALKA_MCP_SOCKET
      const overrideDir = join(tmpdir(), 'kalka-test-override')
      process.env.KALKA_MCP_SOCKET = join(overrideDir, 'mcp.sock')
      try {
        const path = await getSocketPath()
        expect(path).toBe(join(overrideDir, 'mcp.sock'))
      } finally {
        if (originalSocket == null) {
          delete process.env.KALKA_MCP_SOCKET
        } else {
          process.env.KALKA_MCP_SOCKET = originalSocket
        }
        const { rm } = await import('node:fs/promises')
        await rm(overrideDir, { recursive: true, force: true }).catch(() => null)
      }
    })
  })

  describe('getDiscoveryPath', () => {
    it('respects KALKA_MCP_DISCOVERY_PATH override', async () => {
      const originalSocket = process.env.KALKA_MCP_SOCKET
      const originalDiscovery = process.env.KALKA_MCP_DISCOVERY_PATH
      const overrideDir = join(tmpdir(), `kalka-test-discovery-path-${randomUUID()}`)
      const overridePath = join(overrideDir, 'mcp.json')
      process.env.KALKA_MCP_DISCOVERY_PATH = overridePath
      try {
        const path = await getDiscoveryPath()
        expect(path).toBe(overridePath)
        // The parent directory is created (0o700) so writeDiscoveryFile can
        // write its temp file in the same directory before the atomic rename.
        const info = await stat(overrideDir).catch(() => null)
        expect(info).not.toBeNull()
        expect(info?.isDirectory()).toBe(true)
      } finally {
        if (originalSocket == null) delete process.env.KALKA_MCP_SOCKET
        else process.env.KALKA_MCP_SOCKET = originalSocket
        if (originalDiscovery == null) delete process.env.KALKA_MCP_DISCOVERY_PATH
        else process.env.KALKA_MCP_DISCOVERY_PATH = originalDiscovery
        const { rm } = await import('node:fs/promises')
        await rm(overrideDir, { recursive: true, force: true }).catch(() => null)
      }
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
        import { getDiscoveryPath, getSocketPath } from '#mcp/transport/paths'
        const socket = await getSocketPath()
        process.env.KALKA_MCP_SOCKET = ${JSON.stringify(overrideSocket)}
        console.log(JSON.stringify({ socket, discovery: await getDiscoveryPath() }))
      `
      try {
        const result = Bun.spawnSync([process.execPath, '-e', script], {
          cwd: repoPath(),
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

  describe('platformHasUnixSockets', () => {
    it('returns true on POSIX platforms, false on Windows', () => {
      expect(platformHasUnixSockets()).toBe(process.platform !== 'win32')
    })
  })

  describe('platformName', () => {
    it('returns a valid platform name', () => {
      const name = platformName()
      expect(['macos', 'linux', 'windows', 'other']).toContain(name)
    })
  })
})
