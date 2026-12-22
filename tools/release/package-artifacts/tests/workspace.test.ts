import { describe, expect, test } from 'bun:test'
import path from 'node:path'

import { inScratchFolder } from '#package-artifacts/scratch'
import { parseWorkspaceFolders } from '#package-artifacts/workspace/folders'
import { dependencyLevels, inDependencyOrder } from '#package-artifacts/workspace/order'
import { publicPackages, type WorkspacePackage } from '#package-artifacts/workspace/packages'
import { resolveWorkspaceRoot } from '#package-artifacts/workspace/root'

/** Packages by name, each with the names it depends on. */
function workspace(graph: Record<string, string[]>): WorkspacePackage[] {
  return Object.entries(graph).map(([name, needs]) => ({
    directory: `packages/${name}`,
    manifest: {
      name,
      version: '1.0.0',
      dependencies: Object.fromEntries(needs.map((need) => [need, 'workspace:*']))
    }
  }))
}

const names = (packages: WorkspacePackage[]) => packages.map(({ manifest }) => manifest.name)

describe('the root of the workspace', () => {
  const checkout = { 'bun.lock': '{}', 'package.json': { workspaces: ['tools/release'] } }

  test('is the closest checkout, even inside another one', async () => {
    const nested = Object.fromEntries(
      Object.entries(checkout).map(([name, content]) => [`trees/feature/${name}`, content])
    )
    const files = { ...checkout, ...nested, 'trees/feature/tools/release/package.json': {} }
    await inScratchFolder(files, async (outer) => {
      const inner = path.join(outer, 'trees/feature')
      const start = path.join(inner, 'tools/release')
      expect(await resolveWorkspaceRoot(start)).toBe(inner)
      expect(await resolveWorkspaceRoot(start, outer)).toBe(outer)
      expect(await resolveWorkspaceRoot(start, '../../../..')).toBe(outer)
      await expect(resolveWorkspaceRoot(start, '.')).rejects.toThrow(
        'expected a workspace manifest'
      )
    })
  })

  test('must exist', async () => {
    await expect(resolveWorkspaceRoot('/')).rejects.toThrow('No bun.lock in /')
  })

  test.each([
    ['no folder', []],
    ['one pattern as text', 'packages/*'],
    ['a pattern', ['packages/*']],
    ['a number', [42]],
    ['a folder outside', ['../outside']],
    ['an absolute folder', ['/outside']]
  ])('refuses workspaces that are %s', (_case, workspaces) => {
    expect(() => parseWorkspaceFolders(JSON.stringify({ workspaces }), 'root')).toThrow(
      'root: expected a workspace manifest'
    )
  })
})

test('private packages are not published and may be incomplete', async () => {
  const library = { name: '@fixture/library', version: '1.0.0' }
  const files = {
    'package.json': { workspaces: ['packages/library', 'tools/own'] },
    'packages/library/package.json': library,
    'tools/own/package.json': { private: true }
  }
  await inScratchFolder(files, async (root) => {
    expect(await publicPackages(root)).toEqual([
      { directory: 'packages/library', manifest: library }
    ])
  })
})

describe('dependency order', () => {
  test('groups packages that can build at the same time', () => {
    const packages = workspace({
      cli: ['app', 'base'],
      app: ['left', 'right'],
      left: ['base', 'from-npm'],
      right: ['base'],
      base: [],
      alone: []
    })
    expect(dependencyLevels(packages).map(names)).toEqual([
      ['base', 'alone'],
      ['left', 'right'],
      ['app'],
      ['cli']
    ])
    expect(names(inDependencyOrder(packages)).join(' ')).toBe('base alone left right app cli')
  })

  test('counts peer and optional dependencies, not development ones', () => {
    const packages = workspace({ peer: [], optional: [], tool: [], base: [] })
    const [peer, optional, tool] = packages.map(({ manifest }) => manifest)
    if (peer) peer.peerDependencies = { base: '*' }
    if (optional) optional.optionalDependencies = { base: '*' }
    if (tool) tool.devDependencies = { base: '*' }
    expect(dependencyLevels(packages).map(names)).toEqual([
      ['tool', 'base'],
      ['peer', 'optional']
    ])
  })

  test('shows the packages of a cycle, and not the ones that lead to it', () => {
    const cycle = workspace({ app: ['one'], one: ['base', 'two'], two: ['one'], base: [] })
    expect(() => inDependencyOrder(cycle)).toThrow('Workspace dependency cycle: one -> two -> one')
  })
})
