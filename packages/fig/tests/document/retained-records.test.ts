import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { documentOf, idOf, instanceOf, layer } from '#fig-tests/helpers/records'
import { createDocumentReader } from '#fig/document/read'

// Figma notes where a layer was when it was deleted, and leaves the note when that is undone.
test('a component that was deleted once is there, and so is what is in its instances', () => {
  const label = layer('TEXT', { textData: { characters: 'Still here' } })
  const component = layer('SYMBOL', { ancestorPathBeforeDeletion: [guid(99, 9)] }, [label])
  const placed = instanceOf(component)
  const alone = layer('CANVAS', {}, [component])
  const reader = createDocumentReader(documentOf([alone, placed]))

  const [inPage] = reader.readPage(idOf(alone)).children
  const [inInstance] = reader.readPage(reader.pages[0].id).children
  expect([inPage.sourceId, inInstance.sourceId]).toEqual([idOf(component), idOf(placed)])
  for (const { children } of [inPage, inInstance, reader.readComponent(idOf(component))])
    expect(children[0].properties.textData?.characters).toBe('Still here')
})
