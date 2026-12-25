import { expect, setDefaultTimeout, test } from 'bun:test'

import { openTerminal } from '#cli-tests/helpers/terminal'

import { readKalkaFolder } from '@kalka/core/io/formats/kalka'

import { readFolderFiles } from '#cli/kalka-folder'

setDefaultTimeout(120_000)

const kalka = openTerminal({ env: { KALKA_LAYOUT: 'stored' } })

test('--write on a Kalka folder rewrites only the page that changed', async () => {
  const site = await kalka.document('site', (graph, home) => {
    const look = { width: 320, height: 200 }
    graph.updateNode(home, { name: 'Home' })
    graph.createNode('FRAME', home, { name: 'Hero', ...look })
    graph.createNode('FRAME', graph.addPage('About').id, { name: 'Story', ...look })
  })
  const about = await kalka.text('site/pages/about.html')
  const byHand = about.replace('<body', '<!-- by hand -->\n<body')
  await kalka.write('site/pages/about.html', byHand)
  const styles = await kalka.text('site/styles.css')

  const rename = "figma.root.children[0].children[0].name = 'Renamed hero'"
  await kalka.print(['eval', 'site', '-c', rename, '-w', '-q'])

  expect(await kalka.text('site/pages/home.html')).toContain('Renamed hero')
  expect(await kalka.text('site/pages/about.html')).toBe(byHand)
  expect(await kalka.text('site/styles.css')).toBe(styles)
  const saved = readKalkaFolder(await readFolderFiles(site))
  expect([...saved.getAllNodes()].map((layer) => layer.name)).toContain('Renamed hero')
})

test('--write on a Kalka folder drops the file of a page it renamed', async () => {
  const site = await kalka.document('site', (graph, home) => {
    graph.updateNode(home, { name: 'Home' })
    graph.addPage('About')
  })
  await kalka.write('site/pages/notes.txt', 'Mine')

  await kalka.print(['eval', 'site', '-c', "figma.currentPage.name = 'Landing'", '-w', '-q'])

  expect(await kalka.list('site/pages')).toEqual(['about.html', 'landing.html', 'notes.txt'])
  const saved = readKalkaFolder(await readFolderFiles(site))
  expect(saved.getPages().map((page) => page.name)).toEqual(['Landing', 'About'])
})
