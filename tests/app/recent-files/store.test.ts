import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  clearRecentFiles,
  forgetRecentFile,
  recentFiles,
  recentLocalFileAt,
  recentLocalFilePaths,
  rememberRecentFile,
  rememberRecentStorageDocument
} from '@/app/recent-files'

beforeEach(clearRecentFiles)
afterEach(clearRecentFiles)

const names = () => recentFiles.value.map(({ name }) => name)

test('the file opened last comes first, once', () => {
  for (const file of ['/work/a.fig', 'C:\\work\\b.fig', '/work/a.fig']) rememberRecentFile(file)
  expect(names()).toEqual(['a.fig', 'b.fig'])
  expect(recentLocalFilePaths.value).toEqual(['/work/a.fig', 'C:\\work\\b.fig'])
})

test('ten are remembered', () => {
  for (let index = 0; index < 12; index++) rememberRecentFile(`/work/${index}.fig`)
  expect(names()).toHaveLength(10)
  expect([names().at(0), names().at(-1)]).toEqual(['11.fig', '2.fig'])
})

test('documents kept online are among them, but not in the menu of files', () => {
  rememberRecentFile('/work/a.fig')
  rememberRecentStorageDocument('s3-compatible', '42', 'Shop')
  // The IDs are saved, so they stay the same from one version to the next.
  expect(recentFiles.value).toMatchObject([
    { id: 'storage:s3-compatible:42', kind: 'storage', name: 'Shop', documentId: '42' },
    { id: 'local:/work/a.fig', kind: 'local', name: 'a.fig', path: '/work/a.fig' }
  ])
  expect([recentLocalFileAt(0), recentLocalFileAt(1)]).toEqual(['/work/a.fig', null])
})

test('one that is gone leaves the list, and clearing empties it', async () => {
  for (const file of ['/work/a.fig', '/work/b.fig']) rememberRecentFile(file)
  forgetRecentFile('/work/b.fig')
  expect(names()).toEqual(['a.fig'])
  await clearRecentFiles()
  expect([names(), recentLocalFileAt(0)]).toEqual([[], null])
})
