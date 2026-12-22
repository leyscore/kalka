import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import plugin from '#lint/plugin.ts'
import { pathOf } from '#lint/rule.ts'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { lint } from './helpers/oxlint.ts'

describe('the plugin', () => {
  test('has every rule that oxlint.json mentions, and none that it forgets', async () => {
    const root = await resolveWorkspaceRoot(import.meta.dir)
    const config = await readFile(join(root, 'oxlint.json'), 'utf8')
    const configured = new Set(
      [...config.matchAll(/"kalka\/([a-z0-9-]+)"/g)].map(([, name]) => name)
    )
    expect(Object.keys(plugin.rules).sort()).toEqual([...configured].sort())
  })

  test('sees Windows paths with forward slashes, and the file on disk first', () => {
    const physicalFilename = String.raw`C:\kalka\src\row.ts`
    expect(pathOf({ filename: 'virtual.ts', physicalFilename })).toBe('C:/kalka/src/row.ts')
  })
})

describe('the lint helper', () => {
  test('refuses examples that do not parse', async () => {
    await expect(lint(['no-math-random'], { 'row.ts': 'let = ;' })).rejects.toThrow('row.ts')
  })

  test('refuses rules the plugin does not have', async () => {
    await expect(lint(['no-such-rule'], { 'row.ts': '' })).rejects.toThrow('no-such-rule')
  })
})
