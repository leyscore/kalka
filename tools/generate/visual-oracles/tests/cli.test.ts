import { expect, test } from 'bun:test'

import { renderUsage } from 'citty'

import { compare } from '../src/operations/compare.ts'

test('compare lists every comparison, and each one loads', async () => {
  const usage = await renderUsage(compare)
  for (const name of ['node', 'document', 'digest', 'stored', 'interpreted-document'])
    expect(usage).toContain(name)
})
