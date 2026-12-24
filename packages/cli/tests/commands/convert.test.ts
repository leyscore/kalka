import { expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'

import { FIXTURES } from '#cli-tests/helpers/paths'
import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(120_000)

const kalka = openTerminal()

test('kalka convert writes a Kalka folder, and a .kalka file of the same document', async () => {
  const convert = async (from: string, format: string, to: string) => {
    expect((await kalka.run(['convert', from, '-f', format, '-o', to])).exitCode).toBe(0)
  }
  await convert(join(FIXTURES, 'slots.fig'), 'folder', 'slots')
  expect(await kalka.list('slots')).toEqual([
    'design-system',
    'pages',
    'project.json',
    'styles.css'
  ])
  await convert('slots', 'kalka', 'slots.kalka')
  const [folder, archive] = await Promise.all(
    ['slots', 'slots.kalka'].map((name) => kalka.json(['info', name]))
  )
  expect(archive).toEqual(folder)
})
