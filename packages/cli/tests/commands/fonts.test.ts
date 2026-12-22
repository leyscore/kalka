import { expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'

import { FIXTURES } from '#cli-tests/helpers/paths'
import { openTerminal } from '#cli-tests/helpers/terminal'
import { uniq } from 'es-toolkit/array'

import type { DocumentFontStatus } from '@kalka/core/text'

setDefaultTimeout(60_000)

const PREVIEW = join(FIXTURES, 'gold-preview.fig')

const kalka = openTerminal()
const status = async (file: string) => (await kalka.json(['fonts', file])) as DocumentFontStatus

test('kalka fonts finds the fonts that come with Kalka', async () => {
  const { faithful, faces } = await status(PREVIEW)
  expect(faithful).toBe(true)
  expect(uniq(faces.map(({ source }) => source))).toEqual(['bundled'])
})

test('kalka fonts prints them by family', async () => {
  const printed = await kalka.print(['fonts', PREVIEW])
  for (const part of ['font faces', 'Faithful: yes', '[Inter]']) expect(printed).toContain(part)
})

test('kalka fonts reports a font that is nowhere', async () => {
  const file = await kalka.document('fonts.fig', (graph, page) => {
    graph.createNode('TEXT', page, { text: 'Hello', fontFamily: 'Definitely Missing Font' })
  })
  const { faithful, issues } = await status(file)
  expect(faithful).toBe(false)
  expect(uniq(issues.map((face) => face.status))).toEqual(['unresolved'])
})
