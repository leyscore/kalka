import { afterEach, describe, expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { readFixtureArrayBuffer } from '#core-tests/helpers/fig/fixtures'
import { HEAVY_TEST_TIMEOUT_MS, runsHeavyTests } from '#core-tests/helpers/test-utils'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { parseFigBuffer } from '@kalka/fig'

import { readerDiagnostics, registerReaderSession } from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

const readKit = () => readFixtureArrayBuffer('material3.fig')

// The document takes gigabytes, and is not let go of in time by itself. For the same reason each
// step below is a function of its own, that gives back no more than the next one needs.
const letGo = () => Bun.gc(true)
afterEach(letGo)

describe.if(runsHeavyTests)('a design kit that speaks of layers it no longer has', () => {
  test(
    'opens, and reports what it could not apply',
    () => {
      const { diagnostics, graph } = openReaderSession(readKit(), 'all')
      const missing = diagnostics.flatMap((entry) =>
        (entry.kind === 'property' || entry.kind === 'assignment') &&
        entry.diagnostic.reason === 'missing-target'
          ? entry.diagnostic.ownerId
          : []
      )
      // This instance changes a layer that its component lost.
      expect(missing).toContain('58114:20598')
      expect(graph.getPages().length).toBeGreaterThan(1)
    },
    HEAVY_TEST_TIMEOUT_MS
  )

  async function saveEdited() {
    const { graph, session, diagnostics } = openReaderSession(readKit(), 'first-page')
    graph.updateNode(graph.getPages()[0].id, { name: 'Edited page' })
    registerReaderSession(readKit(), session, diagnostics)
    const file = await exportFigFile(graph)
    // Saving read every page, those with instances of deleted components too.
    const orphans = readerDiagnostics(graph).filter(({ kind }) => kind === 'component').length
    return { file, orphans }
  }

  const pageNamesIn = async (file: Uint8Array) =>
    (await parseFigFile(bufferOf(file))).getPages().map(({ name }) => name)

  const instancesOfNothing = (file: Uint8Array) =>
    parseFigBuffer(bufferOf(file)).nodeChanges.filter(
      ({ type, symbolData }) => type === 'INSTANCE' && !symbolData?.symbolID
    ).length

  test(
    'is saved and opened again with its instances of deleted components',
    async () => {
      const { file, orphans } = await saveEdited()
      letGo()
      expect(orphans).toBeGreaterThan(0)
      expect(await pageNamesIn(file)).toContain('Edited page')
      letGo()
      expect(instancesOfNothing(file)).toBe(orphans)
    },
    HEAVY_TEST_TIMEOUT_MS * 4
  )
})
