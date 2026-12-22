import { expect, test } from 'bun:test'

import { findFigThumbnailPageId } from '@kalka/core/io/formats/fig'

test.each([
  ['the page named Cover, however it is typed', ['Cover archive', '  COVER  ', 'Cover v2'], 1],
  [
    'else the first page whose name has the word',
    ['Homepage', '✨ Project cover', 'Cover archive'],
    1
  ],
  ['no page when none is a cover', ['Homepage'], undefined]
])('the thumbnail of a file shows %s', (_which, names, index) => {
  const pages = names.map((name, position) => ({ id: `page-${position}`, name }))

  expect(findFigThumbnailPageId(pages)).toBe(index === undefined ? undefined : pages[index].id)
})
