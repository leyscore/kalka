import { expect, test } from 'bun:test'

import { findSuspects } from '#visual/document/halves'

/** Checks groups of eight items of which `broken` ones fail, and lists what was checked. */
async function search(broken: number[], limits = { maxDepth: 8, minSize: 1 }) {
  const checked: string[] = []
  const suspects = await findSuspects(8, limits, async (indices) => {
    checked.push(indices.join(''))
    const result = indices.filter((index) => broken.includes(index)).length
    return { result, suspect: result > 0 }
  })
  return { checked, suspects: suspects.map(({ indices }) => indices.join('')) }
}

test('narrows down to the items that fail, and leaves groups that pass alone', async () => {
  expect(await search([2])).toEqual({
    checked: ['01234567', '0123', '01', '23', '2', '3', '4567'],
    suspects: ['01234567', '0123', '23', '2']
  })
})

test('stops at the depth and the group size asked for', async () => {
  expect((await search([2], { maxDepth: 1, minSize: 1 })).suspects).toEqual(['01234567', '0123'])
  expect((await search([2], { maxDepth: 8, minSize: 4 })).suspects).toEqual(['01234567', '0123'])
})

test('checks nothing in an empty list', async () => {
  const check = () => Promise.reject(new Error('nothing to check'))
  expect(await findSuspects(0, { maxDepth: 8, minSize: 1 }, check)).toEqual([])
})
